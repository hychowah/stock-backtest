#!/usr/bin/env python3
"""Install committed versions and coordinate the terminal with daily maintenance.

Systemd owns the website process. activation.lock serializes start/stop with
publication; update.lock excludes data downloads during publication/preparation.
Build failures never change the installation. There is no data-format rollback.
"""

from contextlib import contextmanager
import fcntl
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile


RUNTIME = Path.home() / "runtime/stock-backtest"
SITE = "bt-web.service"


def run(*args, capture=False, **kwargs):
    """Run a command; cancellation waits for graceful termination, never SIGKILL."""
    with subprocess.Popen(args, stdout=subprocess.PIPE if capture else None,
                          text=True, **kwargs) as child:
        try:
            output, _ = child.communicate()
        except BaseException:
            child.terminate()
            child.wait()
            raise
        if child.returncode:
            raise subprocess.CalledProcessError(child.returncode, args)
        return output.strip() if capture else None


@contextmanager
def lock(name):
    (RUNTIME / "data").mkdir(parents=True, exist_ok=True)
    with (RUNTIME / "data" / name).open("a") as file:
        fcntl.flock(file, fcntl.LOCK_EX)
        yield


def active():
    return run("systemctl", "--user", "show", SITE, "--property=ActiveState", "--value",
               capture=True) == "active"


def revision(source, ref):
    return run("git", "-C", source, "rev-parse", "--verify", ref + "^{commit}", capture=True)


def build(source, commit, stage):
    """Build only archived commit bytes, keeping a reusable compiler cache outside it."""
    archive = stage / "source.tar"
    run("git", "-C", source, "archive", "--format=tar", "--output", archive, commit)
    run("tar", "-xf", archive, "-C", stage)
    archive.unlink()
    shutil.copy2(stage / "ops/runtime.py", stage / "backtest-web")
    target = source / "tmp/application-build/target"
    env = dict(os.environ, CARGO_TARGET_DIR=str(target))
    run("cargo", "build", "--release", "--locked", "-p", "bt", cwd=stage, env=env)
    shutil.copy2(target / "release/bt", stage / "bt")
    run("npm", "ci", cwd=stage / "web")
    run("npm", "run", "build", cwd=stage / "web")


def replace(source, destination):
    temporary = destination.with_name(destination.name + ".new")
    shutil.copy2(source, temporary)
    temporary.replace(destination)


def publish(source, commit, stage):
    """Publish built files and service definitions; callers hold both runtime locks."""
    binary = RUNTIME / "bin"
    units = Path.home() / ".config/systemd/user"
    for folder in (binary, RUNTIME / "web", RUNTIME / "logs", units):
        folder.mkdir(parents=True, exist_ok=True)
    replace(stage / "bt", binary / "bt")
    replace(stage / "backtest-web", binary / "backtest-web")
    (binary / "backtest-web").chmod(0o755)
    run("rsync", "-a", "--delete", str(stage / "web/dist") + "/", str(RUNTIME / "web") + "/")
    (RUNTIME / "source-checkout").write_text(str(source) + "\n")
    # The compiler and Node live in the installing user's PATH, which a user
    # service does not inherit from the terminal that later starts it.
    environment = os.environ["PATH"].replace("%", "%%").replace('"', '\\"')
    (units / SITE).write_text(f"""[Unit]
Description=Stock Backtest website

[Service]
ExecStart={binary}/bt serve
KillMode=process
SendSIGKILL=no
TimeoutStopSec=infinity
""")
    (units / "bt-update.service").write_text(f"""[Unit]
Description=Update Stock Backtest and its data

[Service]
Type=oneshot
Environment="PATH={environment}"
ExecStart={binary}/backtest-web nightly
StandardOutput=append:{RUNTIME}/logs/update.log
StandardError=append:{RUNTIME}/logs/update.log
SendSIGKILL=no
TimeoutStartSec=infinity
TimeoutStopSec=infinity
""")
    (units / "bt-update.timer").write_text("""[Unit]
Description=Update Stock Backtest and its data every day

[Timer]
OnCalendar=*-*-* 23:00:00 UTC
Persistent=true

[Install]
WantedBy=timers.target
""")
    run("systemctl", "--user", "daemon-reload")
    (RUNTIME / "installed-commit").write_text(commit + "\n")
    print(f"Installed {commit}.", flush=True)


def install(source):
    source = source.resolve()
    if run("git", "-C", source, "status", "--porcelain", "--untracked-files=no", capture=True):
        raise RuntimeError("Commit the checkout's tracked changes before installing.")
    commit = revision(source, "HEAD")
    (source / "tmp").mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="install-", dir=source / "tmp") as folder:
        stage = Path(folder)
        build(source, commit, stage)
        with lock("update.lock"), lock("activation.lock"):
            publish(source, commit, stage)
    print("Installed without restarting. Restart the website, then prepare data when no update runs.")


def nightly():
    # Selection and builds may fail without preventing the usual data update.
    # Errors after activation starts must propagate: old prepared formats cannot
    # safely be restored after a new version partially prepares the markets.
    with tempfile.TemporaryDirectory(prefix="bt-install-") as folder:
        stage = Path(folder)
        changed = False
        try:
            source = Path((RUNTIME / "source-checkout").read_text().strip())
            commit = revision(source, "refs/heads/main")
            changed = commit != (RUNTIME / "installed-commit").read_text().strip()
            if changed:
                print(f"Building main {commit} while the installed version keeps running.", flush=True)
                build(source, commit, stage)
        except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
            changed = False
            print(f"Application build failed: {error}. Keeping the installed version; retry next night.", flush=True)
        if changed:
            with lock("update.lock"), lock("activation.lock"):
                was_active = active()
                if was_active:
                    run("systemctl", "--user", "stop", SITE)
                publish(source, commit, stage)
                run(RUNTIME / "bin/bt", "data", "prepare")
                if was_active:
                    run("systemctl", "--user", "start", SITE)
    run(RUNTIME / "bin/bt", "data", "update")


def start():
    """Keep the terminal contract: Ctrl+C/exit stops the service even during an upgrade."""
    def interrupted(signum, frame):
        raise KeyboardInterrupt

    for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
        signal.signal(sig, interrupted)
    started = False
    journal = None
    try:
        with lock("activation.lock"):
            if active():
                raise RuntimeError("The website is already running. Use its existing terminal.")
            started = True
            run("systemctl", "--user", "start", SITE)
        print("Website: http://127.0.0.1:3000/ — Ctrl+C stops it. Daily updates are shown in logs/update.log.", flush=True)
        journal = subprocess.Popen(["journalctl", "--user", "--unit", SITE,
                                    "--follow", "--output=cat", "--lines=10"], start_new_session=True)
        journal.wait()
    finally:
        # A second Ctrl+C must not interrupt the stop that is waiting for an
        # activation to finish. No PID files and no unrelated process signals.
        for sig in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(sig, signal.SIG_IGN)
        if journal is not None:
            journal.terminate()
            journal.wait()
        if started:
            with lock("activation.lock"):
                run("systemctl", "--user", "stop", SITE)


if __name__ == "__main__":
    try:
        arguments = sys.argv[1:]
        if not arguments:
            start()
        elif arguments == ["nightly"]:
            nightly()
        elif len(arguments) == 2 and arguments[0] == "install":
            install(Path(arguments[1]))
        else:
            raise RuntimeError("Usage: backtest-web [nightly], or install.sh from a clean checkout.")
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, RuntimeError, subprocess.CalledProcessError) as error:
        print(f"Stock Backtest: {error}", file=sys.stderr)
        sys.exit(1)
