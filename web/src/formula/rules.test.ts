import assert from "node:assert/strict";
import { test } from "node:test";
import type { CheckedFormula } from "../api/CheckedFormula.ts";
import type { CatalogReply } from "../api/CatalogReply.ts";
import type { Variable } from "../api/Variable.ts";
import { faultLine, faultRange, formulaWords, spelling, typingMatches, useSource } from "./rules.ts";

const fault = (start: number, end: number, message = "“Revnue” is not a known name or a variable of this file.") => ({ code: "UNKNOWN_NAME", message, start, end, suggestions: [] });

test("a fault's range, counted in code points, is where a suggestion goes and what the check line quotes", () => {
  const replace = (text: string, start: number, end: number, value: string) => {
    const [from, to] = faultRange(text, { start, end });
    return text.slice(0, from) + value + text.slice(to);
  };
  assert.equal(replace("Revnue / Total assets", 0, 6, "Revenue"), "Revenue / Total assets");
  // "𝑥" is one code point and two UTF-16 units; "×" is one of each.
  assert.equal(replace("[𝑥 ratio] × Revnue - 1", 12, 18, "Revenue"), "[𝑥 ratio] × Revenue - 1");
  assert.equal(replace("max(ROE 2", 7, 7, ","), "max(ROE, 2");
  // The line quotes the characters at fault when the message does not.
  assert.equal(faultLine("Revnue / 2", fault(0, 6)), "✗ “Revnue” is not a known name or a variable of this file.");
  assert.equal(faultLine("𝑥 max(ROE, 2", fault(6, 12, "Give a number of years.")), "✗ Give a number of years. (“ROE, 2”)");
});

const entry = (id: number, name: string, uses: string[] = []): Variable => ({ id, name, formula: `ROE * ${id}`, display: "percent", favourite: false, uses });

test("a name that does not start with a letter is typed in brackets, with ] doubled", () => {
  assert.equal(spelling("Total debt"), "Total debt");
  assert.equal(spelling("Équité"), "Équité");
  assert.equal(spelling("3y ROE"), "[3y ROE]");
  assert.equal(spelling("_x [a]"), "[_x [a]]]");
  assert.equal(spelling("Ⅻ index"), "[Ⅻ index]");
});

test("the typing list: the fragment at the caret, the names it begins a word of, those that start with it first, at most 8", () => {
  const catalog = {
    names: [
      { name: "Enterprise value", kind: "built-in", category: "Market", unit: "USD", display: "usd_million", step_only: false },
      { name: "Enterprise value in dollars", kind: "field", category: "Size and listing", unit: "USD", display: "usd", step_only: true },
      { name: "Total debt", kind: "input", category: "Balance sheet", unit: "USD", display: "usd_million", step_only: false },
      { name: "Net debt", kind: "measure", category: "Balance sheet", unit: "USD", display: "usd_million", step_only: false },
      { name: "Total debt/EBITDA", kind: "built-in", category: "Debt and liquidity", unit: "scalar", display: "multiple", step_only: false },
    ],
    functions: [
      { form: "average(INPUT, N years)", meaning: "the mean" },
      { form: "A / positive(B)", meaning: "B above zero" },
    ],
  } as unknown as CatalogReply;
  const words = formulaWords([entry(1, "3y debt"), entry(2, "Debt cover")], catalog);
  assert.deepEqual(
    words.map((word) => [word.name, word.text, word.detail]),
    [
      ["3y debt", "[3y debt]", "My variable"],
      ["Debt cover", "Debt cover", "My variable"],
      ["Enterprise value", "Enterprise value", "$ million"],
      ["Total debt", "Total debt", "$ million"],
      ["Net debt", "Net debt", "$ million"],
      ["Total debt/EBITDA", "Total debt/EBITDA", "Multiple (×)"],
      ["average", "average(", "the mean"],
      ["positive", "positive(", "B above zero"],
    ],
  );
  const names = (before: string) => {
    const found = typingMatches(before, words);
    return found && [found.start, ...found.words.map((word) => word.name)];
  };
  assert.deepEqual(names("Total debt / Enter"), [13, "Enterprise value"]);
  // "total d" covers two words; the names that start with it come first.
  assert.deepEqual(names("2 * total  D"), [4, "Total debt", "Total debt/EBITDA"]);
  // "debt" begins a word of five names: Debt cover starts with it, the rest keep their order.
  assert.deepEqual(names("debt"), [0, "Debt cover", "3y debt", "Total debt", "Net debt", "Total debt/EBITDA"]);
  assert.deepEqual(names("ROE * pos"), [6, "positive"]);
  // No start inside a word, none that matches, and one match that is the fragment itself.
  assert.equal(names("xenter"), null);
  assert.equal(names("Revenue + 1"), null);
  assert.equal(names("Net debt"), null);
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `Debt ${i}`, text: `Debt ${i}`, detail: "" }));
  assert.equal(typingMatches("debt", many)!.words.length, 8);
});

const checked = (canonical: string, display: CheckedFormula["display"] = "percent"): CheckedFormula => ({
  canonical,
  unit: "scalar",
  display,
  displays: ["number", "multiple", "percent", "percentage_points"],
  picture: { name: canonical },
});

test("Use keeps the source while its text and display are unchanged, else uses the formula text in its default display", () => {
  const opened = { source: "Asset turnover", text: "Revenue/Total assets", display: "multiple" };
  assert.equal(useSource(opened, "Revenue/Total assets", "multiple", checked("Revenue / Total assets")), "Asset turnover");
  assert.equal(useSource(opened, "Revenue / Total assets * 2", "percent", checked("Revenue / Total assets * 2")), "Revenue / Total assets * 2");
  // Another display than the default needs a saved variable.
  assert.equal(useSource(opened, "Revenue/Total assets", "percent", checked("Revenue / Total assets")), "Revenue / Total assets");
  assert.equal(useSource(null, "Revenue/Total assets", "multiple", checked("Revenue / Total assets")), null);
  // Formula text opened from a step has the default display.
  assert.equal(useSource({ source: "ROE*2", text: "ROE*2", display: null }, "ROE*2", "percent", checked("ROE * 2")), "ROE*2");
});
