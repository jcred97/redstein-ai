import os
import sys
from contextlib import suppress
from pathlib import Path

import psutil


API_DIR = Path(__file__).resolve().parents[1]


def serves_this_project(process: psutil.Process) -> bool:
    args = process.cmdline()
    if process.username() != psutil.Process().username() or not args:
        return False
    executable = Path(process.exe()).stem.lower()
    if not executable.startswith("python") and executable != "uvicorn":
        return False
    if args[1:3] == ["-B", "-m"]:
        command = args[3:]
    elif args[1:2] == ["-m"]:
        command = args[2:]
    elif Path(args[0]).stem.lower() == "uvicorn":
        command = ["uvicorn", *args[1:]]
    elif len(args) > 1 and Path(args[1]).stem.lower() == "uvicorn":
        command = ["uvicorn", *args[2:]]
    else:
        return False
    cwd = Path(process.cwd())
    if command[:1] == ["app.desktop_server"]:
        return cwd.resolve() == API_DIR
    if command[:1] != ["uvicorn"] or "app.main:app" not in command:
        return False
    app_dir = "."
    for index, arg in enumerate(command):
        if arg == "--app-dir" and index + 1 < len(command):
            app_dir = command[index + 1]
        elif arg.startswith("--app-dir="):
            app_dir = arg.split("=", 1)[1]
    return (cwd / app_dir).resolve() == API_DIR


def find_server(port: int) -> psutil.Process | None:
    for socket in psutil.net_connections(kind="tcp4"):
        if socket.status != psutil.CONN_LISTEN or socket.laddr != ("127.0.0.1", port) or not socket.pid:
            continue
        try:
            listener = psutil.Process(socket.pid)
            if serves_this_project(listener):
                return listener
            parent = listener.parent()
            if parent and "--multiprocessing-fork" in listener.cmdline() and serves_this_project(parent):
                return parent
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            continue
    return None


def watch(port: int) -> None:
    server = find_server(port)
    if server is None:
        sys.exit("Could not verify that the API listener belongs to this Redstein project.")
    print("ready", flush=True)
    sys.stdin.buffer.read(1)
    if not server.is_running() or find_server(port) != server:
        return
    workers = []
    if os.name == "nt":
        server.suspend()
    try:
        for child in server.children():
            with suppress(psutil.NoSuchProcess):
                if "--multiprocessing-fork" in child.cmdline():
                    workers.append(child)
        server.terminate()
    finally:
        if os.name == "nt" and server.is_running():
            with suppress(psutil.NoSuchProcess):
                server.resume()
    for worker in workers:
        with suppress(psutil.NoSuchProcess):
            worker.terminate()
    _, remaining = psutil.wait_procs([server, *workers], timeout=3)
    for process in remaining:
        with suppress(psutil.NoSuchProcess):
            process.kill()


if __name__ == "__main__":
    try:
        watch(int(sys.argv[1]))
    except psutil.NoSuchProcess:
        pass
