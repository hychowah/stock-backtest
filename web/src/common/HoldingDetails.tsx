import { useEffect, useRef, useState } from "react";
import type { Trail } from "../describe.ts";
import { StepTrail } from "./StepTrail.tsx";

/** Both latest picks and saved holdings show their recorded fields and trail here. */
export function HoldingDetails({ symbol, name, sector, fields, trails }: {
  symbol: string;
  name: string;
  sector: string;
  fields: [string, string][];
  trails: Trail[];
}) {
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (open) dialog.current?.showModal(); }, [open]);
  return <>
    <button type="button" className="holding-open" aria-label={`Details for ${symbol}`} aria-haspopup="dialog" onClick={() => setOpen(true)}>Details <span aria-hidden="true">↗</span></button>
    {open && <dialog className="holding-dialog" ref={dialog} aria-label={`${symbol} holding details`} onClose={() => setOpen(false)} onClick={(event) => { if (event.target === dialog.current) dialog.current?.close(); }}>
      <article>
        <div className="holding-dialog-heading"><span className="eyebrow">Follow the evidence</span><button type="button" onClick={() => dialog.current?.close()} aria-label="Close holding details">✕</button></div>
        <span className="holding-monogram" aria-hidden="true">{symbol.slice(0, 1)}</span>
        <span className="eyebrow">{symbol} · {sector || "Unknown sector"}</span>
        <h2>{name}</h2>
        <h3>Why this stock was selected</h3>
        <StepTrail trails={trails}/>
        <h3>Recorded values</h3>
        <dl>{fields.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      </article>
    </dialog>}
  </>;
}
