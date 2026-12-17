import { Brand, Icon, Trend } from "./ui.jsx";

const features = [
  ["key", "Connect in minutes", "Create a project and copy its ingest key. Send errors from your app through a single API endpoint."],
  ["layers", "See the incidents behind the noise", "Repeated errors appear together with an event count, environment, and recent examples."],
  ["spark", "Start investigating faster", "Read a plain-English summary built from the actual events, then open those events to check the details."],
];

function DashboardPreview() {
  return <div className="preview" aria-label="Example dashboard with sample data">
    <div className="preview-top"><span><Icon name="overview" size={15} /> Checkout API</span><small>Example data</small></div>
    <div className="preview-body">
      <div className="preview-title"><h2>Error overview</h2><span className="mini-label">Last 7 days</span></div>
      <div className="preview-metrics"><span>Error events<strong>128</strong></span><span>Incident groups<strong>12</strong></span><span>Environments<strong>2</strong></span></div>
      <div className="preview-chart"><Trend values={[5, 10, 6, 14, 11, 18, 13, 16, 25, 18, 31, 23, 37, 29, 43, 35, 49, 40, 53]} labels={["Mon", "", "", "", "", "", "", "", "", "Thu", "", "", "", "", "", "", "", "", "Sun"]} preview /></div>
      <div className="preview-row"><Icon name="errors" size={16} /><span>Payment provider timeout</span><strong>42 events</strong></div>
      <div className="preview-row"><Icon name="errors" size={16} /><span>Could not connect to the database</span><strong>18 events</strong></div>
    </div>
  </div>;
}

export function Landing({ session }) {
  return <>
    <header className="site-header"><div className="shell nav"><Brand /><nav aria-label="Main navigation">
      <a className="nav-link" href="#features">Features</a>
      <a className="button secondary" href={session ? "#/dashboard" : "#/login"}>{session ? "Dashboard" : "Log in"}</a>
    </nav></div></header>
    <main>
      <section className="shell hero">
        <div className="hero-content">
          <p className="eyebrow"><span className="signal" /> Application error monitoring</p>
          <h1>See what broke.<br /><em>Know where to look.</em></h1>
          <p className="hero-description">Send application errors to Incident Intel. See what’s failing, how often it happens, and which events to inspect first.</p>
          <div className="hero-actions"><a className="button primary" href={session ? "#/dashboard" : "#/signup"}>{session ? "Open dashboard" : "Get started"}<Icon name="arrow" size={17} /></a><a className="button secondary" href="#features">Explore features</a></div>
        </div>
        <DashboardPreview />
      </section>
      <section id="features" className="feature-section"><div className="shell">
        <h2>From error report to investigation</h2>
        <div className="features">{features.map(([icon, title, description]) => <article className="card feature" key={icon}>
          <span className="feature-icon"><Icon name={icon} /></span><h3>{title}</h3><p>{description}</p>
        </article>)}</div>
      </div></section>
    </main>
    <footer className="shell footer"><Brand /><a href={session ? "#/dashboard" : "#/login"}>{session ? "Dashboard" : "Log in"}</a></footer>
  </>;
}
