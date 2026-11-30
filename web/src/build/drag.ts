import type { RefObject } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";

/** The pointer handlers for one row's handle. */
export type Handle = {
  onPointerDown: (event: PointerEvent) => void;
  onPointerMove: (event: PointerEvent) => void;
  onPointerUp: () => void;
  onPointerCancel: () => void;
};

/** Dragging a step row by its handle. The row follows the pointer; once its
 *  middle passes the middle of another row, `onPlace` moves it there, so the
 *  other rows make room while the drag goes on. Pointer events serve mouse,
 *  pen and touch alike. Rows are the list's `[data-row]` items; the pending
 *  "new" row stays where it is. */
export function useRowDrag(list: RefObject<HTMLElement | null>, onPlace: (id: string, to: number) => void) {
  /** The dragged row's id, where the pointer is and where it holds the row,
   *  both from the top of the list. */
  const drag = useRef<{ id: string; y: number; grab: number } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);

  const rows = () => [...(list.current?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].filter((row) => row.dataset.row !== "new");
  const fromTop = (event: PointerEvent) => event.clientY - (list.current?.getBoundingClientRect().top ?? 0);
  /** Keeps the dragged row under the pointer, wherever the layout put it. */
  const follow = () => {
    const current = drag.current;
    const row = current && rows().find((other) => other.dataset.row === current.id);
    if (current && row) row.style.transform = `translateY(${current.y - current.grab - row.offsetTop}px)`;
  };
  // A move re-renders the list; the row stays under the pointer.
  useLayoutEffect(follow);

  const start = (id: string) => (event: PointerEvent) => {
    const row = rows().find((other) => other.dataset.row === id);
    if (!event.isPrimary || event.button !== 0 || !row) return;
    event.preventDefault();
    (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    const y = fromTop(event);
    drag.current = { id, y, grab: y - row.offsetTop };
    setDragged(id);
  };
  const move = (event: PointerEvent) => {
    const current = drag.current;
    const all = rows();
    const row = current && all.find((other) => other.dataset.row === current.id);
    if (!current || !row) return;
    current.y = fromTop(event);
    follow();
    // Layout places, not the slides in progress, decide the order.
    const middle = current.y - current.grab + row.offsetHeight / 2;
    const to = all.filter((other) => other !== row && other.offsetTop + other.offsetHeight / 2 < middle).length;
    if (to !== all.indexOf(row)) onPlace(current.id, to);
  };
  const end = () => {
    const current = drag.current;
    const row = current && rows().find((other) => other.dataset.row === current.id);
    drag.current = null;
    setDragged(null);
    if (!row) return;
    const from = row.style.transform;
    row.style.transform = "";
    if (from && !matchMedia("(prefers-reduced-motion: reduce)").matches) row.animate([{ transform: from }, { transform: "none" }], { duration: 180, easing: "ease-out" });
  };

  /** The dragged row's id, and the handlers for a row's handle. */
  return {
    dragged,
    handle: (id: string): Handle => ({ onPointerDown: start(id), onPointerMove: move, onPointerUp: end, onPointerCancel: end }),
  };
}
