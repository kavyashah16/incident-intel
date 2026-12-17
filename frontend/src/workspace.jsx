import { createContext, useContext, useEffect, useId, useRef, useState } from "react";
import { api } from "./api.js";
import { Brand, Dialog, Icon, Notice, count, date } from "./ui.jsx";
import { Trend } from "./trend.jsx";

const ReadProject = createContext(api);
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

const shellExample = `$event = @{
  eventId = [guid]::NewGuid().ToString()
  occurredAt = [datetime]::UtcNow.ToString("yyyy-MM-ddTHH:mm:ss.fffZ")
  environment = "development"
  message = "Payment provider timed out"
}
$event | ConvertTo-Json -Compress |
  curl.exe "API_ORIGIN/v1/events" \`
    -H "Content-Type: application/json" \`
    -H "x-api-key: $env:INCIDENT_INTEL_API_KEY" \`
    --data-binary "@-"`;

function IntegrationExample() {
  const [language, setLanguage] = useState("Node.js");
  const [message, setMessage] = useState("");
  const sampleCode = (language === "Node.js" ? ingestionExample : shellExample).replace("API_ORIGIN", location.origin);
  async function copy() {
    try {
      await navigator.clipboard.writeText(sampleCode);
      setMessage("Example copied.");
    } catch { setMessage("Select the example to copy it manually."); }
  }
  return <section className="card setup">
    <h2>Send an error</h2>
    <p className="muted">Set <code>INCIDENT_INTEL_API_KEY</code> in your server environment.</p>
    <div className="snippet">
      <div className="snippet-bar">
        {["Node.js","PowerShell"].map(name => <button key={name} aria-pressed={language === name} onClick={() => { setLanguage(name); setMessage(""); }}>{name}</button>)}
        <button type="button" title="Copy example" aria-label="Copy example" onClick={copy}><Icon name="copy" size={16}/></button>
      </div>
      <pre><code>{sampleCode}</code></pre>
    </div>
    <Notice>{message}</Notice>
  </section>;
}

export function Workspace({ session, onLogout, example, start }) {
  const read = example ?? api;
  const [projects, setProjects] = useState(null);
  const [projectId, setProjectId] = useState("");
  const [page, setPage] = useState("overview");
  const root = useRef(null);
  function navigate(next) {
    setPage(next);
    if (root.current?.getBoundingClientRect().top < 0) root.current.scrollIntoView({ block: "start" });
  }
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const project = projects?.find((item) => item.id === projectId);
  useEffect(() => {
    const controller = new AbortController();
    read("/projects", { signal: controller.signal }).then(({ projects }) => {
      setProjects(projects);
      let saved = "";
      try { if (!example) saved = localStorage.getItem("incident-intel:last-project") ?? ""; } catch {}
      setProjectId(projects.some((item) => item.id === saved) ? saved : projects[0]?.id ?? "");
    }).catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [read, example]);

  useEffect(() => {
    if (example || !projectId) return;
    try { localStorage.setItem("incident-intel:last-project", projectId); } catch {}
  }, [projectId, example]);

  function addProject(project) {
    setProjects((items) => [...(items ?? []), project]);
    setProjectId(project.id);
    setPage("keys");
    setCreating(false);
  }

  return <ReadProject.Provider value={read}><div className="workbench" ref={root}>
    <aside className="rail">
      <Brand/>
      <ProjectSwitcher projects={projects} project={project}
        onSelect={(id) => { if (id !== projectId) { setProjectId(id); setPage("overview"); } }}
        onCreate={example ? null : () => setCreating(true)} />
      {project && <nav className="project-tabs" aria-label="Project dashboard">
        {[["overview", "overview", "Overview"], ["errors", "errors", "Incidents"], ["keys", "key", "API keys"]].map(([id, icon, label]) =>
          <button type="button" key={id} aria-current={page === id ? "page" : undefined} onClick={() => navigate(id)}><Icon name={icon} size={18}/>{label}</button>)}
      </nav>}
      {!example && <>
        <button className="new-project" onClick={() => setCreating(true)}><Icon name="plus" size={17}/> New project</button>
        <div className="workspace-account"><span className="avatar">{session.email.slice(0,1).toUpperCase()}</span>
          <span title={session.email}>{session.email}</span>
          <button title="Sign out" aria-label="Sign out" onClick={() => onLogout().catch(error => setError(error.message))}><Icon name="out" size={17}/></button>
        </div>
      </>}
    </aside>
    <div className="workspace-body">
      <Notice error>{error}</Notice>
      {example && page === "keys" ? <div className="connection-layout"><div className="example-keys card"><Icon name="key" size={32}/><h2>Connect your own project</h2>
        <p>Generate a private ingest key in your workspace to start sending events.</p>
        <a className="button primary" href={start}>{start === "#/signup" ? "Create account" : "Open dashboard"} <Icon name="arrow" size={16}/></a>
      </div><IntegrationExample/></div> : project ? <ProjectView key={project.id} project={project} page={page} onPage={navigate} example={Boolean(example)}/> :
        projects ? <div className="first-project"><div>
          <h1>Create your first project</h1><p>Connect an application to receive errors and investigate incidents.</p>
          <button className="button primary" onClick={() => setCreating(true)}><Icon name="plus" size={17}/> Create project</button></div>
          <ol className="onboarding-steps">
            <li><Icon name="layers" /><div><strong>Name your application</strong><p>Keep data for each app separate.</p></div></li>
            <li><Icon name="key" /><div><strong>Generate an ingest key</strong><p>Authenticate requests from your application.</p></div></li>
            <li><Icon name="pulse" /><div><strong>Send a test error</strong><p>Investigate it in the Incidents tab.</p></div></li>
          </ol>
        </div> : !error && <Notice>Loading projects.</Notice>}
    </div>
    {creating && <CreateProject onClose={() => setCreating(false)} onCreate={addProject} />}
  </div></ReadProject.Provider>;
}

const projectTones = ["indigo", "teal", "amber", "rose", "slate"];
function ProjectMark({ project }) {
  const initials = project?.name.trim().split(/\s+/u).slice(0, 2).map(word => Array.from(word)[0]).join("").toUpperCase();
  const tone = project ? projectTones[Array.from(project.id).reduce((sum, char) => (Math.imul(sum, 31) + char.charCodeAt(0)) >>> 0, 0) % projectTones.length] : "indigo";
  return <span className="project-mark" data-tone={tone} aria-hidden="true">{initials || <Icon name="layers" size={20}/>}</span>;
}

function ProjectSwitcher({ projects, project, onSelect, onCreate }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const wrapper = useRef(null);
  const trigger = useRef(null);
  const search = useRef(null);
  const popupId = useId();
  const available = (projects ?? []).filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()));
  function close(restoreFocus = false) {
    setOpen(false);
    if (restoreFocus) trigger.current?.focus();
  }
  function select(id) {
    close(true);
    onSelect(id);
  }
  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    function outside(event) {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  function handleKey(event) {
    if (event.key === "Escape" && open) {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    }
    if (!open || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
    const choices = [...wrapper.current.querySelectorAll(".project-option")];
    if (!choices.length) return;
    event.preventDefault();
    const index = choices.indexOf(document.activeElement);
    const target = event.key === "ArrowDown" ? Math.min(choices.length - 1, index + 1) : index <= 0 ? -1 : index - 1;
    if (target < 0) search.current?.focus();
    else choices[target].focus();
  }

  return <div className="project-switcher" ref={wrapper} onKeyDown={handleKey} onBlur={(event) => {
    if (open && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <button type="button" ref={trigger} className="project-trigger" aria-label={"Switch project" + (project ? ": " + project.name : "")}
      aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? popupId : undefined}
      disabled={!projects} onClick={() => { if (open) close(); else { setQuery(""); setOpen(true); } }}>
      <ProjectMark project={project}/>
      <span className="project-trigger-text"><span>Project</span><strong title={project?.name}>{project?.name ?? (projects ? "Your workspace" : "Loading projects")}</strong></span>
      <Icon name="down" size={17}/>
    </button>
    {open && <div className="project-popover" id={popupId} role="dialog" aria-label="Choose a project">
      <div className="project-search"><Icon name="search" size={17}/><input ref={search} type="search" aria-label="Find a project" placeholder="Find a project..." value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => {
        if (event.key === "Enter" && available.length) { event.preventDefault(); select(available[0].id); }
      }}/></div>
      <div className="project-menu-heading"><strong>Your projects</strong><span>{projects?.length ?? 0}</span></div>
      <div className="project-options">
        {available.length ? available.map(item => <button type="button" key={item.id} className="project-option" aria-current={item.id === project?.id ? "true" : undefined} onClick={() => select(item.id)}>
          <ProjectMark project={item}/><span className="project-option-name">{item.name}</span>{item.id === project?.id && <Icon name="check" size={17}/>}
        </button>) : <p className="project-no-results">{query.trim() ? "No matching projects." : "You haven't created a project yet."}</p>}
      </div>
      {onCreate && <button type="button" className="project-create-option" onClick={() => { close(true); onCreate(); }}><span className="new-project-icon"><Icon name="plus" size={19}/></span><span>Create a new project</span></button>}
    </div>}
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
    <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? "Creating..." : "Create project"}</button>
  </form></Dialog>;
}

function ProjectView({ project, page, onPage, example }) {
  const read = useContext(ReadProject);
  const [range, setRange] = useState(example ? "24h" : "7d");
  const [filter, setFilter] = useState({ environment: "", selection: null });
  const [analytics, setAnalytics] = useState(null);
  const [analyticsError, setAnalyticsError] = useState("");
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((value) => value + 1);
  const path = "/projects/" + project.id;
  useEffect(() => {
    const controller = new AbortController();
    setAnalyticsError("");
    read(path + "/analytics?period=" + range, { signal: controller.signal })
      .then((data) => setAnalytics({ ...data, range }))
      .catch((error) => { if (!controller.signal.aborted) setAnalyticsError(error.message); });
    return () => controller.abort();
  }, [path, range, revision, read]);

  function openIncidents({ environment = "", selection = null } = {}) {
    setFilter({ environment, selection });
    onPage("errors");
  }

  return <>
    <div className="workspace-heading">
      <h1>{page === "keys" ? "API keys" : page === "errors" ? "Incidents" : "Overview"}</h1>
      <div className="workspace-actions">
        {page === "overview" && <select aria-label="Analytics date range" value={range} onChange={event => setRange(event.target.value)}>
          {periods.map(([value, label]) => <option value={value} key={value}>{label}</option>)}
        </select>}
        {example ? <span className="sample-tag">Demo data</span> : page !== "keys" && <button aria-label="Refresh" title="Refresh" className="icon-button" onClick={reload}><Icon name="refresh" size={16}/></button>}
      </div>
    </div>
    {page === "overview" && <>
      <Notice error>{analyticsError}</Notice>
      {analytics?.range === range ? <div className="analytics">
        <Overview analytics={analytics} range={range}/>
        <EnvironmentBreakdown analytics={analytics} onEnvironment={environment => openIncidents({environment})}/>
      </div> : !analyticsError && <div className="card"><Notice>Loading analytics...</Notice></div>}
      <RecentIncidents path={path} revision={revision} onOpen={selection => openIncidents({ selection })} onViewAll={() => openIncidents()} onKeys={() => onPage("keys")} />
    </>}
    {page === "errors" && <IncidentExplorer key={filter.environment + ":" + filter.selection} path={path} revision={revision} initialEnvironment={filter.environment} initialSelection={filter.selection} environments={analytics?.environments} onKeys={() => onPage("keys")} />}
    {page === "keys" && <Keys path={path} onSent={reload} onViewErrors={() => { reload(); openIncidents(); }} />}
  </>;
}

function Overview({ analytics, range }) {
  return <section className="card volume">
    <div className="metric-line">
      <div><span><Icon name="pulse" size={16}/> Error events</span><strong>{count(analytics.totalEvents)}</strong></div>
      <div><span><Icon name="layers" size={16}/> Incident groups</span><strong>{count(analytics.incidentGroups)}</strong></div>
      <small>{range === "24h" ? "Hourly" : "Daily"} / UTC</small>
    </div>
    <Trend key={range} rows={analytics.series} range={range}/>
  </section>;
}

const environmentColors = ["#ff5b21","#35393f","#a2abb4","#e9b762","#618d85"];

function EnvironmentBreakdown({ analytics, onEnvironment }) {
  let offset = 0;
  const segments = analytics.environments.map(({count}, i) => {
    const start = offset;
    offset += count / analytics.totalEvents * 100;
    return environmentColors[i % environmentColors.length] + " " + start + "% " + offset + "%";
  });
  return <section className="card breakdown"><h2>Environments</h2>
    <div className="ring" style={{background: segments.length ? "conic-gradient(" + segments.join(",") + ")" : undefined}}>
      <strong>{count(analytics.environmentCount)}</strong>
    </div>
    {segments.length ? <ul className="environments">{analytics.environments.map(({ environment, count: value }, index) =>
      <li key={environment}><button className="environment-link" onClick={() => onEnvironment(environment)}><span><i style={{ background: environmentColors[index % environmentColors.length] }}/>{environment}</span><strong>{count(value)}</strong><Icon name="arrow" size={14}/></button></li>)}</ul>
      : <p className="muted">No events in this period.</p>}
  </section>;
}

function useIncidents(path, { limit, offset = 0, environment = "", search = "", sort = "recent", revision }) {
  const read = useContext(ReadProject);
  const [state, setState] = useState({ results: null, error: "" });
  useEffect(() => {
    const controller = new AbortController();
    setState({ results: null, error: "" });
    const query = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (environment) query.set("environment", environment);
    if (search) query.set("q", search);
    if (sort !== "recent") query.set("sort", sort);
    read(path + "/incidents?" + query, { signal: controller.signal }).then(({ incidents }) => setState({ results: incidents, error: "" }))
      .catch((error) => { if (!controller.signal.aborted) setState({ results: null, error: error.message }); });
    return () => controller.abort();
  }, [path, limit, offset, environment, search, sort, revision, read]);
  return state;
}

function RecentIncidents({ path, revision, onOpen, onViewAll, onKeys }) {
  const { results, error } = useIncidents(path, { limit: 5, revision });
  return <section className="card recent-incidents"><div className="panel-heading"><h2>Recent incidents</h2><button className="button ghost" onClick={onViewAll}>All incidents <Icon name="arrow" size={15}/></button></div>
    <Notice error>{error}</Notice>
    {results?.length ? <div className="recent-list">
      {results.map(item => <button className="recent-row" key={item.id} onClick={() => onOpen(item.id)}>
        <span className="error-icon"><Icon name="errors" size={17}/></span>
        <span className="recent-title"><strong>{item.title}</strong><small>{item.environment} · {date(item.lastSeen)}</small></span>
        <span className="event-count"><strong>{count(item.eventCount)}</strong><small>total events</small></span><Icon name="arrow" size={16}/>
      </button>)}
    </div> : results ? <div className="inline-empty"><Icon name="pulse"/><p>No errors received yet.</p><button className="button secondary" onClick={onKeys}>Connect your app <Icon name="arrow" size={15}/></button></div> : !error && <Notice>Loading incidents.</Notice>}
  </section>;
}

function IncidentExplorer({ path, environments = [], revision, initialEnvironment = "", initialSelection, onKeys }) {
  const [environment, setEnvironment] = useState(initialEnvironment);
  const [draft, setDraft] = useState("");
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("recent");
  const [offset, setOffset] = useState(0);
  const [selection, setSelection] = useState(initialSelection);
  const investigation = useRef(null);
  const pageSize = 20;
  const { results, error } = useIncidents(path, { limit: pageSize + 1, offset, environment, search, sort, revision });
  const visible = results?.slice(0, pageSize);
  const active = visible?.find(item => item.id === selection) ?? visible?.[0];
  function reset() { setOffset(0); setSelection(null); }

  return <section className="explorer">
    <div className="incident-filters">
      <form className="incident-search" role="search" onSubmit={(event) => { event.preventDefault(); setSearch(draft.trim()); reset(); }}>
        <Icon name="search" size={17}/><input type="search" aria-label="Search error messages" placeholder="Search error messages" value={draft} maxLength={160}
          onChange={(event) => { setDraft(event.target.value); if (!event.target.value) { setSearch(""); reset(); } }} />
        <button className="button secondary">Search</button>
      </form>
      <select aria-label="Filter errors by environment" value={environment} onChange={(event) => { setEnvironment(event.target.value); reset(); }}>
        <option value="">All environments</option>
        {[...new Set([...environments.map((item) => item.environment), ...(environment ? [environment] : [])])].map((name) => <option key={name}>{name}</option>)}
      </select>
      <select aria-label="Sort incidents" value={sort} onChange={(event) => { setSort(event.target.value); reset(); }}>
        <option value="recent">Most recent</option><option value="volume">Most events</option>
      </select>
    </div>
    <div className="explorer-grid">
      <div className="explorer-inbox">
        <div className="inbox-header"><strong>Incident groups</strong><span>{visible ? visible.length + (results.length > pageSize ? "+" : "") + " shown" : ""}</span></div>
        <Notice error>{error}</Notice>
        {visible?.length ? <div className="inbox-list">
          {visible.map((item) => <button type="button" className="inbox-row" aria-pressed={active?.id === item.id} key={item.id} onClick={() => { setSelection(item.id); if (window.matchMedia("(max-width: 750px)").matches) investigation.current?.scrollIntoView({block:"start"}); }}>
            <span className="error-icon"><Icon name="errors" size={17}/></span><span className="inbox-copy"><strong>{item.title}</strong><small>{item.environment} · {date(item.lastSeen)}</small></span><span className="inbox-count">{count(item.eventCount)}</span>
          </button>)}
        </div> : results ? <div className="inline-empty"><Icon name="pulse"/><p>{search || environment ? "No matching incidents." : "No errors received yet."}</p>
          {!environment && !search && <button className="button secondary" onClick={onKeys}>Connect your app</button>}</div> : !error && <Notice>Loading errors.</Notice>}
        {results && (offset > 0 || results.length > pageSize) && <div className="pagination">
          <button className="button secondary" disabled={!offset} onClick={() => { setOffset(offset - pageSize); setSelection(null); }}>Previous</button>
          <button className="button secondary" disabled={results.length <= pageSize} onClick={() => { setOffset(offset + pageSize); setSelection(null); }}>Next</button>
        </div>}
      </div>
      <div className="investigation" ref={investigation}>
        {active ? <IncidentDetail key={active.id} path={path + "/incidents/" + active.id} revision={revision}/> :
          <div className="investigation-empty"><Icon name="errors" size={30}/><h3>{results ? "No incident selected" : "Incident details"}</h3><p>Select an incident to inspect its events and summary.</p></div>}
      </div>
    </div>
  </section>;
}

function IncidentDetail({ path, revision }) {
  const read = useContext(ReadProject);
  const [item, setItem] = useState(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    read(path, { signal: controller.signal }).then(setItem)
      .catch((error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [path, revision, read]);
  return <>
    <Notice error>{error}</Notice>
    {item ? <article className="details">
      <div className="detail-header"><span className="tag">{item.environment}</span><span className="muted tiny">Incident details</span><h2>{item.title}</h2></div>
      <dl className="detail-facts"><div><dt>Total events</dt><dd>{count(item.eventCount)}</dd></div><div><dt>First seen</dt><dd>{date(item.firstSeen)}</dd></div><div><dt>Last seen</dt><dd>{date(item.lastSeen)}</dd></div></dl>
      <div className="summary"><div className="panel-heading"><h3><Icon name="spark" size={17}/> Summary</h3>{item.summary?.source === "llm" && <span className="tag">AI-generated</span>}</div><p>{item.summary?.summary ?? "A summary isn't available yet."}</p>
        {item.summary?.hints?.length > 0 && <ul>{item.summary.hints.map((hint, index) => <li key={index}>{hint}</li>)}</ul>}
      </div>
      <div className="event-heading"><h3>Recent events</h3><span className="muted tiny">{item.recentEvents.length} of {count(item.eventCount)}</span></div>
      <ul className="events">{item.recentEvents.map((entry) => <li key={entry.eventId}><span className="timeline-dot"/><time>{date(entry.occurredAt)}{entry.release && " · " + entry.release}</time><pre>{entry.message}</pre></li>)}</ul>
    </article> : !error && <Notice>Loading incident.</Notice>}
  </>;
}
function Keys({ path, onSent, onViewErrors }) {
  const [keys, setKeys] = useState(null);
  const [creating, setCreating] = useState(false);
  const [newKey, setNewKey] = useState(null);
  const [revoking, setRevoking] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [testSent, setTestSent] = useState(false);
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
      setTestSent(false);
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
      setTestSent(true);
      setNotice("Test error accepted. It will appear once the worker stores it.");
    } catch (error) { setNotice(error.message); }
    finally { setBusy(false); }
  }

  return <div className="connection-layout">
    <section className="card keys-card"><div className="panel-heading"><h2>Ingest keys</h2><button className="button primary" onClick={() => { setCreating(true); setError(""); }}><Icon name="plus" size={17}/> Generate key</button></div>
      <p className="muted">Use an ingest key in your application to send errors to this project.</p>
      {!creating && !revoking && <Notice error>{error}</Notice>}
      {keys?.length ? <ul className="key-list">{keys.map((key) => <li key={key.id}><div><strong>{key.name}</strong><code>{key.prefix}…</code></div>
        {key.revokedAt ? <span className="tag">Revoked</span> : <button className="button ghost" onClick={() => { setRevoking(key); setError(""); }}>Revoke</button>}
      </li>)}</ul> : keys && <p className="inline-empty">No ingest keys yet.</p>}
    </section>
    <IntegrationExample/>
    {creating && <Dialog title="Generate ingest key" onClose={() => { if (!busy) setCreating(false); }}><form className="form" onSubmit={generate}>
      <label>Key name<input name="name" placeholder="e.g. Production" required maxLength={80} autoFocus /></label>
      <Notice error>{error}</Notice><button className="button primary" disabled={busy}>{busy ? "Generating…" : "Generate key"}</button>
    </form></Dialog>}
    {newKey && <Dialog title="Copy your API key" onClose={() => setNewKey(null)}>
      <p className="muted">Save this key now. The full key won’t appear again after you close this window.</p>
      <div className="secret"><code>{newKey}</code><button className="button primary" onClick={copyKey} disabled={copied}><Icon name={copied ? "check" : "copy"} size={16} />{copied ? "Copied" : "Copy key"}</button></div>
      <Notice>{notice}</Notice><div className="workspace-actions"><button className="button secondary" disabled={busy || testSent} onClick={sendTest}>{busy ? "Sending…" : "Send a test error"}</button>{testSent && <button className="button primary" onClick={onViewErrors}>View errors <Icon name="arrow" size={16} /></button>}</div>
    </Dialog>}
    {revoking && <Dialog title="Revoke API key" onClose={() => { if (!busy) setRevoking(null); }}>
      <p>Apps using <strong>{revoking.name}</strong> will stop sending errors until you give them another key.</p>
      <Notice error>{error}</Notice><button className="button danger-button" onClick={revoke} disabled={busy}>{busy ? "Revoking…" : "Revoke key"}</button>
    </Dialog>}
  </div>;
}
