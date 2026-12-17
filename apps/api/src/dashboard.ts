import { createHash, randomBytes, scrypt as deriveKey, timingSafeEqual } from "node:crypto";
import { Router, type CookieOptions, type Request, type Response } from "express";
import type { Pool } from "pg";
import { ingestEventSchema } from "@incident-intel/contracts";
import { readIncident, readIncidents } from "./incidents.js";
import { readAnalytics } from "./analytics.js";

function scrypt(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    deriveKey(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}
const cookie = "incident_intel_session";
const sessionMs = 7 * 24 * 60 * 60 * 1000;
const dummySalt = randomBytes(16).toString("hex");
const digest = (value: string) => createHash("sha256").update(value).digest("hex");
const validId = (value: unknown) => ingestEventSchema.shape.eventId.safeParse(value).success;

function sessionToken(request: Request) {
  return request.get("cookie")?.match(/(?:^|;\s*)incident_intel_session=([a-f0-9]{64})(?:;|$)/)?.[1];
}

function label(value: unknown) {
  return typeof value === "string" && value.trim().length <= 80 &&
    !/[\u0000-\u001f\u007f\ud800-\udfff]/u.test(value) && value.trim();
}

function conflict(error: unknown) {
  return (error as { code?: string } | null)?.code === "23505";
}

export function dashboardRouter(pool: Pool, allowAuth: (ip: string) => Promise<boolean>) {
  const router = Router();
  const cookieOptions: CookieOptions = {
    httpOnly: true,
    sameSite: "strict",
    secure: process.env.DASHBOARD_SECURE_COOKIES === "true",
    path: "/dashboard/api",
  };

  router.use((request, response, next) => {
    response.set("Cache-Control", "no-store");
    if (request.method === "GET" || request.method === "HEAD") return next();
    const origin = request.get("origin");
    try {
      if (origin && /^https?:\/\//.test(origin) && new URL(origin).host === request.get("host") &&
          request.get("sec-fetch-site") !== "cross-site") return next();
    } catch {
      // A malformed Origin is denied below.
    }
    response.status(403).json({ error: "Open the dashboard in your browser to make changes." });
  });

  router.post("/auth/:action", async (request, response) => {
    const action = request.params.action;
    if (action !== "register" && action !== "login") {
      return response.status(404).json({ error: "Unavailable sign-in action." });
    }
    const email = typeof request.body?.email === "string" ? request.body.email.trim().toLowerCase() : "";
    const password = request.body?.password;
    if (email.length > 254 || !/^[^\s@\u0000-\u001f\ud800-\udfff]+@[^\s@\u0000-\u001f\ud800-\udfff]+\.[^\s@\u0000-\u001f\ud800-\udfff]+$/u.test(email) ||
        typeof password !== "string" || password.length < 12 || password.length > 128) {
      return response.status(400).json({ error: "Enter a valid email and a password of 12–128 characters." });
    }
    if (!await allowAuth(request.ip ?? "unknown")) {
      return response.status(429).set("Retry-After", "60").json({ error: "Too many attempts. Try again in a minute." });
    }

    let userId: string;
    if (action === "register") {
      const salt = randomBytes(16).toString("hex");
      const hash = await scrypt(password, salt);
      try {
        const { rows } = await pool.query<{ id: string }>(`
          WITH tenant AS (INSERT INTO tenants (name) VALUES ($1) RETURNING id)
          INSERT INTO dashboard_users (tenant_id, email, password_hash)
          SELECT id, $1, $2 FROM tenant RETURNING id
        `, [email, salt + ":" + hash.toString("hex")]);
        userId = rows[0].id;
      } catch (error) {
        if (!conflict(error)) throw error;
        return response.status(409).json({ error: "This email already has an account. Sign in instead." });
      }
    } else {
      const { rows: [account] } = await pool.query<{ id: string; password_hash: string }>(
        "SELECT id, password_hash FROM dashboard_users WHERE email = $1", [email]);
      const [salt, hash] = account?.password_hash.split(":") ?? [dummySalt, "00".repeat(64)];
      const attempt = await scrypt(password, salt);
      if (!timingSafeEqual(Buffer.from(hash, "hex"), attempt) || !account) {
        return response.status(401).json({ error: "Email or password is incorrect." });
      }
      userId = account.id;
    }

    const token = randomBytes(32).toString("hex");
    const previous = sessionToken(request);
    await pool.query(`
      WITH removed AS (
        DELETE FROM dashboard_sessions
        WHERE token_hash = $3 OR (user_id = $2 AND expires_at <= now())
      )
      INSERT INTO dashboard_sessions (token_hash, user_id, expires_at)
      VALUES ($1, $2, now() + interval '7 days')
    `, [digest(token), userId, previous ? digest(previous) : null]);
    response.cookie(cookie, token, { ...cookieOptions, maxAge: sessionMs }).status(action === "register" ? 201 : 200).json({ email });
  });

  router.post("/logout", async (request, response) => {
    const token = sessionToken(request);
    if (token) await pool.query("DELETE FROM dashboard_sessions WHERE token_hash = $1", [digest(token)]);
    response.clearCookie(cookie, cookieOptions).status(204).end();
  });

  router.use(async (request, response, next) => {
    const token = sessionToken(request);
    if (token) {
      const { rows: [account] } = await pool.query<{ tenant_id: string; email: string }>(`
        SELECT u.tenant_id, u.email FROM dashboard_sessions s
        JOIN dashboard_users u ON u.id = s.user_id
        WHERE s.token_hash = $1 AND s.expires_at > now()
      `, [digest(token)]);
      if (account) {
        response.locals.account = account;
        return next();
      }
    }
    response.status(401).json({ error: "Sign in to view your projects." });
  });

  router.get("/session", (_request, response) => response.json({ email: response.locals.account.email }));

  router.get("/projects", async (_request, response) => {
    const { rows } = await pool.query(
      "SELECT id, name FROM projects WHERE tenant_id = $1 ORDER BY created_at, id", [response.locals.account.tenant_id]);
    response.json({ projects: rows });
  });

  router.post("/projects", async (request, response) => {
    const name = label(request.body?.name);
    if (!name) return response.status(400).json({ error: "Enter a project name of 1–80 characters." });
    try {
      const { rows: [project] } = await pool.query(
        "INSERT INTO projects (tenant_id, name) VALUES ($1, $2) RETURNING id, name", [response.locals.account.tenant_id, name]);
      response.status(201).json(project);
    } catch (error) {
      if (!conflict(error)) throw error;
      response.status(409).json({ error: "You already have a project with this name." });
    }
  });

  router.use("/projects/:projectId", async (request, response, next) => {
    const id = request.params.projectId;
    if (validId(id)) {
      const { rows: [project] } = await pool.query("SELECT id FROM projects WHERE id = $1 AND tenant_id = $2",
        [id, response.locals.account.tenant_id]);
      if (project) {
        response.locals.projectId = project.id;
        return next();
      }
    }
    response.status(404).json({ error: "Project not found." });
  });

  router.get("/projects/:projectId/analytics", (request, response) =>
    readAnalytics(pool, response.locals.projectId, request, response));

  router.get("/projects/:projectId/incidents", (request, response) =>
    readIncidents(pool, response.locals.projectId, request, response, true));
  router.get("/projects/:projectId/incidents/:incidentId", (request, response) =>
    readIncident(pool, response.locals.projectId, request, response, true));

  router.get("/projects/:projectId/keys", async (_request, response) => {
    const { rows } = await pool.query(`
      SELECT id, name, key_prefix AS prefix, created_at AS "createdAt", revoked_at AS "revokedAt"
      FROM api_keys WHERE project_id = $1 AND scope = 'ingest' ORDER BY created_at DESC, id
    `, [response.locals.projectId]);
    response.json({ keys: rows });
  });

  router.post("/projects/:projectId/keys", async (request, response) => {
    const name = label(request.body?.name);
    if (!name) return response.status(400).json({ error: "Enter a key name of 1–80 characters." });
    const key = "ii_ingest_" + randomBytes(32).toString("hex");
    const { rows: [entry] } = await pool.query(`
      INSERT INTO api_keys (project_id, scope, name, key_prefix, key_hash)
      VALUES ($1, 'ingest', $2, $3, $4)
      RETURNING id, name, key_prefix AS prefix, created_at AS "createdAt", revoked_at AS "revokedAt"
    `, [response.locals.projectId, name, key.slice(0, 16), digest(key)]);
    response.status(201).json({ ...entry, key });
  });

  router.delete("/projects/:projectId/keys/:keyId", async (request, response) => {
    const { keyId } = request.params;
    if (validId(keyId)) {
      const result = await pool.query(`
        UPDATE api_keys SET revoked_at = coalesce(revoked_at, now())
        WHERE project_id = $1 AND id = $2 AND scope = 'ingest'
      `, [response.locals.projectId, keyId]);
      if (result.rowCount) return response.status(204).end();
    }
    response.status(404).json({ error: "Key not found." });
  });

  return router;
}
