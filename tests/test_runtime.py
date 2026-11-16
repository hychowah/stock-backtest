"""Operations through commands: private homes, local Git, fake builds and services."""
import fcntl
import json
import os
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import time
import unittest

ROOT = Path(__file__).resolve().parents[1]

FAKE_COMMAND = r'''#!/usr/bin/env python3
import json, os, shutil, signal, sys
from pathlib import Path
name = Path(sys.argv[0]).name
home = Path.home()
with (home / "events").open("a") as log:
    log.write(json.dumps([name, *sys.argv[1:]]) + "\n")
if name == "cargo":
    if os.environ.get("FAIL_BUILD"): sys.exit(1)
    target = Path(os.environ["CARGO_TARGET_DIR"]) / "release/bt"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2("fixture-bt", target)
elif name == "npm" and sys.argv[1] == "run":
    Path("dist").mkdir()
    Path("dist/index.html").write_text(Path("../version").read_text())
elif name == "systemctl":
    state = home / "site-state"
    if "show" in sys.argv: print(state.read_text().strip())
    elif "start" in sys.argv: state.write_text("active")
    elif "stop" in sys.argv: state.write_text("inactive")
elif name == "journalctl":
    while True: signal.pause()
'''

FAKE_BT = r'''#!/usr/bin/env python3
import fcntl, json, os, sys
from pathlib import Path
home = Path.home()
with (home / "events").open("a") as log:
    log.write(json.dumps(["bt", *sys.argv[1:]]) + "\n")
with (home / "runtime/stock-backtest/data/update.lock").open("a") as lock:
    try:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        locked = False
    except BlockingIOError:
        locked = True
    assert locked == (sys.argv[2] == "prepare"), "wrong update-lock ownership"
if sys.argv[2] == "prepare" and os.environ.get("FAIL_PREPARE"): sys.exit(1)
'''


class RuntimeTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.home = self.root / "home"
        self.home.mkdir()
        self.runtime = self.home / "runtime/stock-backtest"
        self.source = self.root / "source"
        self.bin = self.root / "commands"
        self.bin.mkdir()
        script = self.bin / "fake-command"
        script.write_text(FAKE_COMMAND)
        script.chmod(0o755)
        for name in ("cargo", "npm", "systemctl", "journalctl"):
            (self.bin / name).symlink_to(script)
        (self.home / "site-state").write_text("inactive")
        self.env = dict(os.environ, HOME=str(self.home), BT_PROVIDER="http://127.0.0.1:9",
                        PATH=str(self.bin) + ":" + os.environ["PATH"], TMPDIR=str(self.root))
        # A local clone gives archive/revision selection real Git semantics without
        # touching the developer's branch, index or uncommitted work.
        self.command("git", "clone", "--quiet", "--shared", "--no-checkout", ROOT, self.source)
        self.command("git", "-C", self.source, "symbolic-ref", "HEAD", "refs/heads/main")
        self.command("git", "-C", self.source, "read-tree", "--empty")
        (self.source / "ops").mkdir()
        shutil.copy2(ROOT / "ops/runtime.py", self.source / "ops/runtime.py")
        shutil.copy2(ROOT / "install.sh", self.source / "install.sh")
        (self.source / "web").mkdir()
        (self.source / "web/package.json").write_text("{}")
        (self.source / ".gitignore").write_text("tmp/\n")
        (self.source / "version").write_text("old")
        (self.source / "fixture-bt").write_text(FAKE_BT)
        (self.source / "fixture-bt").chmod(0o755)
        self.commit()
        self.command("bash", self.source / "install.sh")
        self.installed = (self.runtime / "installed-commit").read_text()
        (self.home / "events").write_text("")

    def spawn(self, *args, extra=None):
        child = subprocess.Popen(args, env=self.env | (extra or {}), stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, start_new_session=True)
        def cleanup():
            if child.poll() is None:
                child.terminate()
                child.wait()
        self.addCleanup(cleanup)
        return child

    def finish(self, child, expected=0):
        try:
            output, _ = child.communicate(timeout=15)
        except subprocess.TimeoutExpired:
            child.terminate()
            output, _ = child.communicate()
            self.fail("command did not finish: " + output)
        self.assertEqual(child.returncode, expected, output)
        return output

    def command(self, *args, extra=None, expected=0):
        return self.finish(self.spawn(*args, extra=extra), expected)

    def commit(self):
        self.command("git", "-C", self.source, "add", "-A")
        self.command("git", "-C", self.source, "-c", "user.name=Fixture", "-c",
                     "user.email=fixture@example.invalid", "commit", "--quiet", "-m", "fixture")

    def change_main(self):
        (self.source / "version").write_text("new main")
        self.commit()

    def events(self):
        return [json.loads(line) for line in (self.home / "events").read_text().splitlines()]

    def wait_event(self, predicate):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if any(predicate(event) for event in self.events()): return
            time.sleep(.02)
        self.fail("event not seen: " + repr(self.events()))

    def nightly(self, **kwargs):
        return self.command(self.runtime / "bin/backtest-web", "nightly", **kwargs)

    def test_install_is_manual_and_requires_committed_bytes(self):
        units = self.home / ".config/systemd/user"
        service = (units / "bt-web.service").read_text()
        self.assertIn("KillMode=process\nSendSIGKILL=no\nTimeoutStopSec=infinity", service)
        self.assertNotIn("[Install]", service)
        self.assertIn("backtest-web nightly", (units / "bt-update.service").read_text())
        self.assertIn("23:00:00 UTC", (units / "bt-update.timer").read_text())
        self.assertEqual((self.home / "site-state").read_text(), "inactive")
        (self.source / "version").write_text("uncommitted")
        output = self.command("bash", self.source / "install.sh", expected=1)
        self.assertIn("Commit the checkout", output)
        self.assertEqual((self.runtime / "web/index.html").read_text(), "old")
        self.assertEqual(self.events(), [])

    def test_changed_main_ignores_feature_branch_and_dirty_bytes(self):
        self.change_main()
        self.command("git", "-C", self.source, "checkout", "-q", "-b", "feature")
        (self.source / "version").write_text("feature")
        self.commit()
        (self.source / "version").write_text("dirty")
        (self.home / "site-state").write_text("active")
        self.nightly()
        self.assertEqual((self.runtime / "web/index.html").read_text(), "new main")
        self.assertEqual((self.source / "version").read_text(), "dirty")
        events = self.events()
        stop = events.index(["systemctl", "--user", "stop", "bt-web.service"])
        prepare = events.index(["bt", "data", "prepare"])
        start = events.index(["systemctl", "--user", "start", "bt-web.service"])
        self.assertLess(events.index(["npm", "run", "build"]), stop)
        self.assertLess(stop, prepare)
        self.assertLess(prepare, start)
        self.assertEqual(events[-1], ["bt", "data", "update"])

    def test_unchanged_does_no_build_or_restart_and_stopped_stays_stopped(self):
        self.nightly()
        self.assertEqual(self.events(), [["bt", "data", "update"]])
        (self.home / "events").write_text("")
        self.change_main()
        self.nightly()
        self.assertEqual((self.runtime / "web/index.html").read_text(), "new main")
        self.assertFalse(any(event[2:3] in (["start"], ["stop"]) for event in self.events() if event[0] == "systemctl"))
        self.assertEqual((self.home / "site-state").read_text(), "inactive")

    def test_build_failure_keeps_site_and_still_downloads(self):
        self.change_main()
        (self.home / "site-state").write_text("active")
        self.assertIn("Application build failed", self.nightly(extra={"FAIL_BUILD": "1"}))
        self.assertEqual((self.runtime / "installed-commit").read_text(), self.installed)
        self.assertEqual((self.runtime / "web/index.html").read_text(), "old")
        self.assertEqual((self.home / "site-state").read_text(), "active")
        self.assertEqual(self.events()[-1], ["bt", "data", "update"])
        self.assertFalse(any(event[0] == "systemctl" for event in self.events()))

    def test_data_lock_defers_activation_until_update_finishes(self):
        self.change_main()
        launcher = self.spawn(self.runtime / "bin/backtest-web")
        self.wait_event(lambda e: e[0] == "journalctl")
        with (self.runtime / "data/update.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            child = self.spawn(self.runtime / "bin/backtest-web", "nightly")
            self.wait_event(lambda e: e == ["npm", "run", "build"])
            self.assertIsNone(child.poll())
            self.assertEqual((self.runtime / "installed-commit").read_text(), self.installed)
            self.assertEqual((self.home / "site-state").read_text(), "active")
            launcher.send_signal(signal.SIGINT)
            self.finish(launcher, expected=130)
            self.assertEqual((self.home / "site-state").read_text(), "inactive")
        self.finish(child)
        self.assertEqual((self.home / "site-state").read_text(), "inactive")
        self.assertEqual(self.events()[-1], ["bt", "data", "update"])

    def test_prepare_failure_leaves_site_stopped_for_explicit_recovery(self):
        self.change_main()
        (self.home / "site-state").write_text("active")
        self.nightly(extra={"FAIL_PREPARE": "1"}, expected=1)
        self.assertEqual((self.home / "site-state").read_text(), "inactive")
        self.assertEqual(self.events()[-1], ["bt", "data", "prepare"])

    def test_terminal_stop_waits_for_activation_and_duplicate_cannot_stop_owner(self):
        launcher = self.spawn(self.runtime / "bin/backtest-web")
        self.wait_event(lambda e: e[0] == "journalctl")
        self.command(self.runtime / "bin/backtest-web", expected=1)
        self.assertEqual((self.home / "site-state").read_text(), "active")
        with (self.runtime / "data/activation.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            launcher.send_signal(signal.SIGINT)
            time.sleep(.1)
            self.assertIsNone(launcher.poll())
            self.assertEqual((self.home / "site-state").read_text(), "active")
        self.finish(launcher, expected=130)
        self.assertEqual((self.home / "site-state").read_text(), "inactive")


if __name__ == "__main__":
    unittest.main()
