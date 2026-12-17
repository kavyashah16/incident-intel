import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { api } from "./api.js";
import { Landing } from "./landing.jsx";
import { Brand, Icon, Notice } from "./ui.jsx";
import { Workspace } from "./workspace.jsx";
import { Engine } from "./engine.jsx";
import "./styles.css";

const route = () => location.hash.replace(/^#/, "");

function Auth({ signup, onSession }) {
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget));
    setBusy(true);
    setError("");
    try {
      onSession(await api("/auth/" + (signup ? "register" : "login"), { method: "POST", body }));
      location.hash = "/dashboard";
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <main className="auth-wrap">
    <div className="auth-form-area">
      <Brand/>
      <div className="auth-card">
        <h1>{signup ? "Create your account" : "Welcome back"}</h1>
        <p className="muted">{signup ? "Set up your Incident Intel workspace." : "Log in to your Incident Intel workspace."}</p>
        <form className="form" onSubmit={submit}>
          <label>Email<input type="email" name="email" autoComplete="email" placeholder="you@example.com" required maxLength={254} /></label>
          <label>Password<span className="password"><input type={reveal ? "text" : "password"} name="password" autoComplete={signup ? "new-password" : "current-password"} required minLength={12} maxLength={128} /><button type="button" aria-label={reveal ? "Hide password" : "Show password"} onClick={() => setReveal(!reveal)}><Icon name={reveal ? "hide" : "eye"} size={18}/></button></span></label>
          {signup && <small className="muted">Use at least 12 characters.</small>}
          <Notice error>{error}</Notice>
          <button className="button primary" disabled={busy}>{busy ? "Please wait…" : signup ? "Create account" : "Log in"}<Icon name="arrow" size={16} /></button>
        </form>
        <p className="muted auth-switch">{signup ? "Already have an account? " : "New to Incident Intel? "}<a href={signup ? "#/login" : "#/signup"}>{signup ? "Log in" : "Create an account"}</a></p>
      </div></div>
      <aside className="auth-art"><Engine/></aside>
    </main>;
}

function App() {
  const [screen, setScreen] = useState(route);
  const [session, setSession] = useState(undefined);
  const [sessionError, setSessionError] = useState("");
  useEffect(() => {
    const onHash = () => setScreen(route());
    window.addEventListener("hashchange", onHash);
    const controller = new AbortController();
    api("/session", { signal: controller.signal }).then(setSession).catch((error) => {
      if (controller.signal.aborted) return;
      if (error.status !== 401) setSessionError(error.message);
      setSession(null);
    });
    return () => { window.removeEventListener("hashchange", onHash); controller.abort(); };
  }, []);

  useEffect(() => {
    if (screen === "/dashboard" && session === null && !sessionError) location.replace("#/login");
    if ((screen === "/login" || screen === "/signup") && session) location.replace("#/dashboard");
    if (screen === "setup" || screen === "demo") requestAnimationFrame(() => document.getElementById(screen)?.scrollIntoView());
    if (screen.startsWith("/") || !screen) window.scrollTo(0, 0);
  }, [screen, session, sessionError]);

  async function logout() {
    await api("/logout", { method: "POST" });
    setSessionError("");
    setSession(null);
    location.hash = "/";
  }

  if (screen === "/dashboard") return session
    ? <Workspace session={session} onLogout={logout} />
    : <main className="shell load-page"><Brand /><Notice error={Boolean(sessionError)}>{sessionError || "Loading workspace…"}</Notice>{sessionError && <a className="button secondary" href="#/login">Go to log in</a>}</main>;
  if (screen === "/login" || screen === "/signup") return <Auth key={screen} signup={screen === "/signup"} onSession={(value) => { setSessionError(""); setSession(value); }} />;
  return <Landing session={session} />;
}

createRoot(document.getElementById("root")).render(<App />);
