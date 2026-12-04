import json
import socket
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import start_backend


def _bound_socket():
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.bind((start_backend.HOST, 0))
    sock.listen(1)
    return sock


class _HealthHandler(BaseHTTPRequestHandler):
    payload = {"status": "ok", "graph_provider": "kuzu"}

    def do_GET(self):  # noqa: N802 - http.server API
        body = json.dumps(self.payload).encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *args):
        pass


def _serve_health(payload):
    handler = type("Handler", (_HealthHandler,), {"payload": payload})
    server = HTTPServer((start_backend.HOST, 0), handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    return server, server.server_address[1]


def test_inherited_zero_port_is_replaced_with_a_real_port():
    port = start_backend.resolve_port({"PORT": "0"}, probe=lambda _port: False)

    assert start_backend.MIN_PORT <= port <= start_backend.MAX_PORT
    assert port != 0


def test_missing_port_uses_a_free_port():
    port = start_backend.resolve_port({}, probe=lambda _port: False)

    assert start_backend.MIN_PORT <= port <= start_backend.MAX_PORT


def test_invalid_text_port_is_ignored():
    port = start_backend.resolve_port({"PORT": "not-a-port"}, probe=lambda _port: False)

    assert start_backend.MIN_PORT <= port <= start_backend.MAX_PORT


def test_out_of_range_port_is_ignored():
    assert 1 <= start_backend.resolve_port({"PORT": "-5"}, probe=lambda _port: False) <= 65535
    assert 1 <= start_backend.resolve_port({"PORT": "99999"}, probe=lambda _port: False) <= 65535


def test_explicit_available_port_is_honoured():
    sock = _bound_socket()
    try:
        port = sock.getsockname()[1]
    finally:
        sock.close()

    assert start_backend.resolve_port({"PORT": str(port)}) == port


def test_port_already_in_use_falls_back_to_another_port():
    sock = _bound_socket()
    try:
        port = sock.getsockname()[1]

        assert start_backend.port_is_available(port) is False
        # Something that is not an Orbit backend must not block startup.
        assert start_backend.resolve_port({"PORT": str(port)}, probe=lambda _port: False) != port
    finally:
        sock.close()


def test_second_instance_refuses_to_start_when_orbit_backend_owns_port():
    sock = _bound_socket()
    try:
        port = sock.getsockname()[1]

        with pytest.raises(start_backend.BackendAlreadyRunning) as excinfo:
            start_backend.resolve_port({"PORT": str(port)}, probe=lambda _port: True)

        assert excinfo.value.port == port
    finally:
        sock.close()


def test_default_port_is_guarded_even_when_port_env_is_invalid():
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind((start_backend.HOST, start_backend.DEFAULT_PORT))
        sock.listen(1)
    except OSError:
        pytest.skip("default port is unavailable on this machine")

    try:
        with pytest.raises(start_backend.BackendAlreadyRunning):
            start_backend.resolve_port({"PORT": "0"}, probe=lambda _port: True)
    finally:
        sock.close()


def test_backend_is_running_recognises_orbit_health_payload():
    server, port = _serve_health({"status": "ok", "graph_provider": "kuzu"})
    try:
        assert start_backend.backend_is_running(port) is True
    finally:
        server.shutdown()
        server.server_close()


def test_backend_is_running_ignores_unrelated_service():
    server, port = _serve_health({"status": "ok"})
    try:
        assert start_backend.backend_is_running(port) is False
    finally:
        server.shutdown()
        server.server_close()


def test_backend_is_running_ignores_non_json_service():
    sock = _bound_socket()
    try:
        port = sock.getsockname()[1]
        assert start_backend.backend_is_running(port, timeout=0.5) is False
    finally:
        sock.close()


def test_resolved_port_is_writable_and_valid(tmp_path):
    port = start_backend.resolve_port({"PORT": "0"}, probe=lambda _port: False)
    port_file = tmp_path / ".port"
    port_file.write_text(str(port))

    assert port_file.read_text() == str(port)
    assert 1 <= int(port_file.read_text()) <= 65535
