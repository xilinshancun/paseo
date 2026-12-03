"""Checks for the archived 0.15.1 bridge. The fixture contains invented metadata."""

import os
import select
import shlex
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path

import linux_host
import mac_launcher


def wait_for_file(path):
    end = time.monotonic() + 8
    while time.monotonic() < end:
        if path.exists():
            return
        time.sleep(0.05)
    raise RuntimeError("Timed out waiting for the fixture")


def inside_fixture(project):
    head = project / ".git/HEAD"
    assert head.read_text() == "first"
    (project / "started").touch()
    wait_for_file(project / "release")
    assert head.read_text() == "first"
    print("ready", flush=True)
    assert sys.stdin.readline().strip() == "continue"
    assert head.read_text() == "changed on the host"
    head.write_text("changed in the session")
    return 0


def start_fixture(project):
    script = str(Path(__file__).resolve())
    cmd = [
        linux_host.binary("bwrap"),
        "--die-with-parent",
        "--unshare-pid",
        "--ro-bind",
        "/",
        "/",
        "--proc",
        "/proc",
        "--dev",
        "/dev",
        "--bind",
        str(project),
        str(project),
        "--chdir",
        str(project),
        "--",
        sys.executable,
        script,
        "inside",
        str(project),
    ]
    return linux_host.start_with_metadata(cmd, project, str(project))


class WorkspaceArchiveTest(unittest.TestCase):
    def test_ssh_arguments(self):
        cmd = mac_launcher.remote(
            {"ssh_host": "devbox"}, "bridge/helper", "mount", "space in path"
        )
        self.assertIn("StrictHostKeyChecking=yes", cmd)
        self.assertIn("ControlMaster=auto", cmd)
        self.assertEqual(cmd[-2], "devbox")
        self.assertEqual(
            shlex.split(cmd[-1]), ["exec", "bridge/helper", "mount", "space in path"]
        )

    def test_matching_shared_metadata(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            skills = root / ".agents/skills"
            for i in range(30):
                (skills / str(i)).mkdir(parents=True)
            paths = linux_host.startup_paths(root)
            self.assertEqual(
                paths[:3],
                [Path(".git/config"), Path(".git/HEAD"), Path(".git/packed-refs")],
            )
            self.assertEqual(len(paths[3:]), 24)
            self.assertTrue(all(p.name == "SKILL.md" for p in paths[3:]))

    @unittest.skipUnless(
        sys.platform.startswith("linux"), "Linux anonymous memory files"
    )
    def test_snapshot_only_regular_files(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            real = root / "fixture"
            real.write_text("old")
            _, fd = linux_host.snapshot(root, Path("fixture"))
            try:
                real.write_text("new")
                self.assertEqual(os.read(fd, 3), b"old")
            finally:
                os.close(fd)
            (root / "empty").touch()
            self.assertIsNone(linux_host.snapshot(root, Path("empty")))
            (root / "link").symlink_to(real)
            self.assertIsNone(linux_host.snapshot(root, Path("link")))

    @unittest.skipUnless(
        sys.platform.startswith("linux")
        and hasattr(os, "setns")
        and shutil.which("bwrap"),
        "Linux, Python 3.12+, and bubblewrap required",
    )
    def test_live_metadata_after_readiness(self):
        with tempfile.TemporaryDirectory() as tmp:
            project = Path(tmp)
            (project / ".git").mkdir()
            head = project / ".git/HEAD"
            head.write_text("first")
            with subprocess.Popen(
                [sys.executable, __file__, "start", str(project)],
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                text=True,
            ) as proc:
                try:
                    wait_for_file(project / "started")
                    head.write_text("changed on the host")
                    (project / "release").touch()
                    self.assertTrue(select.select([proc.stdout], [], [], 8)[0])
                    self.assertEqual(proc.stdout.readline().strip(), "ready")
                    proc.stdin.write("continue\n")
                    proc.stdin.flush()
                    self.assertEqual(proc.wait(timeout=8), 0)
                    self.assertEqual(head.read_text(), "changed in the session")
                finally:
                    if proc.poll() is None:
                        proc.kill()


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] in ("inside", "start"):
        run = inside_fixture if sys.argv[1] == "inside" else start_fixture
        sys.exit(run(Path(sys.argv[2])))
    unittest.main()
