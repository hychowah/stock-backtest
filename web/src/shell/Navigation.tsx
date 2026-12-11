type Workspace = "build" | "runs" | "review" | "data";

/** Shared navigation for the research workspaces and the separate data page. */
export function Navigation({ active, queued, result = null }: { active: Workspace; queued?: number; result?: number | null }) {
  const index = active === "data" ? "index.html" : "";
  const items = [
    { view: "build", label: "Build strategy", href: index + "#/build", path: "M4 7h9m5 0h2M4 17h2m5 0h9M13 4v6M7 14v6" },
    { view: "runs", label: "Runs & saved", href: index + "#/runs", path: "m3 7 9-4 9 4-9 4-9-4Zm0 5 9 4 9-4M3 17l9 4 9-4" },
    { view: "review", label: "Result review", href: index + "#/results" + (result === null ? "" : `/${result}`), path: "M4 4v16h16M7 15l4-5 4 2 5-7" },
    { view: "data", label: "Data & preparation", href: "data.html", path: "M4 5c0-4 16-4 16 0S4 9 4 5Zm0 0v14c0 4 16 4 16 0V5M4 12c0 4 16 4 16 0" },
  ];
  return <nav id="workspace-nav" aria-label="Research workspace">
    <a className="workspace-brand" href={index + "#/build"}>
      <svg className="brand-mark" viewBox="0 0 36 36" aria-hidden="true"><rect width="36" height="36" rx="11" fill="currentColor"/><path d="M9 12h8l10 12M9 24h8l10-12" fill="none" stroke="#fff" strokeWidth="2.3" strokeLinecap="round"/><circle cx="11" cy="18" r="1.3" fill="#d5e7a5"/></svg>
      <span>Stock Backtest<small>Research studio</small></span>
    </a>
    <span className="navigation-label">Workspace</span>
    {items.map((item) => <a key={item.view} href={item.href} aria-current={active === item.view ? "page" : undefined}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.path}/></svg>
      <span>{item.label}</span>
      {item.view === "runs" && queued !== undefined && <span id="workspace-queue-count">{queued}</span>}
    </a>)}
    <div className="navigation-note">A little more signal.<br/>A little less noise.<small>Research from saved market data</small></div>
  </nav>;
}
