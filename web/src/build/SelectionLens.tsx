import type { CSSProperties } from "react";
import type { Screen } from "./Latest.tsx";
import { count, marketName } from "../format.ts";

/** Final counts come from the completed screen; the drawing is not a progress scale. */
export function SelectionLens({ screen, stale, screening }: { screen: Screen | null; stale: boolean; screening: boolean }) {
  const reply = screen?.reply;
  return <aside className="selection-lens" aria-label="Selection summary" aria-busy={screening}>
    <span className="eyebrow">The selection lens</span>
    <h2>A market.<br/>A handful of ideas.</h2>
    <p>Every holding has a path through your rules. Open its details to follow the evidence.</p>
    <svg className="selection-threads" viewBox="0 0 240 140" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => <g key={i} style={{ "--thread": i } as CSSProperties}><path d={`M ${24 + i * 24} 15 C ${24 + i * 24} 70, ${96 + i * 6} 65, ${96 + i * 6} 125`} fill="none" stroke="currentColor" opacity=".25"/><circle cx={24 + i * 24} cy="15" r="3"/><circle cx={96 + i * 6} cy="125" r="3"/></g>)}
    </svg>
    <div className="selection-count"><strong key={reply?.identity}>{reply ? count(reply.picks.length) : "—"}</strong><span>selected stocks</span></div>
    <span className="selection-state" role="status">{screening ? "Screening saved market data…" : stale ? "Previous screen · settings changed" : reply ? `${marketName(reply.market)} · ${reply.day}` : "Your screen will appear here."}</span>
  </aside>;
}
