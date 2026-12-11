import { type PointerEvent, type RefObject, useLayoutEffect, useRef, useState } from "react";

/** Drag a step by its handle. Crossing another row's middle moves the
 *  step in the draft. The list keeps pointer capture when React moves rows. */
export function useRowDrag(list: RefObject<HTMLOListElement | null>, onPlace: (id: string, to: number) => void) {
  const drag = useRef<{ row: HTMLElement; pointerId: number; clientY: number; grab: number } | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);

  // The list is the rows' offset parent. Layout positions exclude the
  // transforms that let a row follow the pointer and its neighbors slide.
  const follow = (current: NonNullable<typeof drag.current>) => {
    const top = current.clientY - current.grab - list.current!.getBoundingClientRect().top;
    current.row.style.transform = `translateY(${top - current.row.offsetTop}px)`;
    return top + current.row.offsetHeight / 2;
  };
  useLayoutEffect(() => {
    const current = drag.current;
    if (!current) return;
    if (list.current?.contains(current.row)) follow(current);
    else {
      // Resetting the strategy can replace the row with one of the same id.
      drag.current = null;
      setDragged(null);
      if (list.current?.hasPointerCapture(current.pointerId)) list.current.releasePointerCapture(current.pointerId);
    }
  });

  const start = (event: PointerEvent<HTMLSpanElement>) => {
    if (drag.current || !event.isPrimary || event.button !== 0) return;
    const row = event.currentTarget.closest<HTMLElement>("[data-row]")!;
    event.preventDefault();
    list.current!.setPointerCapture(event.pointerId);
    const grab = event.clientY - row.getBoundingClientRect().top;
    for (const animation of row.getAnimations()) animation.cancel();
    drag.current = { row, pointerId: event.pointerId, clientY: event.clientY, grab };
    follow(drag.current);
    setDragged(row.dataset.row!);
  };
  const move = (event: PointerEvent<HTMLOListElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    current.clientY = event.clientY;
    const middle = follow(current);
    const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-row]:not([data-row="new"])')];
    const to = rows.filter((other) => other !== current.row && other.offsetTop + other.offsetHeight / 2 < middle).length;
    if (to !== rows.indexOf(current.row)) onPlace(current.row.dataset.row!, to);
  };
  const end = (event: PointerEvent<HTMLOListElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointerId) return;
    drag.current = null;
    setDragged(null);
    const row = current.row;
    const from = row.style.transform;
    row.style.transform = "";
    if (from && !matchMedia("(prefers-reduced-motion: reduce)").matches)
      row.animate([{ transform: from }, { transform: "none" }], { duration: 180, easing: "ease-out" });
  };

  return { dragged, start, events: { onPointerMove: move, onPointerUp: end, onPointerCancel: end, onLostPointerCapture: end } };
}
