import json
import os
import socket
import subprocess
import sys
import urllib.request
from pathlib import Path
from dotenv import load_dotenv

HOST = "127.0.0.1"
MIN_PORT = 1
MAX_PORT = 65535
DEFAULT_PORT = 8000


class BackendAlreadyRunning(RuntimeError):
    """An Orbit backend already owns the port and the graph database."""

    def __init__(self, port: int):
        self.port = port
        super().__init__(
            f"An Orbit backend is already running on http://{HOST}:{port}."
        )


def find_free_port(start=8000, max_tries=100):
    for port in range(start, start + max_tries):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            try:
                s.bind((HOST, port))
                return port
            except OSError:
                continue
    raise RuntimeError(f"Could not find a free port after {max_tries} attempts")


def port_is_available(port: int) -> bool:
    if not MIN_PORT <= int(port) <= MAX_PORT:
        return False
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((HOST, int(port)))
            return True
        except OSError:
            return False


def backend_is_running(port: int, timeout: float = 1.0) -> bool:
    """Return True when an Orbit backend answers /health on this port.

    Two backends cannot share the Kuzu graph directory: the second one fails
    with "Could not set lock on file ... cognee_graph_kuzu". So a listening
    port is only safe to reuse when it is some unrelated application.
    """
    url = f"http://{HOST}:{int(port)}/health"
    try:
        with urllib.request.urlopen(url, timeout=timeout) as response:
            payload = json.loads(response.read().decode("utf-8"))
    except (OSError, ValueError):
        return False
    return (
        isinstance(payload, dict)
        and payload.get("status") == "ok"
        and "graph_provider" in payload
    )


def resolve_port(environment=None, probe=None) -> int:
    """Resolve the backend port, ignoring values the OS would reject.

    An inherited PORT=0 makes uvicorn bind a random ephemeral port while the
    .port file still says 0, so the frontend can never find the backend.

    Raises BackendAlreadyRunning when the chosen port belongs to a live Orbit
    backend, because starting a second one would break ingestion with a Kuzu
    lock error instead of working.
    """
    probe = backend_is_running if probe is None else probe
    environment = os.environ if environment is None else environment
    raw_port = str(environment.get("PORT", "") or "").strip()
    requested = None
    if raw_port:
        try:
            requested = int(raw_port)
        except ValueError:
            print(f"Warning: ignoring invalid PORT={raw_port!r}; choosing a free port.")
        else:
            if not MIN_PORT <= requested <= MAX_PORT:
                print(
                    f"Warning: ignoring out-of-range PORT={requested}; "
                    "choosing a free port."
                )
                requested = None

    candidate = DEFAULT_PORT if requested is None else requested
    if port_is_available(candidate):
        return candidate
    if probe(candidate):
        raise BackendAlreadyRunning(candidate)
    if requested is not None:
        print(
            f"Warning: PORT {requested} is already in use; "
            "choosing a free port."
        )
    return find_free_port()


def kill_process_on_port(port):
    try:
        output = subprocess.check_output(
            f"netstat -ano | findstr :{port}", shell=True, text=True
        )
        lines = output.strip().split("\n")
        for line in lines:
            if f":{port}" in line and "LISTENING" in line:
                parts = line.split()
                pid = parts[-1]
                subprocess.run(f"taskkill /PID {pid} /F", shell=True, check=False)
                break
    except subprocess.CalledProcessError:
        pass

def write_port_file(port):
    project_root = Path(__file__).resolve().parent
    port_file = project_root / ".port"
    try:
        port_file.write_text(str(port))
        print(f"Port {port} written to {port_file}")
    except Exception as e:
        print(f"Warning: Could not write port file: {e}")

def main():
    project_root = Path(__file__).resolve().parent
    os.chdir(str(project_root))
    load_dotenv(project_root / ".env")

    if os.getenv("KILL_EXISTING_PORT", "false").lower() == "true":
        requested = os.getenv("PORT", "").strip()
        if requested.isdigit() and MIN_PORT <= int(requested) <= MAX_PORT:
            kill_port = int(requested)
        else:
            kill_port = DEFAULT_PORT
        kill_process_on_port(kill_port)

    try:
        port = resolve_port()
    except BackendAlreadyRunning as exc:
        print(exc)
        print(
            "Stop that instance first (Ctrl+C in its terminal), or set "
            "KILL_EXISTING_PORT=true to replace it.\n"
            "Two backends cannot share data/cognee: the second one fails with "
            "\"Could not set lock on file ... cognee_graph_kuzu\"."
        )
        return 1

    write_port_file(port)

    print(f"Starting server on port {port}...")
    subprocess.run([
        sys.executable, "-m", "uvicorn",
        "api:app",
        "--host", HOST,
        "--port", str(port)
    ], check=True)
    return 0

if __name__ == "__main__":
    sys.exit(main())
