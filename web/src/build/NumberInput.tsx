import { type ComponentProps, useLayoutEffect, useRef } from "react";

type Props = Omit<ComponentProps<"input">, "type" | "value" | "defaultValue" | "ref"> & {
  value: number;
  onCommit?: () => void;
};

/** The draft holds whole numbers. Let the browser keep an empty or partial
 * edit for constraint validation, and sync it when the draft value changes.
 * A rank reconciles its bounds on the native change event (Enter or blur). */
export function NumberInput({ value, onCommit, ...props }: Props) {
  const field = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = field.current!;
    if (input.valueAsNumber !== value) input.value = String(value);
  }, [value]);

  useLayoutEffect(() => {
    if (!onCommit) return;
    const input = field.current!;
    input.addEventListener("change", onCommit);
    return () => input.removeEventListener("change", onCommit);
  }, [onCommit]);

  return <input {...props} type="number" defaultValue={value} ref={field} />;
}
