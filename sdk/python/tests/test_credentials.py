import asyncio
import json
import unittest
from contextlib import asynccontextmanager
from unittest.mock import patch

from websockets.asyncio.server import serve

from pacenotes import PaceNotesClient, TransportError


TRIP = "known-trip-0123456789"
CHANGE = {"trip": True, "order": False, "items": [], "tripmates": [], "expenses": [], "payments": []}


@asynccontextmanager
async def endpoint(reply):
    async def handle(reader, writer):
        try:
            head = await reader.readuntil(b"\r\n\r\n")
            first, *lines = head.decode("ascii").rstrip("\r\n").split("\r\n")
            headers = {key.lower(): value.strip() for key, value in (line.split(":", 1) for line in lines)}
            body = await reader.readexactly(int(headers.get("content-length", "0")))
            status, extra, content = reply(first.split()[1], headers, body)
            writer.write(f"HTTP/1.1 {status}\r\nConnection: close\r\nContent-Length: {len(content)}\r\n{extra}\r\n".encode() + content)
            await writer.drain()
        finally:
            writer.close()
            await writer.wait_closed()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    async with server:
        yield f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"


class CredentialsTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.enterContext(patch.dict("os.environ", {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}))

    async def test_bootstrap_trip_and_legacy_headers(self):
        seen = []

        def reply(path, headers, body):
            seen.append((path, headers.get("authorization"), headers.get("x-pacenotes-trip-id")))
            return "200 OK", "", json.dumps({"jsonrpc": "2.0", "id": json.loads(body)["id"], "result": {"places": []}}).encode()

        async with endpoint(reply) as base:
            for trip, credential in [(None, None), (TRIP, None), (None, "api-key"), (TRIP, "api-key")]:
                async with PaceNotesClient(base, trip, credential=credential) as client:
                    self.assertEqual(await client.place_search({"query": "Kyoto"}), {"places": []})
        self.assertEqual(seen, [
            ("/api/v1/rpc", None, None), ("/api/v1/rpc", f"Bearer {TRIP}", None),
            ("/api/v1/rpc", "Bearer api-key", None), ("/api/v1/rpc", "Bearer api-key", TRIP),
        ])

    async def test_current_token_for_each_stream_and_websocket_call(self):
        seen = []
        tokens = iter(["sse1", "sse2", "rpc", "ws1", "ws2"])

        async def token():
            return next(tokens)

        def sse(path, headers, _body):
            seen.append((path, headers["authorization"], headers["x-pacenotes-trip-id"]))
            return "200 OK", "Content-Type: text/event-stream\r\n", f"event: trip.changed\ndata: {json.dumps(CHANGE)}\n\n".encode()

        async def consume(client, transport):
            async with asyncio.timeout(2):
                stream = client.events(transport=transport)
                self.assertEqual(await anext(stream), {**CHANGE, "alternatives": False})
                with self.assertRaises(TransportError):
                    await anext(stream)

        async with endpoint(sse) as base, PaceNotesClient(base, TRIP, credential=token) as client:
            await consume(client, "sse")
            await consume(client, "sse")

        async def websocket(socket):
            request = socket.request
            seen.append((request.path, request.headers["authorization"], request.headers["x-pacenotes-trip-id"]))
            if request.headers["authorization"] == "Bearer rpc":
                call = json.loads(await socket.recv())
                await socket.send(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": {"places": []}}))
            else:
                await socket.send(json.dumps({"jsonrpc": "2.0", "method": "trip.changed", "params": CHANGE}))

        async with serve(websocket, "127.0.0.1", 0) as server:
            base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            async with PaceNotesClient(base, TRIP, credential=token) as client:
                self.assertEqual(await client.place_search({"query": "Oslo"}, transport="websocket"), {"places": []})
                await consume(client, "websocket")
                await consume(client, "websocket")
        self.assertEqual(seen, [
            ("/api/v1/events", "Bearer sse1", TRIP), ("/api/v1/events", "Bearer sse2", TRIP),
            ("/api/v1/ws", "Bearer rpc", TRIP), ("/api/v1/ws", "Bearer ws1", TRIP), ("/api/v1/ws", "Bearer ws2", TRIP),
        ])

    async def test_redirect_does_not_forward_any_request_to_another_origin(self):
        forwarded = []

        def other(path, _headers, _body):
            forwarded.append(path)
            return "403 Forbidden", "", b""

        async with endpoint(other) as destination:
            def redirect(_path, headers, _body):
                location = destination.replace("http:", "ws:") if "upgrade" in headers else destination
                return "307 Temporary Redirect", f"Location: {location}/other\r\n", b""

            async with endpoint(redirect) as base, PaceNotesClient(base, TRIP, credential="api-key") as client:
                for transport in ["http", "websocket"]:
                    with self.assertRaises(TransportError):
                        await client.place_search({"query": "Oslo"}, transport=transport)
                with self.assertRaises(TransportError):
                    await anext(client.events())
        self.assertEqual(forwarded, [])
