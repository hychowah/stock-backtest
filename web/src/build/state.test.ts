import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultDraft, renameSource } from "./draft.ts";
import { bothDrafts } from "./state.ts";

test("a library change applies to the live draft and to a held run's draft", () => {
  const live = defaultDraft();
  live.sleeves[0]!.steps.push({ rank: "Cheap", order: "highest", from: 1, to: 5, id: 9 });
  const held = { run: { id: 7 } as never, draft: structuredClone(live) };
  const rename = (draft: typeof live) => renameSource(draft, "cheap", "Cheaper");
  const next = bothDrafts({ live, held, fresh: false }, rename);
  assert.equal(next.live.sleeves[0]!.steps.at(-1)!.id, 9);
  assert.deepEqual([next.live, next.held!.draft].map((draft) => (draft.sleeves[0]!.steps.at(-1) as { rank: string }).rank), ["Cheaper", "Cheaper"]);
  assert.equal(next.held!.run, held.run);
  // Without a held run only the live draft changes; an unchanged default draft stays fresh.
  const alone = bothDrafts({ live: defaultDraft(), held: null, fresh: true }, rename);
  assert.equal(alone.held, null);
  assert.equal(alone.fresh, true);
});
