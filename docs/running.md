# Running the program

This page is for the person who runs Stock Backtest every day on one Linux
computer. The [command-line guide](command-line.md) gives the details of each
command.

## The runtime folder

`install.sh` installs the program in `~/runtime/stock-backtest`:

| Part | What it is |
|---|---|
| `bin/bt` | The program. Without `--home`, it uses the folder above `bin/`. |
| `web/` | The website that `bin/bt serve` serves. |
| `bin/backtest-web` | The terminal launcher and nightly maintenance command. |
| `logs/update.log` | Application builds, nightly data updates and updates started by the site. |
| `installed-commit` | The Git commit that was installed. |
| `source-checkout` | The local Git checkout whose committed `main` is installed nightly. |
| `raw/` | The raw provider files. `install.sh` does not make or change it. |
| `data/` | The prepared data (`data/prepared/`), the list of runs (`data/app.sqlite`), the result files (`data/runs/`) and the update record (`data/update.json`). |

## Install and update the program

From the source checkout, with no tracked changes, run:

```bash
./install.sh
```

The installer needs Python 3, Git, Rust, Node/npm, rsync and a systemd user
manager. It builds an isolated snapshot of the checkout's committed `HEAD`,
then installs the program, website, launcher and user units. It waits for any
data update to finish before replacing files. It does not download data,
restart the website or enable a timer. Build failures leave the installation
alone. Compiler output is reused under the source checkout's ignored
`tmp/application-build/`.

After a manual install, stop the site, prepare the data when no update runs,
and start it with the launcher below:

```bash
~/runtime/stock-backtest/bin/bt data prepare
~/runtime/stock-backtest/bin/backtest-web
```

For the initial switch from a directly launched `bt serve`, stop that terminal
first. On Windows, replace the existing `backtest-web.cmd` launcher with
[`ops/backtest-web.cmd`](../ops/backtest-web.cmd). It uses Ubuntu in WSL and
retains the Tailscale forward and browser opening behavior.

## Automatic application and data updates

Enable the existing daily timer once:

```bash
loginctl enable-linger
systemctl --user enable --now bt-update.timer
```

At 23:00 UTC (07:00 Hong Kong time), maintenance checks **local committed
`main`**. It does not fetch or pull Git, and ignores the checkout's current
branch and uncommitted edits. Keep that checkout available.

When the commit changes, it builds while the installed site keeps running,
waits for an active data update to finish, stops the managed website,
installs, prepares the data and restarts the website if it was open. An
unchanged commit needs no build or restart. A stopped website stays stopped.
It then runs `bt data update` as before. A failed build keeps the installed
version, still runs the data update and retries the build the next night.

Linger permits maintenance without an open terminal. A missed timer runs at
the next start. Output goes to `logs/update.log`. Disable both automatic
application and data updates with `systemctl --user disable --now
bt-update.timer`. Data-page updates remain available.

If installation or preparation fails after the website stops, it stays
stopped: there is no rollback across prepared-data formats. Check the log,
fix the reported error, rerun `./install.sh` if installation was incomplete,
then prepare data and start the launcher. Do not prepare while a data update
runs (`bin/bt data status` shows its state).

## Start and stop the site

```bash
~/runtime/stock-backtest/bin/backtest-web
```

The launcher starts `bt-web.service` and follows its logs. The site is at
`http://127.0.0.1:3000`, on this computer only; use a forward for other devices.
Keep the terminal open. Ctrl+C or closing it stops the site. During an
application installation, stopping waits for activation to finish and then
stops the replacement, so it cannot unexpectedly come back. An interrupted
backtest returns to the queue; a data update continues.

The website service is not enabled at login. Use one launcher terminal at a
time. Direct `bt serve` remains available for development, but automatic
application updates manage only the named website service.

## The data page

- **Update data** starts `bt data update` as a process of its own. You can
  close the page while it runs.
- **Stop update** stops it safely and keeps the saved files. A stop before
  preparation leaves the data unprepared; a stop during preparation lets it
  finish.
- **Continue update** shows after an update that stopped, was interrupted or
  failed, and starts it again.

The page names the outcome: **Data updated**, **Updated, with failed items**,
**Update stopped**, **Update interrupted** or **Update failed**.
[Updating the data](command-line.md#updating-the-data) gives the rules for
stopping, continuing and each outcome.

## One writer of raw/

Only one update runs on a runtime folder at a time. A second one stops with
"an update is already running". While an update runs, do not copy files into
`raw/` and do not run `bin/bt data prepare`: the update prepares the data
itself when it ends.

## Back up

Back up `raw/`. Do not plan to download it again: a full history takes many
thousands of requests, and the report values that the provider showed first
cannot be downloaded again. Back up `data/app.sqlite` and `data/runs/`
together: they hold the list of runs, the queue, the variable library and
the result files. Stop the site before you copy them. `data/prepared/` needs
no backup: `bin/bt data prepare` makes it again from `raw/`.
