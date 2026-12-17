import { useState } from "react";
import { Brand, Icon } from "./ui.jsx";
import { Engine } from "./engine.jsx";
import { Workspace } from "./workspace.jsx";
import { createDemo } from "./demo.js";

const steps = [
  ["key", "Connect your app", "Create a project, generate an ingest key and save it in your server’s environment."],
  ["layers", "Group repeating errors", "Send errors over HTTP. Incident Intel groups matching events by project and environment."],
  ["spark", "Investigate an incident", "Read the original messages alongside an AI summary and suggestions for what to check next."],
];

export function Landing({ session }) {
  const [readExample] = useState(createDemo);
  const start = session ? "#/dashboard" : "#/signup";
  return <div className="marketing">
    <header className="public-header"><div className="shell nav">
      <Brand/>
      <nav aria-label="Main navigation">
        <a href="#demo">Product</a>
        <a href="#setup">How it works</a>
        <a href="https://github.com/kavyashah16/incident-intel" target="_blank" rel="noreferrer">GitHub <Icon name="external" size={14}/></a>
      </nav>
      <div className="nav-actions">{!session && <a href="#/login">Log in</a>}
        <a className="button dark" href={start}>{session ? "Dashboard" : "Get started"} <Icon name="arrow" size={16}/></a>
      </div>
    </div></header>
    <main>
      <section className="shell hero">
        <div className="hero-copy">
          <h1>Catch errors.<br/>See the pattern<span>.</span></h1>
          <p>Group recurring errors, track spikes across environments, and get AI summaries that help you decide where to look first.</p>
          <div className="hero-actions">
            <a className="button primary" href={start}>{session ? "Open dashboard" : "Start monitoring"}<Icon name="arrow" size={18}/></a>
            <a className="button secondary" href="#demo"><Icon name="play" size={17}/> Explore demo</a>
          </div>
        </div>
        <Engine/>
      </section>
      <section className="shell demo" id="demo" aria-label="Interactive demo with sample data">
        <Workspace example={readExample} start={start}/>
      </section>
      <section className="shell landing-setup" id="setup">
        <div><h2>How it works</h2>
          <ol>{steps.map(([icon, title, text]) => <li key={title}><Icon name={icon}/><div><h3>{title}</h3><p>{text}</p></div></li>)}</ol>
        </div>
        <div className="request-example">
          <div><Icon name="code" size={19}/> <strong>POST</strong> /v1/events</div>
          <pre><code><span>x-api-key:</span> INCIDENT_INTEL_API_KEY{"\n"}<span>Content-Type:</span> application/json{"\n\n"}{"{\n"}  <span>"eventId"</span>: "550e8400-e29b-41d4-a716-446655440000",{"\n"}  <span>"occurredAt"</span>: "2026-12-18T10:00:00Z",{"\n"}  <span>"environment"</span>: "production",{"\n"}  <span>"message"</span>: "Payment provider timed out"{"\n}"}</code></pre>
          <p>Use a unique ID and the time each error occurred.</p>
        </div>
      </section>
    </main>
    <footer className="shell footer"><Brand/><a href={start}>{session ? "Dashboard" : "Get started"} <Icon name="arrow" size={16}/></a></footer>
  </div>;
}
