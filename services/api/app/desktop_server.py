import os
import sys
from threading import Thread

import uvicorn


def serve(port: int) -> None:
    server = uvicorn.Server(uvicorn.Config(
        "app.main:app", host="127.0.0.1", port=port, timeout_graceful_shutdown=3
    ))

    def stop_when_desktop_closes() -> None:
        os.read(sys.stdin.fileno(), 1)
        server.should_exit = True

    Thread(target=stop_when_desktop_closes, daemon=True).start()
    server.run()


if __name__ == "__main__":
    serve(int(sys.argv[1]))
