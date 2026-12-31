import { type PointerEventHandler, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { CatalogReply } from "../api/CatalogReply.ts";
import type { FileVariable } from "../api/FileVariable.ts";
import type { Variable } from "../api/Variable.ts";
import { client } from "../client.ts";
import { openEditor } from "../formula/Editor.tsx";
import { type Edited, editedSource, isFormulaText } from "../formula/rules.ts";
import { useRead } from "../read.ts";
import { describeSource, displayName, type Known, sourceGroups, textChoices } from "../sources.ts";
import { requestVariables } from "../variables.ts";
import {
  addStep,
  commitRanks,
  copySleeve,
  type Draft,
  editStep,
  isRank,
  isTextFilter,
  keepCopy,
  moveStep,
  removeSleeve,
  removeStep,
  renameSleeve,
  renameSource,
  setSource,
  sleeveName,
  sourceOf,
  type Step,
} from "./draft.ts";
import { useRowDrag } from "./drag.ts";
import { NumberInput } from "./NumberInput.tsx";
import { Picker } from "./Picker.tsx";
import { changeDraft, changeDrafts } from "./state.ts";

const COMPARISONS = [
  [">", "More than (>)"],
  ["<", "Less than (<)"],
  [">=", "At least (≥)"],
  ["<=", "At most (≤)"],
] as const;

type Kind = "filter" | "rank";

/** The Steps section: Add filter and Add rank, the sleeve tabs with Copy,
 *  the name field and Remove, and the active sleeve's steps. A new step
 *  first shows as a "New filter" or "New rank" row that asks for its source;
 *  it joins the draft once a source is chosen. When steps move, each row
 *  slides from its old place to its new one, and the moved row lifts and
 *  settles with a short tint; a new row fades in. A step's numbered handle
 *  drags it to another place. A page that asks for reduced motion gets no
 *  animation. */
export function Steps({ draft, resets, sleeve, setSleeve, catalog, library, note }: {
  draft: Draft;
  /** Reset strategy reuses the default step ids but starts new edits. */
  resets: number;
  sleeve: number;
  setSleeve: (sleeve: number) => void;
  catalog: CatalogReply | null;
  library: readonly Variable[] | null;
  /** Why the picker lists no or few sources, while it does. */
  note: string;
}) {
  const [pending, setPending] = useState<Kind | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const slide = useRef<{ before: Map<string, number>; moved: string | null; dragged: string | null } | null>(null);
  const focus = useRef<string | null>(null);
  const steps = draft.sleeves[sleeve]?.steps ?? [];
  const known: Known = { own: draft.variables, library: library ?? [], catalog };

  // Another sleeve drops the pending row.
  useEffect(() => setPending(null), [sleeve]);

  useLayoutEffect(() => {
    const motion = slide.current;
    slide.current = null;
    if (motion && list.current) animate(list.current, motion.before, motion.moved, motion.dragged);
    if (focus.current) document.getElementById(focus.current)?.focus();
    focus.current = null;
  });

  /** Notes where each row is before a change, so the rows can slide; a
   *  dragged row follows the pointer instead. */
  const before = (moved: string | null, dragged: string | null = null) => {
    const rows = [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])];
    slide.current = { before: new Map(rows.map((row) => [row.dataset.row!, row.getBoundingClientRect().top])), moved, dragged };
  };
  const drag = useRowDrag(list, (id, to) => {
    before(null, id);
    changeDraft((current) => moveStep(current, sleeve, Number(id), to));
  });
  const isText = (name: string) => textChoices(name, catalog) !== null;

  const choose = (kind: Kind, name: string) => {
    before(null);
    let id = 0;
    changeDraft((current) => {
      const [next, added] = addStep(current, sleeve, kind, name, isText(name));
      id = added;
      return next;
    });
    setPending(null);
    // The new step's first control: a Rank's order, a Filter's value.
    focus.current = kind === "rank" ? `step-direction-${id}` : `step-value-${id}`;
  };
  const move = (step: Step, offset: -1 | 1) => {
    before(String(step.id));
    const to = steps.indexOf(step) + offset;
    const edge = to === 0 ? "up" : to === steps.length - 1 ? "down" : null;
    const direction = offset < 0 ? "up" : "down";
    focus.current = `step-${edge === direction ? (direction === "up" ? "down" : "up") : direction}-${step.id}`;
    changeDraft((current) => moveStep(current, sleeve, step.id, to));
  };
  const remove = (step: Step) => {
    before(null);
    const at = steps.indexOf(step);
    const next = steps.filter((other) => other !== step)[Math.min(at, steps.length - 2)];
    focus.current = next ? `step-remove-${next.id}` : "add-filter";
    changeDraft((current) => removeStep(current, sleeve, step.id));
  };
  /** Opens the formula editor for a step; Use makes the step read the
   *  result, and changes the draft's own variable when one was edited. A
   *  rename or a delete in the library changes both drafts. */
  const formula = (title: string, use: string, edited: Edited | null, onUse: (source: string) => void) =>
    openEditor({
      title,
      use,
      catalog,
      own: draft.variables,
      edited,
      onUse: (source: string, own?: FileVariable) => {
        if (own) changeDraft((current) => ({ ...current, variables: { ...current.variables, [source]: own } }));
        onUse(source);
      },
      onRenamed: (from, to) => changeDrafts((current) => renameSource(current, from, to)),
      onDeleted: (gone, entries) => changeDrafts((current) => keepCopy(current, gone, entries)),
    });
  const open = (kind: Kind) => {
    before(null);
    setPending(kind);
    focus.current = "filter-search-new";
  };

  const total = draft.sleeves.length;
  return (
    <section className="extra-filters" id="strategy-steps-section" aria-labelledby="strategy-steps-title">
      <div className="toolbar">
        <div className="section-heading">
          <h3 id="strategy-steps-title">Steps</h3>
          <p className="hint">Steps run in order. Drag a step by its number to move it. A Filter keeps the stocks that pass. A Rank orders them and keeps its rank range.</p>
        </div>
        <div className="strategy-step-actions">
          <button type="button" id="add-filter" onClick={() => open("filter")}>
            + Add filter
          </button>{" "}
          <button type="button" id="add-rank" onClick={() => open("rank")}>
            + Add rank
          </button>
        </div>
      </div>
      <div className="sleeve-row">
        <div id="sleeve-tabs" role="group" aria-label="Sleeves">
          {draft.sleeves.map((other, i) => (
            <button type="button" key={i} data-sleeve={i} aria-pressed={i === sleeve ? "true" : "false"} onClick={() => setSleeve(i)}>
              {sleeveName(other, i)}
            </button>
          ))}
        </div>
        <button
          type="button"
          id="sleeve-copy"
          onClick={() => {
            changeDraft((current) => copySleeve(current, sleeve));
            setSleeve(total);
          }}
        >
          + Copy this sleeve
        </button>
        <span id="sleeve-edit" hidden={total < 2}>
          <label htmlFor="sleeve-name">Sleeve name</label>
          <input
            id="sleeve-name"
            type="text"
            maxLength={256}
            autoComplete="off"
            spellCheck={false}
            value={draft.sleeves[sleeve]?.name ?? ""}
            placeholder={sleeveName({ name: "", steps }, sleeve)}
            onChange={(event) => {
              const name = event.currentTarget.value;
              changeDraft((current) => renameSleeve(current, sleeve, name));
            }}
          />
          <button
            type="button"
            id="sleeve-remove"
            onClick={() => {
              changeDraft((current) => removeSleeve(current, sleeve));
              setSleeve(Math.min(sleeve, total - 2));
              requestAnimationFrame(() => document.querySelector<HTMLElement>('#sleeve-tabs [aria-pressed="true"]')?.focus());
            }}
          >
            Remove sleeve
          </button>
        </span>
      </div>
      <ol id="strategy-steps" aria-label="Strategy steps" ref={list} {...drag.events}>
        {steps.map((step, i) => (
          <StepRow
            key={`${resets}-${step.id}`}
            step={step}
            number={i + 1}
            last={i === steps.length - 1}
            known={known}
            loaded={library !== null}
            groups={sourceGroups(isRank(step) ? "rank" : "filter", catalog, library)}
            note={note}
            onSource={(name) => {
              changeDraft((current) => setSource(current, sleeve, step.id, name, isText(name)));
              focus.current = isRank(step) ? `step-direction-${step.id}` : `step-value-${step.id}`;
            }}
            onFormula={(edited, onUse) => formula(`Step ${i + 1} · ${isRank(step) ? "Rank" : "Filter"}`, `Update step ${i + 1}`, edited, onUse)}
            onEdit={(edit) => changeDraft((current) => editStep(current, sleeve, step.id, edit))}
            onRanks={(key) => changeDraft((current) => commitRanks(current, sleeve, step.id, key))}
            onMove={(offset) => move(step, offset)}
            onRemove={() => remove(step)}
            onGrab={drag.start}
            dragged={drag.dragged === String(step.id)}
          />
        ))}
        {pending && (
          <li className="condition-row condition-pending" data-row="new">
            <span className="step-name">New {pending}</span>
            <Picker
              id="new"
              kind={pending}
              label=""
              title={`New ${pending}`}
              groups={sourceGroups(pending, catalog, library)}
              note={note}
              onChoose={(name) => choose(pending, name)}
              onCreate={() => formula(`New ${pending}`, `Add as ${pending}`, null, (source) => choose(pending, source))}
            />
            <div className="condition-actions">
              <button
                type="button"
                onClick={() => {
                  setPending(null);
                  focus.current = "add-filter";
                }}
              >
                Cancel
              </button>
            </div>
          </li>
        )}
      </ol>
      <details className="how-it-works">
        <summary>How this works</summary>
        <p className="hint" id="strategy-ranking-help">
          The last Rank sets the final order and ranks; filters after it add no replacements. Each selected stock receives equal weight. Latest mode ranks at the latest cached close. Backtests
          rebalance on the selected fixed or random schedule.
        </p>
        <p className="hint">Auto-run works in Latest stock picks: turn it off to change several settings, then select Screen latest. A dated test runs from Add to queue.</p>
        <p className="hint">
          Sales-based operating yield spread: latest eligible annual sales × the simple average of operating margins from 3 consecutive annual reports ÷ screen-date EV, minus the US 10-year Treasury
          yield. Each annual operating margin is operating income ÷ sales. Use the latest saved Treasury yield on or before the screen date. Enter 5 for a spread of 5 percentage points. Missing
          years, operating inputs or Treasury yields fail this condition.
        </p>
        <p className="hint">
          Three-year metric divides current EV by mean EBITDA from three consecutive annual reports available at the screening date; stocks missing a year are excluded. Yield is EBITDA ÷ EV, the
          reciprocal of the multiple (EV ÷ EBITDA). A higher yield and a lower multiple both mean a cheaper stock.
        </p>
      </details>
    </section>
  );
}

type Edit = Parameters<typeof editStep>[3];

/** One step: its numbered handle, source picker, comparison or order, and
 *  value or ranks, then Edit formula (for a variable or formula text), Move
 *  up, Move down and Remove. The handle reads "Step 1 · Filter" to a screen
 *  reader and shows the number in a badge. */
function StepRow({ step, number, last, known, loaded, groups, note, onSource, onFormula, onEdit, onRanks, onMove, onRemove, onGrab, dragged }: {
  step: Step;
  number: number;
  last: boolean;
  known: Known;
  /** Whether the library has been read. */
  loaded: boolean;
  groups: ReturnType<typeof sourceGroups>;
  note: string;
  onSource: (name: string) => void;
  /** Opens the formula editor with `edited` (null: an empty formula); Use
   *  calls `onUse`. */
  onFormula: (edited: Edited | null, onUse: (source: string) => void) => void;
  onEdit: (edit: Edit) => void;
  onRanks: (key: "from" | "to") => void;
  onMove: (offset: -1 | 1) => void;
  onRemove: () => void;
  onGrab: PointerEventHandler<HTMLSpanElement>;
  dragged: boolean;
}) {
  const key = step.id;
  const kind = isRank(step) ? "Rank" : "Filter";
  const name = `Step ${number} · ${kind}`;
  const source = sourceOf(step);
  const edited = editedSource(source, known, loaded);
  // A number filter on formula text shows the display its threshold is read
  // in: the default display of the formula's unit, which a check without a
  // display answers.
  const typed = !isRank(step) && !isTextFilter(step) && isFormulaText(source, known, loaded);
  const variables = requestVariables(known.own, known.library);
  const typedRead = useRead(() => (typed ? client.formula({ formula: source, variables }) : Promise.resolve(null)), [typed ? source : "", typed ? JSON.stringify(variables) : ""]);
  const typedDisplay = typedRead.state === "done" && typedRead.value && "checked" in typedRead.value ? typedRead.value.checked.display : undefined;
  let middle;
  let value;
  if (isRank(step)) {
    middle = (
      <select id={`step-direction-${key}`} aria-label={`${name} order`} value={step.order} onChange={(event) => onEdit({ order: event.currentTarget.value as "highest" | "lowest" })}>
        <option value="highest">Highest first</option>
        <option value="lowest">Lowest first</option>
      </select>
    );
    const ranks = (end: "from" | "to", label: string) => (
      <NumberInput
        id={`step-rank_${end}-${key}`}
        aria-label={`${name} ${label}`}
        min={1}
        step={1}
        required
        value={step[end]}
        onChange={(event) => {
          const typed = event.currentTarget.valueAsNumber;
          if (Number.isSafeInteger(typed)) onEdit({ [end]: typed });
        }}
        onCommit={() => onRanks(end)}
      />
    );
    value = (
      <span className="condition-value">
        <span className="condition-unit">Ranks</span>
        {ranks("from", "first rank")}
        <span className="condition-unit">to</span>
        {ranks("to", "last rank")}
      </span>
    );
  } else if (isTextFilter(step)) {
    const choices = [...new Set([...(textChoices(source, known.catalog) ?? []), ...(step.value ? [step.value] : [])])];
    middle = (
      <select id={`step-op-${key}`} aria-label={`${name} comparison`} value={step.op} onChange={(event) => onEdit({ op: event.currentTarget.value as "is" | "is not" })}>
        <option value="is">Is</option>
        <option value="is not">Is not</option>
      </select>
    );
    value = (
      <select id={`step-value-${key}`} aria-label={`${name} value`} value={step.value} onChange={(event) => onEdit({ value: event.currentTarget.value })}>
        <option value="">Choose…</option>
        {choices.map((choice) => (
          <option value={choice} key={choice}>
            {choice}
          </option>
        ))}
      </select>
    );
  } else {
    const display = describeSource(source, known)?.display ?? typedDisplay;
    middle = (
      <select id={`step-op-${key}`} aria-label={`${name} comparison`} value={step.op} onChange={(event) => onEdit({ op: event.currentTarget.value as (typeof COMPARISONS)[number][0] })}>
        {COMPARISONS.map(([op, label]) => (
          <option value={op} key={op}>
            {label}
          </option>
        ))}
      </select>
    );
    value = (
      <span className="condition-value">
        <input
          id={`step-value-${key}`}
          aria-label={`${name} value`}
          inputMode="decimal"
          autoComplete="off"
          placeholder="Enter value"
          value={step.value}
          onChange={(event) => onEdit({ value: event.currentTarget.value })}
        />
        {display && display !== "text" && <span className="condition-unit">{displayName(display)}</span>}
      </span>
    );
  }
  // A compact button keeps its full name as its accessible name and tooltip.
  const button = (action: string, label: string, text: string, onClick: () => void, disabled = false) => (
    <button type="button" id={`step-${action}-${key}`} aria-label={`${label} ${name.toLowerCase()}`} title={label} disabled={disabled} onClick={onClick}>
      {text}
    </button>
  );
  return (
    <li className={`condition-row step-${isRank(step) ? "rank" : "filter"}${dragged ? " step-dragged" : ""}`} data-row={key}>
      <span className="step-name step-handle" title="Drag to move this step" onPointerDown={onGrab}>
        <span className="step-hide">Step </span>
        <span className="step-number">{number}</span>
        <span className="step-hide"> · </span>
        {kind}
      </span>
      <Picker
        id={String(key)}
        kind={isRank(step) ? "rank" : "filter"}
        label={source}
        title={name}
        groups={groups}
        note={note}
        onChoose={onSource}
        onCreate={() => onFormula(null, onSource)}
      />
      {middle}
      {value}
      <div className="condition-actions">
        {edited && button("edit", "Edit formula", "Edit formula", () => onFormula(edited, onSource))}
        {button("up", "Move up", "↑", () => onMove(-1), number === 1)}
        {button("down", "Move down", "↓", () => onMove(1), last)}
        {button("remove", "Remove", "✕", onRemove)}
      </div>
    </li>
  );
}

/** Slides each row from where it was (`before`, by row) to where it is. The
 *  moved row lifts, slides and settles with a tint; a chosen source slides
 *  from the New row to its step; a row that was not there fades in. The
 *  dragged row follows the pointer instead. */
function animate(list: HTMLElement, before: Map<string, number>, moved: string | null, dragged: string | null): void {
  const rows = [...list.querySelectorAll<HTMLElement>("[data-row]")];
  if (!before.size || !rows.length || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  for (const row of rows) {
    const id = row.dataset.row!;
    if (id === dragged) continue;
    // The previous visual position is in before. Measure the new layout
    // without any slide still running from the preceding reorder.
    for (const animation of row.getAnimations()) animation.cancel();
    const start = before.get(id) ?? before.get("new");
    if (start === undefined) {
      row.animate([{ opacity: 0, transform: "translateY(-6px)" }, { opacity: 1, transform: "none" }], { duration: 200, easing: "ease-out" });
      continue;
    }
    const shift = start - row.getBoundingClientRect().top;
    if (id === moved || !before.has(id))
      row.animate(
        [
          { transform: `translateY(${shift}px) scale(1.01)`, boxShadow: "0 0 0 6px #fff,0 14px 30px #102e252e", backgroundColor: "#fff", zIndex: 1, easing: "cubic-bezier(.2,.8,.2,1)" },
          { offset: 0.5, transform: "none", boxShadow: "0 0 0 6px #e3f0e7,0 2px 6px #102e2514", backgroundColor: "#e3f0e7", zIndex: 1 },
          { transform: "none", boxShadow: "0 0 0 6px #e3f0e700,0 0 0 #102e2500", backgroundColor: "#e3f0e700", zIndex: 1 },
        ],
        { duration: 700 },
      );
    else if (Math.abs(shift) >= 1) row.animate([{ transform: `translateY(${shift}px)` }, { transform: "none" }], { duration: 330, easing: "cubic-bezier(.2,.8,.2,1)" });
  }
}
