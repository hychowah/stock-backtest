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
| Website shared | `web/src/*.ts`, `web/src/common/`, `web/src/charts/`, `web/src/formula/` | Rules and data access that several workspaces use; `client.ts` makes every request | `web/src/api/` |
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
  `views.rs`, which is over the size limit.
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
| `web/src/formula.test.ts` | A shared rule's test imports `build/state.ts` | Move that case to a test of the build workspace |

## Checks

The pre-commit hook runs `python3 tools/check_structure.py --staged` with the
limits in `tools/structure.json`: a file over 800 lines may grow at most 50
lines past its recorded size, and the three boundary rules hold. Fix a failure
by moving code. Raising a recorded size or allowing a file in a rule is the
owner's decision.
