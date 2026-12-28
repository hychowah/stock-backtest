# Architecture

Where code lives and where new code goes. Change this page in the same commit
that adds, moves or removes an area. [Development notes](development.md)
describes how the parts work and how to test them.

## Areas

| Area | Paths | Owns | Uses |
|---|---|---|---|
| Numbers | `crates/numbers/` | The number behavior that results depend on, equal to Python's bit for bit | Nothing |
| Tables | `crates/tables/` | The keyed-table export format and its comparison | Nothing |
| Market data | `crates/market-data/` | The raw files (`src/raw/`), the prepared store, the built-ins and parameters, the `data` commands. Only this crate opens raw and store files | Numbers, Tables |
| Engine | `crates/engine/` | Strategy files and formulas, selection, schedules, runs, the result file and its views, the run commands | Market data, Numbers, Tables |
| Fetch | `crates/fetch/` | The data update: the provider's client (`src/provider.rs`), what an update asks for, and the update itself, the only caller of Market data's raw writer | Market data |
| App | `crates/app/` | `bt serve`: the run list and queue, the worker, the variable library and the HTTP routes | Engine, Market data, Tables |
| Commands | `crates/bt/` | The `bt` program: arguments to a request, the reply as JSON. Its tests check the product through commands and HTTP | Every crate |
| Website shared | `web/src/*.ts`, `web/src/common/`, `web/src/charts/`, `web/src/formula/` | Rules and data access that several workspaces use; `client.ts` makes every request. `back.ts`, which both pages start, answers a page that frames the site | `web/src/api/` |
| Website workspaces | `web/src/build/`, `review/`, `runs/`, `data/` | One workspace each: its views, and its own rules beside them | Website shared. `review` and `runs` open the builder through `build/Build.tsx`, and `data` uses the shell's `Navigation` |
| Website shell | `web/src/shell/`, `main.tsx` | Navigation, the status bar and the workspaces put together | Workspaces, Website shared |
| API types | `web/src/api/` | The request and reply types, written by `cargo test`. Never edited by hand | Nothing |
| Operations | `install.sh`, `ops/`, `tests/test_runtime.py` | Installation, the nightly update and the launcher | The built `bt` |

## Where new code goes

- A new command: its request, reply and handler in the `commands.rs` of the
  crate that owns the data (`market-data` or `engine`), and its arguments in
  `crates/bt/src/main.rs`.
- A new route: a module of `crates/app/src/` that calls the same handler as
  the command. A reply type derives `TS`, so that `cargo test` writes it to
  `web/src/api/`.
- A new view of a result file: its own file in `crates/engine/src/`, beside
  `views.rs`.
- A new built-in or parameter: `crates/market-data/src/builtins.rs` or
  `parameters.rs`, and its name in `crates/engine/src/names.rs`.
- A new request to the provider: `crates/fetch/src/provider.rs`, the only
  place that can build one.
- A new part of the website: a rule that several workspaces need goes in a
  plain module of `web/src/`; a rule of one workspace goes beside its views.
- A behavior with its own state or lifecycle gets its own file, even with one
  caller.

## Boundaries

- Numbers, Tables, Market data and Engine never depend on Fetch, App or a
  network or server library. A strategy calculation never downloads. Checked
  by the rule "calculation crates stay offline".
- No folder of `web/src/` calls the network itself: `web/src/client.ts`
  does. Checked by the rule "website requests go through client.ts".
- Website shared code never imports a workspace or the shell. Checked by the
  rule "shared website code does not import a workspace".

## Known debt

| File or area | Problem | Where its code should go |
|---|---|---|
| `crates/engine/src/formula.rs` | 1,306 lines: the formula model, the measures, the reader, the writer and the picture | A `formula/` folder: the reader in one file, the writer and the picture in another |
| `crates/engine/src/strategy.rs` | 814 lines: the strategy model, its file form and the reader of strategy text | The reader in its own file |
| `crates/engine/src/views.rs` | 805 lines: every view of a result file in one file | One file for each group of views (sectors, contributions, explore, holdings) |
| `web/src/live.ts` | Shared state imports `data/update.ts` | Move `statusInterval` to a shared module |
| `web/src/formula.test.ts` | A shared rule's test imports `build/state.ts` | See the formula editor in the area check |
| `web/src/runs.ts` | The data page imports `errorNote` from the rules of the run list | Move `errorNote` to `format.ts` |
| `crates/market-data/src/commands.rs` | `store.rs` and `updates.rs` import `Home`, the runtime's paths, from the commands above them | `Home` in its own file |
| `crates/market-data/src/reports.rs` | `annual.rs` imports `convert`, while `reports.rs` imports `annual.rs` | Move `convert` to `series.rs` |

## Area check

Which parts should become a module of their own, checked at 777b939. No known
bug came from the three proposed parts.

| Part | Result |
|---|---|
| Formula editor of the website | Proposed. `web/src/formula.ts` imports the builder's draft (`draft.ts`) for `renameSource` and `keepCopy`, which only `build/Steps.tsx` calls. The draft, which only the builder and those two functions use, and the two functions belong in `web/src/build/`; the editor's rules belong in `web/src/formula/`. The import rule for shared website code then guards it and needs one exception fewer |
| Formula language of the engine | Proposed, as part of the split of `formula.rs` above. `formula.rs` imports how a decimal is written from `strategy.rs`, which imports `formula.rs`. The decimal code belongs in its own file, and `evaluation.rs` and `names.rs` in the `formula/` folder |
| Saved data of the app | Proposed. `crates/app/src/store.rs` answers in HTTP statuses (`http::Failure`), which `bt save`, the worker and the server's start take off again, and `library.rs` holds the SQL of a table that `store.rs` creates. The store needs its own error, and the library's SQL belongs beside it |
| Raw files, prepared store, update files | Fine: each has one owner and no import from the code that uses it, except `Home` above |
| Annual values, reports, valuation, screen, built-ins, parameters | Fine: one chain of readings, except `convert` above |
| Selection, values, schedule, run, portfolio, statistics, exports | Fine: they read downward, and run and portfolio are one calculation. The cross-section export uses the run commands' check of a request |
| Results and views, strategy reader | Fine as areas; their splits are listed above |
| Fetch, Commands, Numbers, Tables, API types | Fine: one purpose each |
| App routes and worker | Fine: thin over the engine and the store |
| Website workspaces, shell, charts, common and the other shared modules | Fine: the imports between workspaces are the ones in the table of areas |
| Operations | Fine: installation, update and launcher share the same locks |

## Checks

The pre-commit hook runs `python3 tools/check_structure.py --staged` with the
three boundary rules in `tools/structure.json`. Fix a failure by removing the
forbidden import or moving the code; allowing a file in a rule is the owner's
decision. A file over 800 lines gets a note, which never fails a commit: check
whether the file holds more than one job, and split it only where its parts
change for different reasons.
