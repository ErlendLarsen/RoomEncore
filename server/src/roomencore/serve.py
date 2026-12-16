"""HTTP and HTTPS on one port: peek each connection's first byte, then hand it to uvicorn.

This relies on uvicorn internals (Config.http_protocol_class, Server.server_state, lifespan
state), so a uvicorn upgrade can break it. tests/test_serve.py runs the real server.
"""

from __future__ import annotations

import asyncio
import logging
import socket
import ssl

import uvicorn

from roomencore.certificate import Tls

log = logging.getLogger("uvicorn.error")

TLS_HANDSHAKE = b"\x16"  # first byte of a TLS ClientHello; no HTTP method starts with it


class DualServer(uvicorn.Server):
    """Serves TLS or plain HTTP per connection; the config must have a certificate."""

    def __init__(self, config: uvicorn.Config, first_byte_timeout_s: float = 10.0,
                 tls: Tls | None = None, reload_interval_s: float = 60.0) -> None:
        super().__init__(config)
        self.first_byte_timeout_s = first_byte_timeout_s
        self.tls = tls
        self.reload_interval_s = reload_interval_s
        self._reloading: asyncio.Task | None = None
        self._handlers: set[asyncio.Task] = set()

    async def startup(self, sockets: list[socket.socket] | None = None) -> None:
        # Bind first, so a taken port fails before the app starts.
        family = socket.AF_INET6 if ":" in self.config.host else socket.AF_INET
        listener = socket.create_server((self.config.host, self.config.port), family=family,
                                        backlog=self.config.backlog)
        listener.setblocking(False)
        await self.lifespan.startup()
        if self.lifespan.should_exit:
            listener.close()
            self.should_exit = True
            return
        self._listener = listener
        self._accepting = asyncio.create_task(self._accept())
        if self.tls is not None:
            self._reloading = asyncio.create_task(self._reload())
        self.servers = []  # the listener is ours; uvicorn's shutdown has none to close
        self.started = True
        log.info("HTTP and HTTPS on %s port %d", self.config.host, self.config.port)

    async def _reload(self) -> None:
        while True:
            await asyncio.sleep(self.reload_interval_s)
            try:
                renewed = self.tls.reload_if_changed(self._build_context)
                if renewed is not None:
                    self.config.ssl = renewed  # read per connection
            except Exception:
                log.exception("Certificate reload failed")

    def _build_context(self) -> ssl.SSLContext:
        """A fresh context, built by uvicorn as it built the first one."""
        c = self.config
        fresh = uvicorn.Config(
            c.app, ssl_certfile=c.ssl_certfile, ssl_keyfile=c.ssl_keyfile,
            # Never used on an unencrypted key; without one OpenSSL prompts on the terminal.
            ssl_keyfile_password="no-prompt", ssl_version=c.ssl_version,
            ssl_cert_reqs=c.ssl_cert_reqs, ssl_ca_certs=c.ssl_ca_certs,
            ssl_ciphers=c.ssl_ciphers, log_config=None)
        fresh.load()
        return fresh.ssl

    async def _accept(self) -> None:
        loop = asyncio.get_running_loop()
        while True:
            try:
                sock, _ = await loop.sock_accept(self._listener)
            except OSError as err:  # e.g. out of file descriptors: keep listening
                log.error("Accept failed: %s", err)
                await asyncio.sleep(1)
                continue
            task = asyncio.create_task(self._handle(sock))
            self._handlers.add(task)
            task.add_done_callback(self._handlers.discard)

    async def _handle(self, sock: socket.socket) -> None:
        loop = asyncio.get_running_loop()
        try:
            sock.setblocking(False)
            readable = loop.create_future()
            loop.add_reader(sock.fileno(),
                            lambda: readable.done() or readable.set_result(None))
            try:
                await asyncio.wait_for(readable, self.first_byte_timeout_s)
            finally:
                loop.remove_reader(sock.fileno())
            first = sock.recv(1, socket.MSG_PEEK)
            if not first:
                sock.close()
                return
            await loop.connect_accepted_socket(
                lambda: self.config.http_protocol_class(
                    config=self.config, server_state=self.server_state,
                    app_state=self.lifespan.state),
                sock, ssl=self.config.ssl if first == TLS_HANDSHAKE else None)
        except OSError:  # includes timeouts and failed TLS handshakes
            sock.close()
        except asyncio.CancelledError:
            sock.close()
            raise

    async def shutdown(self, sockets: list[socket.socket] | None = None) -> None:
        tasks = [t for t in (self._accepting, self._reloading, *self._handlers) if t]
        for task in tasks:
            task.cancel()
        await asyncio.gather(*tasks, return_exceptions=True)
        self._listener.close()
        await super().shutdown(sockets)
