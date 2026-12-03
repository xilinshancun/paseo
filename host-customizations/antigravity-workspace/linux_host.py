#!/usr/bin/env python3
"""Linux side of the session-scoped Mac workspace mount. Run over SSH stdio."""

import os
import re
import shutil
import stat
import subprocess
import sys
import time
from pathlib import Path

RUNTIME = Path.home() / ".cache/paseo-agy-metadata-workspace"
IMAGE_FOLDER = re.compile(r"paseo-antigravity-images-[A-Za-z0-9]+")
IMAGE_FILE = re.compile(r"[0-9a-f-]{36}\.[A-Za-z0-9.+-]+")


def binary(name):
    path = shutil.which(os.path.expanduser(name))
    if not path:
        raise ValueError("program unavailable: " + name)
    return os.path.abspath(path)


def sshfs_stdio_mode(sshfs):
    help_text = subprocess.run(
        [sshfs, "-h"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, check=False
    ).stdout
    for option in ("passive", "slave"):
        if re.search(rb"\b" + option.encode() + rb"\b", help_text):
            return option
    raise RuntimeError("sshfs needs stdio support (-o passive or -o slave)")


def check(agy, sshfs):
    if not sys.platform.startswith("linux") or sys.version_info < (3, 12):
        raise RuntimeError("Linux with Python 3.12+ is required")
    if not os.access("/dev/fuse", os.R_OK | os.W_OK):
        raise RuntimeError("the SSH user needs access to /dev/fuse")
    binary(agy)
    binary("fusermount3")
    sshfs_stdio_mode(binary(sshfs))
    subprocess.run(
        [
            binary("bwrap"),
            "--die-with-parent",
            "--unshare-user",
            "--unshare-pid",
            "--ro-bind",
            "/",
            "/",
            "--proc",
            "/proc",
            "--",
            "/bin/true",
        ],
        check=True,
    )
    help_text = subprocess.check_output([binary("bwrap"), "--help"], text=True)
    if not all(option in help_text for option in ("--ro-bind-data", "--info-fd")):
        raise RuntimeError("bwrap must support --ro-bind-data and --info-fd")
    print("Linux workspace dependencies ready")


def mount_workspace(session, project, sshfs):
    session.mkdir(mode=0o700)
    mountpoint = session / "project"
    images = session / "images"
    try:
        mountpoint.mkdir(mode=0o700)
        images.mkdir(mode=0o700)
        sshfs = binary(sshfs)
        mode = sshfs_stdio_mode(sshfs)
        return subprocess.call(
            [
                sshfs,
                ":" + project,
                str(mountpoint),
                "-f",
                "-o",
                mode + ",auto_unmount,auto_cache,dir_cache=yes,dcache_timeout=20,"
                "attr_timeout=3,entry_timeout=8,negative_timeout=1,ac_attr_timeout=1,idmap=user",
            ]
        )
    finally:
        if os.path.ismount(mountpoint):
            subprocess.run(["fusermount3", "-uz", str(mountpoint)], check=False)
        if not os.path.ismount(mountpoint):
            # Never descend into the mountpoint, including on an unmount failure.
            if mountpoint.exists():
                mountpoint.rmdir()
            if images.exists():
                shutil.rmtree(images)
            session.rmdir()


def wait_until(ready, description):
    deadline = time.monotonic() + 20
    while not ready():
        if time.monotonic() >= deadline:
            raise RuntimeError("timed out waiting for " + description)
        time.sleep(0.1)


def startup_paths(mount):
    paths = [Path(".git") / name for name in ("config", "HEAD", "packed-refs")]
    skills = mount / ".agents/skills"
    if (
        not (mount / ".agents").is_symlink()
        and not skills.is_symlink()
        and skills.is_dir()
    ):
        # Bound discovery even when an imported repository contains a large skill catalog.
        import itertools

        paths.extend(
            Path(".agents/skills") / p.name / "SKILL.md"
            for p in itertools.islice(skills.iterdir(), 24)
        )
    return paths


def snapshot(mount, relative):
    if relative.is_absolute() or ".." in relative.parts:
        raise ValueError("Expected a project-relative metadata file")
    directory = os.open(mount, os.O_DIRECTORY | os.O_RDONLY | os.O_NOFOLLOW)
    try:
        for part in relative.parts[:-1]:
            child = os.open(
                part, os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY, dir_fd=directory
            )
            os.close(directory)
            directory = child
        flags = os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK
        with os.fdopen(os.open(relative.name, flags, dir_fd=directory), "rb") as src:
            st = os.fstat(src.fileno())
            if not stat.S_ISREG(st.st_mode) or not 0 < st.st_size <= 2 * 1024 * 1024:
                return None
            contents = src.read(st.st_size + 1)
            if len(contents) != st.st_size:
                return None
    except OSError:
        return None
    finally:
        os.close(directory)
    fd = os.memfd_create("paseo-startup-metadata")
    with os.fdopen(os.dup(fd), "wb") as out:
        out.write(contents)
    os.lseek(fd, 0, 0)
    return relative, fd


def restore_live_files(pid, paths):
    # Only this short-lived helper enters the private mount namespace. agy has no capabilities.
    child = os.fork()
    if child == 0:
        try:
            import ctypes

            libc = ctypes.CDLL(None, use_errno=True)
            ns = Path("/proc") / str(pid)
            import fcntl

            mount_ns = os.open(ns / "ns/mnt", os.O_RDONLY)
            user = fcntl.ioctl(
                mount_ns, 0xB701
            )  # NS_GET_USERNS: owner of the private mount namespace
            stage = "enter user namespace"
            os.setns(user)
            stage = "enter mount namespace"
            os.setns(mount_ns)
            stage = "release temporary file mounts"
            for path in paths:
                if libc.umount2(os.fsencode(path), 2):
                    raise OSError(
                        ctypes.get_errno(), "could not restore live project metadata"
                    )
            os._exit(0)
        except (OSError, RuntimeError, ValueError, TypeError, AttributeError) as error:
            os.write(
                2,
                f"Antigravity workspace: {locals().get('stage', 'open namespaces')}: {error}\n".encode(),
            )
        finally:
            # A forked helper must never unwind into the parent session lifecycle.
            os._exit(1)
    if os.waitpid(child, 0)[1] != 0:
        raise RuntimeError("Could not restore Mac metadata before starting the session")


def start_with_metadata(cmd, mount, project):
    import concurrent.futures
    import json

    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        files = [
            item
            for item in pool.map(
                lambda path: snapshot(mount, path), startup_paths(mount)
            )
            if item
        ]
    if not files:
        os.execv(cmd[0], cmd)
    idx = cmd.index("--chdir")
    read_info, write_info = os.pipe()
    extra = ["--unshare-user", "--info-fd", str(write_info)]
    targets = []
    for relative, fd in files:
        path = str(Path(project) / relative)
        targets.append(path)
        extra.extend(["--ro-bind-data", str(fd), path])
    cmd[idx:idx] = extra
    try:
        proc = subprocess.Popen(
            cmd, pass_fds=(write_info, *(fd for _, fd in files)), stdout=subprocess.PIPE
        )
    finally:
        os.close(write_info)
        for _, fd in files:
            os.close(fd)
    try:
        with os.fdopen(read_info) as info:
            pid = json.load(info)["child-pid"]
        # Release the genuine init only after all reads, writes, and Git operations will use the Mac.
        first = proc.stdout.readline()
        if first:
            restore_live_files(pid, targets)
            sys.stdout.buffer.write(first)
            sys.stdout.buffer.flush()
            for line in proc.stdout:
                sys.stdout.buffer.write(line)
                sys.stdout.buffer.flush()
        return proc.wait()
    finally:
        if proc.poll() is None:
            proc.terminate()
            proc.wait()


def run_session(session, project, mac_temp, agy, args):
    mountpoint = session / "project"
    wait_until(lambda: os.path.ismount(mountpoint), "Mac project mount")
    cmd = [binary("bwrap"), "--die-with-parent", "--unshare-pid"]
    for name in ("usr", "etc", "bin", "sbin", "lib", "lib64", "sys", "opt"):
        path = "/" + name
        if os.path.islink(path):
            cmd.extend(["--symlink", os.readlink(path), path])
        elif os.path.isdir(path):
            cmd.extend(["--ro-bind", path, path])
    home = str(Path.home())
    cmd.extend(
        [
            "--dev",
            "/dev",
            "--proc",
            "/proc",
            "--bind",
            "/run",
            "/run",
            "--bind",
            "/tmp",
            "/tmp",
            "--bind",
            home,
            home,
            "--bind",
            str(session / "images"),
            mac_temp,
            "--bind",
            str(mountpoint),
            project,
            "--tmpfs",
            str(RUNTIME),
            "--chdir",
            project,
            "--",
            binary(agy),
            *args,
        ]
    )
    return start_with_metadata(cmd, mountpoint, project)


def receive_image(session, folder, filename):
    if not IMAGE_FOLDER.fullmatch(folder) or not IMAGE_FILE.fullmatch(filename):
        raise ValueError("invalid Paseo attachment name")
    images = session / "images"
    wait_until(images.is_dir, "session attachment directory")
    destination = images / folder
    destination.mkdir(mode=0o700, exist_ok=True)
    # The agent can write to its attachment directory. Open it without following links.
    directory = os.open(destination, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    name = ".upload-" + os.urandom(16).hex()
    try:
        fd = os.open(
            name, os.O_WRONLY | os.O_EXCL | os.O_CREAT, 0o600, dir_fd=directory
        )
        with os.fdopen(fd, "wb") as output:
            shutil.copyfileobj(sys.stdin.buffer, output)
        os.replace(name, filename, src_dir_fd=directory, dst_dir_fd=directory)
    finally:
        try:
            os.unlink(name, dir_fd=directory)
        except FileNotFoundError:
            pass
        os.close(directory)


def main(args):
    action, *params = args
    if action == "check":
        return check(*params)
    if action == "probe":
        agy, *options = params
        os.execv(binary(agy), [agy, *options])
    ident, *params = params
    if not re.fullmatch("[a-f0-9]{32}", ident):
        raise ValueError("invalid workspace session id")
    RUNTIME.mkdir(parents=True, exist_ok=True, mode=0o700)
    entry = RUNTIME.lstat()
    if (
        not stat.S_ISDIR(entry.st_mode)
        or entry.st_uid != os.getuid()
        or entry.st_mode & 0o077
    ):
        raise ValueError(
            "workspace cache must be a private directory owned by the SSH user"
        )
    session = RUNTIME / ident
    if action == "mount":
        return mount_workspace(session, *params)
    if action == "image":
        return receive_image(session, *params)
    if action == "run":
        project, mac_temp, agy, *options = params
        return run_session(session, project, mac_temp, agy, options)
    raise ValueError("unknown workspace operation")


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except (
        OSError,
        TypeError,
        ValueError,
        RuntimeError,
        subprocess.SubprocessError,
    ) as error:
        print("Antigravity workspace:", error, file=sys.stderr)
        sys.exit(1)
