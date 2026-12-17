import { useEffect, useState } from "react";
import { api } from "./api.js";
import { Brand, Dialog, Icon, Notice, Trend, count, date } from "./ui.jsx";

const periods = [["24h", "Last 24 hours"], ["7d", "Last 7 days"], ["30d", "Last 30 days"]];
const sample = { environment: "development", message: "Test error from Incident Intel" };
const ingestionExample = String.raw`await fetch("API_ORIGIN/v1/events", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "x-api-key": process.env.INCIDENT_INTEL_API_KEY
  },
  body: JSON.stringify({
    eventId: crypto.randomUUID(),
    occurredAt: new Date().toISOString(),
    environment: "production",
    message: "Payment provider timed out"
  })
});`;

export function Workspace({ session, onLogout }) {
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [page, setPage] = useState("overview");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const project = projects?.find((item) => item.id === projectId);

  useEffect(() => {
    const controller = new AbortController();
    api("/projects", { signal: controller.signal }).then(({ projects }) => {
      setProjects(projects);
      setProjectId(projects[0]?.id ?? "");
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, []);

  function addProject(project) {
    setProjects((items) => [...(items ?? []), project]);
    setProjectId(project.id);
    setPage("keys");
    setCreating(false);
  }

  return <div className="workbench">
    <aside className="workspace-sidebar">
      <Brand />
      <div className="sidebar-content">
        <label className="sidebar-label" htmlFor="project-select">Project</label>
        <div className="sidebar-project">
          <select id="project-select" value={projectId} onChange={(event) => { setProjectId(event.target.value); setPage("overview"); }} disabled={!projects?.length}>
            {!project && <option value="">Select a project</option>}
            {projects?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
          <button type="button" className="icon-button" aria-label="Create project" title="Create project" onClick={() => setCreating(true)}><Icon name="plus" size={18} /></button>
        </div>
        {project && <nav className="sidebar-nav" aria-label="Project dashboard">
          {[["overview", "overview", "Overview"], ["errors", "errors", "Errors"], ["keys", "key", "API keys"]].map(([id, icon, label]) =>
            <button type="button" key={id} aria-current={page === id ? "page" : undefined} onClick={() => setPage(id)}><Icon name={icon} size={18}/>{label}</button>)}
        </nav>}
      </div>
      <div className="workspace-account"><span className="avatar">{session.email.slice(0, 1).toUpperCase()}</span><span title={session.email}>{session.email}</span>
        <button className="icon-button" title="Sign out" aria-label="Sign out" onClick={() => onLogout().catch((error) => setError(error.message))}><Icon name="out" size={17}/></button>
      </div>
    </aside>
    <div className="workspace-main">
      <div className="workspace-top"><span>Workspace</span><span className="separator">/</span><strong>{project?.name ?? "Projects"}</strong></div>
      <main className="workspace-body">
        <Notice error>{error}</Notice>
        {project ? <ProjectView key={project.id} project={project} page={page} onPage={setPage} /> :
          projects ? <div className="card empty-state"><span className="feature-icon"><Icon name="layers" /></span><h1>Create your first project</h1><p>Each project has its own API keys and error dashboard.</p><button className="button primary" onClick={() => setCreating(true)}><Icon name="plus" size={17} /> Create project</button></div> :
          !error && <Notice>Loading projects…</Notice>}
      </main>
    </div>
    {creating && <CreateProject onClose={() => setCreating(false)} onCreate={addProject} />}
  </div>;
}

function CreateProject({ onClose, onCreate }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const name = new FormData(event.currentTarget).get("name");
      onCreate(await api("/projects", { method: "POST", body: { name } }));
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }
  return <Dialog title="Create project" onClose={onClose}><form className="form" onSubmit={submit}>
    <label>Project name<input name="name" required maxLength={80} placeholder="e.g. Checkout API" autoFocus /></label>
    <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? "Creating…" : "Create project"}</button>
  </form></Dialog>;
}

function ProjectView({ project, page, onPage }) {
  const [range, setRange] = useState("7d");
  const [analytics, setAnalytics] = useState(null);
  const [analyticsError, setAnalyticsError] = useState("");
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  const path = "/projects/" + project.id;
  useEffect(() => {
    const controller = new AbortController();
    setAnalyticsError("");
    api(path + "/analytics?period=" + range, { signal: controller.signal })
      .then((data) => setAnalytics({ ...data, range }))
      .catch((error) => { if (!controller.signal.aborted) setAnalyticsError(error.message); });
    return () => controller.abort();
  }, [path, range, revision]);

  return <>
    <div className="workspace-heading">
      <div><p className="eyebrow">{project.name}</p><h1>{page === "keys" ? "API keys" : page === "errors" ? "Errors" : "Error overview"}</h1></div>
      {page === "overview" ? <select aria-label="Analytics date range" value={range} onChange={(event) => setRange(event.target.value)}>
        {periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select> : page === "errors" && <button className="button secondary" onClick={reload}>Refresh</button>}
    </div>
    {page === "overview" && <>
      <Notice error>{analyticsError}</Notice>
      {analytics?.range === range ? <Overview analytics={analytics} range={range} /> : !analyticsError && <Notice>Loading analytics…</Notice>}
      <IncidentList key="recent" path={path} revision={revision} limited onViewAll={() => onPage("errors")} onKeys={() => onPage("keys")} />
    </>}
    {page === "errors" && <IncidentList key="all" path={path} revision={revision} environments={analytics?.environments} onKeys={() => onPage("keys")} />}
    {page === "keys" && <Keys path={path} onSent={reload} />}
  </>;
}

function Overview({ analytics, range }) {
  const format = new Intl.DateTimeFormat(undefined, range === "24h"
    ? { hour: "numeric", timeZone: "UTC" } : { month: "short", day: "numeric", timeZone: "UTC" });
  const rows = analytics.series;
  return <>
    <div className="metrics">
      {[["pulse", "Error events", analytics.totalEvents], ["layers", "Incident groups", analytics.incidentGroups], ["globe", "Environments", analytics.environmentCount]].map(([icon, label, value]) =>
        <article className="card metric" key={label}><div><span>{label}</span><Icon name={icon} size={17} /></div><strong>{count(value)}</strong></article>)}
    </div>
    <div className="analytics-grid">
      <article className="card chart-card"><div className="panel-heading"><h2>Error volume</h2><span className="muted tiny">UTC</span></div>
        <Trend values={rows.map((row) => row.count)} labels={rows.map((row) => format.format(new Date(row.start)))} />
      </article>
      <article className="card environment-card"><h2>By environment</h2>
        {analytics.environments.length ? <ul className="environments">{analytics.environments.map(({ environment, count: value }) =>
          <li key={environment}><span><i className="signal" />{environment}</span><strong>{count(value)}</strong></li>)}</ul> : <p className="muted">No events in this period.</p>}
      </article>
    </div>
  </>;
}

function IncidentList({ path, environments = [], revision, limited, onViewAll, onKeys }) {
  const [environment, setEnvironment] = useState("");
  const [offset, setOffset] = useState(0);
  const [results, setResults] = useState(null);
  const [selection, setSelection] = useState(null);
  const [error, setError] = useState("");
  const pageSize = limited ? 5 : 20;
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setResults(null);
    const query = new URLSearchParams({ limit: String(pageSize + 1), offset: String(offset) });
    if (environment) query.set("environment", environment);
    api(path + "/incidents?" + query, { signal: controller.signal }).then(({ incidents }) => setResults(incidents))
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [path, pageSize, offset, environment, revision]);

  return <section className="card incidents-card">
    <div className="panel-heading"><h2>{limited ? "Recent incidents" : "Incident groups"}</h2>
      {limited ? <button className="button ghost" onClick={onViewAll}>View all <Icon name="arrow" size={16}/></button> :
        <select aria-label="Filter errors by environment" value={environment} onChange={(event) => { setEnvironment(event.target.value); setOffset(0); }}>
          <option value="">All environments</option>{environments.map(({ environment }) => <option key={environment}>{environment}</option>)}
        </select>}
    </div>
    <Notice error>{error}</Notice>
    {results?.length ? <>
      <div className="incident-table">
        <div className="table-label" aria-hidden="true"><span>Issue</span><span>Environment</span><span>Events</span><span>Last seen</span></div>
        {results.slice(0, pageSize).map((item) => <button type="button" className="incident-row" key={item.id} onClick={() => setSelection(item.id)}>
          <span className="issue-title"><Icon name="errors" size={17} /><strong>{item.title}</strong></span><span><small className="tag">{item.environment}</small></span>
          <span>{count(item.eventCount)}</span><span>{date(item.lastSeen)}</span>
        </button>)}
      </div>
      {!limited && (offset > 0 || results.length > pageSize) && <div className="pagination">
        <button className="button secondary" disabled={!offset} onClick={() => setOffset(offset - pageSize)}>Previous</button>
        <button className="button secondary" disabled={results.length <= pageSize} onClick={() => setOffset(offset + pageSize)}>Next</button>
      </div>}
    </> : results ? <div className="inline-empty"><Icon name="pulse" /><p>{environment ? "No errors in this environment." : "No errors received yet."}</p>
      {!environment && <button className="button secondary" onClick={onKeys}>Connect your app <Icon name="arrow" size={16}/></button>}
    </div> : !error && <Notice>Loading errors…</Notice>}
    {selection && <IncidentDetail path={path + "/incidents/" + selection} onClose={() => setSelection(null)} />}
  </section>;
}

function IncidentDetail({ path, onClose }) {
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    api(path, { signal: controller.signal }).then(setItem)
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [path]);
  return <Dialog title="Incident details" onClose={onClose}>
    <Notice error>{error}</Notice>
    {item ? <div className="details">
      <h3>{item.title}</h3><p className="muted">{item.environment} · {count(item.eventCount)} events · First seen {date(item.firstSeen)}</p>
      <div className="summary"><h4><Icon name="spark" size={16} /> Summary</h4><p>{item.summary?.summary ?? "A summary isn’t available yet."}</p>
        {item.summary?.hints?.length > 0 && <ul>{item.summary.hints.map((hint, index) => <li key={index}>{hint}</li>)}</ul>}
      </div>
      <h4>Recent events</h4><ul className="events">{item.recentEvents.map((entry) => <li key={entry.eventId}><time>{date(entry.occurredAt)}</time><div>{entry.message}</div></li>)}</ul>
    </div> : !error && <Notice>Loading incident…</Notice>}
  </Dialog>;
}

function Keys({ path, onSent }) {
  const [keys, setKeys] = useState(null);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    api(path + "/keys", { signal: controller.signal }).then(({ keys }) => setKeys(keys))
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [path]);

  async function generate(event) {
    event.preventDefault();
    const name = new FormData(event.currentTarget).get("name");
    setBusy(true);
    setError("");
    try {
      const { key, ...metadata } = await api(path + "/keys", { method: "POST", body: { name } });
      setKeys((items) => [metadata, ...(items ?? [])]);
      setNewKey(key);
      setCopied(false);
      setNotice("");
      setCreating(false);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true);
    setError("");
    try {
      await api(path + "/keys/" + revoking.id, { method: "DELETE" });
      setKeys((items) => items.map((key) => key.id === revoking.id ? { ...key, revokedAt: new Date().toISOString() } : key));
      setRevoking(null);
    } catch (error) { setError(error.message); }
    finally { setBusy(false); }
  }

  async function copyKey() {
    try { await navigator.clipboard.writeText(newKey); setCopied(true); }
    catch { setNotice("Clipboard unavailable. Select and copy the key manually."); }
  }

  async function sendTest() {
    setBusy(true);
    setNotice("");
    try {
      await api("/v1/events", { method: "POST", key: newKey, body: { ...sample, eventId: crypto.randomUUID(), occurredAt: new Date().toISOString() } });
      onSent();
      setNotice("Test error accepted. Open Errors and refresh after the worker processes it.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  const sampleCode = ingestionExample.replace("API_ORIGIN", location.origin);
  return <>
    <section className="card keys-card"><div className="panel-heading"><h2>Ingest keys</h2><button className="button primary" onClick={() => { setCreating(true); setError(""); }}><Icon name="plus" size={17}/> Generate key</button></div>
      <p className="muted">Use an ingest key in your application to send errors to this project.</p>
      {!creating && !revoking && <Notice error>{error}</Notice>}
      {keys?.length ? <ul className="key-list">{keys.map((key) => <li key={key.id}><div><strong>{key.name}</strong><code>{key.prefix}…</code></div>
        {key.revokedAt ? <span className="tag">Revoked</span> : <button className="button ghost" onClick={() => { setRevoking(key); setError(""); }}>Revoke</button>}
      </li>)}</ul> : keys && <p className="inline-empty">No ingest keys yet.</p>}
    </section>
    <section className="card setup"><div className="panel-heading"><h2>Send an error from Node.js</h2><button className="button secondary" onClick={() => navigator.clipboard.writeText(sampleCode).then(() => setNotice("Example copied.")).catch(() => setNotice("Select the example to copy it manually."))}><Icon name="copy" size={16} /> Copy example</button></div>
      <p className="muted">Set <code>INCIDENT_INTEL_API_KEY</code> in your app’s environment.</p><pre><code>{sampleCode}</code></pre>{!newKey && <Notice>{notice}</Notice>}
    </section>
    {creating && <Dialog title="Generate ingest key" onClose={() => { if (!busy) setCreating(false); }}><form className="form" onSubmit={generate}>
      <label>Key name<input name="name" placeholder="e.g. Production" required maxLength={80} autoFocus /></label>
      <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? "Generating…" : "Generate key"}</button>
    </form></Dialog>}
    {newKey && <Dialog title="Copy your API key" onClose={() => setNewKey(null)}>
      <p className="muted">Save this key now. The full key won’t appear again after you close this window.</p>
      <div className="secret"><code>{newKey}</code><button className="button primary" onClick={copyKey} disabled={copied}><Icon name={copied ? "check" : "copy"} size={16} />{copied ? "Copied" : "Copy key"}</button></div>
      <Notice>{notice}</Notice><button className="button secondary" disabled={busy} onClick={sendTest}>{busy ? "Sending…" : "Send a test error"}</button>
    </Dialog>}
    {revoking && <Dialog title="Revoke API key" onClose={() => { if (!busy) setRevoking(null); }}>
      <p>Apps using <strong>{revoking.name}</strong> will stop sending errors until you give them another key.</p>
      <Notice error>{error}</Notice><button className="button danger-button" onClick={revoke} disabled={busy}>{busy ? "Revoking…" : "Revoke key"}</button>
    </Dialog>}
  </>;
}
