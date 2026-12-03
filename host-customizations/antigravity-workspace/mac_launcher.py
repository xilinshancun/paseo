#!/usr/bin/env python3
"""Mac launcher for the 0.15.1 deployment, with a per-session project mount."""

import json
import os
import re
import shlex
import shutil
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import threading
import uuid
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read_config():
    config = json.loads((HERE / "bridge.json").read_text(encoding="utf-8"))
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*", config["ssh_host"]):
        raise ValueError("Expected a host alias configured in SSH")
    for key in ("remote_agy", "remote_helper"):
        value = config[key]
        if (
            not value
            or Path(value).is_absolute()
            or ".." in Path(value).parts
            or value.startswith("-")
        ):
            raise ValueError(key + " must be relative to the remote login directory")
    return config


def remote(config, *args):
    # The host's SSH configuration selects its own ControlPath for multiplexing.
    return [
        "/usr/bin/ssh",
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=7",
        "-o",
        "ServerAliveInterval=15",
        "-o",
        "ServerAliveCountMax=2",
        "-o",
        "ControlMaster=auto",
        "-o",
        "ControlPersist=60",
        config["ssh_host"],
        "exec " + shlex.join(args),
    ]


def transfer_images(text, session, temp, config):
    if not isinstance(text, str):
        return
    for line in text.splitlines():
        prefix = "Attached image: "
        if not line.startswith(prefix):
            continue
        image = Path(line[len(prefix) :])
        folder = image.parent
        if folder.parent != temp or not re.fullmatch(
            r"paseo-antigravity-images-[A-Za-z0-9]+", folder.name
        ):
            continue
        if not re.fullmatch(r"[0-9a-f-]{36}\.[A-Za-z0-9.+-]+", image.name):
            continue
        directory = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
        try:
            st = os.fstat(directory)
            if st.st_uid != os.getuid() or st.st_mode & 0o077:
                raise ValueError("Unexpected attachment directory permissions")
            with os.fdopen(
                os.open(
                    image.name,
                    os.O_RDONLY | os.O_NONBLOCK | os.O_NOFOLLOW,
                    dir_fd=directory,
                ),
                "rb",
            ) as src:
                st = os.fstat(src.fileno())
                if (
                    not stat.S_ISREG(st.st_mode)
                    or st.st_uid != os.getuid()
                    or st.st_mode & 0o077
                ):
                    raise ValueError("Unexpected attachment permissions")
                subprocess.run(
                    remote(
                        config,
                        config["remote_helper"],
                        "image",
                        session,
                        folder.name,
                        image.name,
                    ),
                    stdin=src,
                    check=True,
                )
        finally:
            os.close(directory)


def stop(proc):
    if proc.poll() is None:
        proc.terminate()
        try:
            proc.wait(timeout=2)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()


def main(args):
    config = read_config()
    if "--input-format" not in args:
        command = remote(config, config["remote_agy"], *args)
        os.execv(command[0], command)
    if "--conversation" in args:
        cid = args[args.index("--conversation") + 1]
        if re.fullmatch(r"[a-fA-F0-9-]{36}", cid):
            old = Path.home() / ".gemini/antigravity-cli/conversations"
            if any((old / (cid + ext)).is_file() for ext in (".db", ".pb")):
                binary = shutil.which(config.get("local_agy", "agy"))
                if not binary or Path(binary).resolve() == Path(__file__).resolve():
                    raise ValueError(
                        "local agy is unavailable for this Mac conversation"
                    )
                os.execv(binary, [binary, *args])
    cwd = Path.cwd().resolve()
    if (
        "--add-dir" not in args
        or Path(args[args.index("--add-dir") + 1]).resolve() != cwd
        or cwd == Path.home()
        or cwd in Path.home().parents
    ):
        raise ValueError("Select a Mac project directory to start Antigravity")
    args = list(args)
    args[args.index("--add-dir") + 1] = str(cwd)
    session = uuid.uuid4().hex
    temp = Path(tempfile.gettempdir())
    left, right = socket.socketpair()
    procs = []

    def forward(child):
        try:
            with os.fdopen(os.dup(0), "rb") as incoming:
                for line in incoming:
                    payload = json.loads(line)
                    message = (
                        payload.get("message") if isinstance(payload, dict) else None
                    )
                    if isinstance(message, dict):
                        transfer_images(message.get("content"), session, temp, config)
                    child.stdin.write(line)
                    child.stdin.flush()
        except (BrokenPipeError, ValueError, OSError, subprocess.SubprocessError) as e:
            print("Antigravity input:", e, file=sys.stderr, flush=True)
        finally:
            try:
                child.stdin.close()
            except BrokenPipeError:
                pass

    try:
        procs.append(
            subprocess.Popen(
                [
                    "/usr/bin/sandbox-exec",
                    "-D",
                    "PROJECT=" + str(cwd),
                    "-f",
                    str(HERE / "workspace.sb"),
                    "/usr/libexec/sftp-server",
                    "-d",
                    str(cwd),
                    "-P",
                    "hardlink,home-directory,expand-path,users-groups-by-id",
                ],
                stdin=left,
                stdout=left,
            )
        )
        procs.append(
            subprocess.Popen(
                remote(
                    config,
                    config["remote_helper"],
                    "mount",
                    session,
                    str(cwd),
                    config["remote_sshfs"],
                ),
                stdin=right,
                stdout=right,
            )
        )
        left.close()
        right.close()
        child = subprocess.Popen(
            remote(
                config,
                config["remote_helper"],
                "run",
                session,
                str(cwd),
                str(temp),
                config["remote_agy"],
                *args,
            ),
            stdin=subprocess.PIPE,
        )
        procs.append(child)
        threading.Thread(target=forward, args=(child,), daemon=True).start()
        return child.wait()
    finally:
        left.close()
        right.close()
        for proc in reversed(procs):
            stop(proc)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(143))
    try:
        sys.exit(main(sys.argv[1:]))
    except KeyboardInterrupt:
        sys.exit(130)
    except (OSError, ValueError, KeyError, subprocess.SubprocessError) as error:
        print("Antigravity workspace:", error, file=sys.stderr)
        sys.exit(1)
