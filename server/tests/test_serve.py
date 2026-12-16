import asyncio
import contextlib
import socket
import ssl
import threading
import time

import httpx
import pytest
import uvicorn
from fastapi import FastAPI, Request, WebSocket
from websockets.asyncio.client import connect

from roomencore.certificate import Tls
from roomencore.config import Settings
from roomencore.serve import DualServer
from tests.certs import make_cert


@pytest.fixture(scope="module")
def cert(tmp_path_factory):
    return make_cert(tmp_path_factory.mktemp("tls"))


def _client_tls() -> ssl.SSLContext:
    context = ssl.create_default_context()
    context.check_hostname = False
    context.verify_mode = ssl.CERT_NONE
    return context


def _free_port() -> int:
    with socket.create_server(("127.0.0.1", 0)) as s:
        return s.getsockname()[1]


def _server(cert, events: list, port: int, **kwargs) -> DualServer:
    @contextlib.asynccontextmanager
    async def lifespan(app):
        events.append("start")
        yield
        events.append("stop")

    app = FastAPI(lifespan=lifespan)

    @app.get("/who")
    def who(request: Request):
        return {"host": request.client.host, "scheme": request.url.scheme}

    @app.websocket("/ws")
    async def ws(websocket: WebSocket):
        await websocket.accept()
        await websocket.send_text(websocket.url.scheme)
        await websocket.close()

    return DualServer(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning",
                                     ssl_certfile=cert[0], ssl_keyfile=cert[1]), **kwargs)


@contextlib.asynccontextmanager
async def running(cert, **kwargs):
    events: list[str] = []
    port = _free_port()
    server = _server(cert, events, port, **kwargs)
    task = asyncio.create_task(server.serve())
    async with asyncio.timeout(5):
        while not server.started:
            assert not task.done(), task.result()
            await asyncio.sleep(0.01)
    try:
        yield port, server, task, events
    finally:
        server.should_exit = True
        await asyncio.wait_for(task, 5)


async def _get(port: int, scheme: str) -> dict:
    async with httpx.AsyncClient(verify=_client_tls(), trust_env=False, timeout=5) as client:
        return (await client.get(f"{scheme}://127.0.0.1:{port}/who")).json()


async def test_serves_http_https_ws_wss(cert):
    async with running(cert) as (port, *_):
        for scheme in ("http", "https"):
            assert await _get(port, scheme) == {"host": "127.0.0.1", "scheme": scheme}
        for scheme, tls in (("ws", None), ("wss", _client_tls())):
            async with connect(f"{scheme}://127.0.0.1:{port}/ws", ssl=tls, proxy=None) as ws:
                assert await ws.recv() == scheme


async def test_idle_and_closed_connections_do_not_block(cert):
    async with running(cert) as (port, *_):
        _, silent = await asyncio.open_connection("127.0.0.1", port)
        _, closed = await asyncio.open_connection("127.0.0.1", port)
        closed.close()
        assert (await _get(port, "http"))["scheme"] == "http"
        assert (await _get(port, "https"))["scheme"] == "https"
        silent.close()
    async with running(cert, first_byte_timeout_s=0.2) as (port, *_):
        reader, silent = await asyncio.open_connection("127.0.0.1", port)
        assert await asyncio.wait_for(reader.read(), 2) == b""
        silent.close()


async def test_failed_tls_handshake_closes_only_that_connection(cert):
    async with running(cert) as (port, *_):
        reader, writer = await asyncio.open_connection("127.0.0.1", port)
        writer.write(b"\x16 this is not a TLS handshake\r\n\r\n")
        with contextlib.suppress(ConnectionError):
            await asyncio.wait_for(reader.read(), 2)
        writer.close()
        assert (await _get(port, "https"))["scheme"] == "https"


async def test_shutdown_is_clean(cert):
    async with running(cert) as (port, server, task, events):
        _, silent = await asyncio.open_connection("127.0.0.1", port)
        await asyncio.sleep(0.05)  # let the server accept it
        server.should_exit = True
        await asyncio.wait_for(task, 5)
        assert events == ["start", "stop"]
        silent.close()


async def test_port_in_use_raises(cert):
    events: list[str] = []
    with socket.create_server(("127.0.0.1", 0)) as taken:
        server = _server(cert, events, taken.getsockname()[1])
        with pytest.raises(OSError):
            await asyncio.wait_for(server.serve(), 5)
    assert events == []


def test_run_uses_the_production_event_loop(cert):
    """main() calls run(), which picks uvloop where installed; serve() above does not."""
    events: list[str] = []
    port = _free_port()
    server = _server(cert, events, port)
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    try:
        deadline = time.monotonic() + 5
        while not server.started and time.monotonic() < deadline:
            time.sleep(0.01)
        for scheme in ("http", "https"):
            r = httpx.get(f"{scheme}://127.0.0.1:{port}/who", verify=_client_tls(),
                          trust_env=False, timeout=5)
            assert r.json()["scheme"] == scheme
    finally:
        server.should_exit = True
        thread.join(5)
    assert not thread.is_alive()
    assert events == ["start", "stop"]


async def _served_cert(port: int) -> bytes:
    _, writer = await asyncio.open_connection("127.0.0.1", port, ssl=_client_tls())
    try:
        return writer.get_extra_info("ssl_object").getpeercert(binary_form=True)
    finally:
        writer.close()


async def test_renewed_certificate_is_served_without_a_restart(tmp_path):
    (tmp_path / "new").mkdir()
    live, new = make_cert(tmp_path), make_cert(tmp_path / "new")
    old_der = ssl.PEM_cert_to_DER_cert(live[0].read_text())
    new_der = ssl.PEM_cert_to_DER_cert(new[0].read_text())
    tls = Tls(Settings(certfile=live[0], keyfile=live[1]))
    async with running(live, tls=tls, reload_interval_s=0.02) as (port, *_):
        assert await _served_cert(port) == old_der
        live[0].write_bytes(new[0].read_bytes())  # key not written yet
        async with asyncio.timeout(5):
            while tls.problem != "key_mismatch":
                await asyncio.sleep(0.01)
        assert tls.serving and await _served_cert(port) == old_der
        live[1].write_bytes(new[1].read_bytes())
        async with asyncio.timeout(5):
            while await _served_cert(port) != new_der:
                await asyncio.sleep(0.02)
        assert tls.problem is None


async def test_renewal_to_another_key_type_is_served(tmp_path):
    (tmp_path / "new").mkdir()
    live = make_cert(tmp_path, newkey=("ec", "-pkeyopt", "ec_paramgen_curve:prime256v1"))
    new = make_cert(tmp_path / "new")  # RSA
    tls = Tls(Settings(certfile=live[0], keyfile=live[1]))
    async with running(live, tls=tls, reload_interval_s=0.02) as (port, *_):
        live[0].write_bytes(new[0].read_bytes())
        live[1].write_bytes(new[1].read_bytes())
        new_der = ssl.PEM_cert_to_DER_cert(new[0].read_text())
        async with asyncio.timeout(5):
            while await _served_cert(port) != new_der:
                await asyncio.sleep(0.02)
