import asyncio
import json
import unittest
from unittest.mock import patch

from websockets.asyncio.server import serve

from pacenotes import PaceNotesClient, TransportError


SNAPSHOT = {"kind": "snapshot", "snapshot": {"title": "Initial"}, "versions": {"trip": "version"}}
CHANGE = {"trip": False, "order": False, "alternatives": True, "items": ["changed"], "tripmates": [], "expenses": [], "payments": []}


class LiveTest(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.enterContext(patch.dict("os.environ", {"NO_PROXY": "127.0.0.1", "no_proxy": "127.0.0.1"}))

    async def consume(self, server, transport):
        base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
        seen = []

        async def on_snapshot(read):
            seen.append(read)

        async with asyncio.timeout(3), PaceNotesClient(base, "trip") as client:
            with self.assertRaises(TransportError):
                async for change in client.events(
                    transport=transport, on_snapshot=on_snapshot if transport == "websocket" else seen.append,
                ):
                    seen.append(change)
        self.assertEqual(seen, [SNAPSHOT, CHANGE])

    async def test_sse_opens_before_read_and_buffers_changes_during_snapshot(self):
        requests = []
        reading = asyncio.Event()
        sent = asyncio.Event()

        async def handle(reader, writer):
            try:
                head = await reader.readuntil(b"\r\n\r\n")
                first, *lines = head.decode("ascii").rstrip("\r\n").split("\r\n")
                path = first.split()[1]
                requests.append(path)
                if path == "/api/v1/events":
                    writer.write(b"HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nConnection: close\r\n\r\n: connected\n\n")
                    await writer.drain()
                    await reading.wait()
                    writer.write(f"event: trip.changed\ndata: {json.dumps(CHANGE)}\n\n".encode())
                    await writer.drain()
                    sent.set()
                else:
                    headers = {k.lower(): v.strip() for k, v in (line.split(":", 1) for line in lines)}
                    call = json.loads(await reader.readexactly(int(headers["content-length"])))
                    requests.append((call["method"], call["params"]))
                    reading.set()
                    await sent.wait()
                    reply = json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": SNAPSHOT}).encode()
                    writer.write(f"HTTP/1.1 200 OK\r\nContent-Length: {len(reply)}\r\nConnection: close\r\n\r\n".encode() + reply)
                    await writer.drain()
            finally:
                writer.close()
                await writer.wait_closed()

        async with await asyncio.start_server(handle, "127.0.0.1", 0) as server:
            await self.consume(server, "sse")
        self.assertEqual(requests, ["/api/v1/events", "/api/v1/rpc", ("trip.read", {"select": {"kind": "snapshot"}})])

    async def test_websocket_reads_on_the_subscribed_socket_before_delivering_notices(self):
        requests = []

        async def handle(socket):
            call = json.loads(await socket.recv())
            requests.append((call["method"], call["params"]))
            await socket.send(json.dumps({"jsonrpc": "2.0", "method": "trip.changed", "params": CHANGE}))
            await socket.send(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": SNAPSHOT}))

        async with serve(handle, "127.0.0.1", 0) as server:
            await self.consume(server, "websocket")
        self.assertEqual(requests, [("trip.read", {"select": {"kind": "snapshot"}})])

    async def test_websocket_rejects_numeric_alternatives_flag(self):
        async def handle(socket):
            params = {**CHANGE, "alternatives": 1}
            await socket.send(json.dumps({"jsonrpc": "2.0", "method": "trip.changed", "params": params}))

        async with serve(handle, "127.0.0.1", 0) as server:
            base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            async with asyncio.timeout(3), PaceNotesClient(base, "trip") as client:
                with self.assertRaisesRegex(TransportError, "trip.changed"):
                    await anext(client.events(transport="websocket"))

    async def test_creating_an_empty_choice_waits_for_its_version_after_a_notice(self):
        async def handle(socket):
            call = json.loads(await socket.recv())
            await socket.send(json.dumps({"jsonrpc": "2.0", "method": "trip.changed", "params": CHANGE}))
            saved = {
                "kind": "alternatives", "version": "b" * 64, "items": {}, "order": [],
                "choices": [{
                    "id": "train", "name": "Train", "dayId": "2027-01-01",
                    "parentOptionId": None, "selectedId": "early",
                    "options": [{"id": "early", "name": "Early", "note": "", "placements": []}],
                }],
            }
            await socket.send(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": saved}))

        async with serve(handle, "127.0.0.1", 0) as server:
            base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            async with asyncio.timeout(3), PaceNotesClient(base, "trip") as client:
                saved = await client.alternatives_update({
                    "expected": "a" * 64,
                    "change": {
                        "kind": "create", "id": "train", "name": "Train", "dayId": "2027-01-01",
                        "optionId": "early", "optionName": "Early", "itemIds": [],
                    },
                }, transport="websocket")
        self.assertEqual(saved["version"], "b" * 64)
        self.assertEqual(saved["choices"][0]["options"][0]["placements"], [])

    async def test_alternatives_calls_require_the_canonical_result_not_a_snapshot(self):
        async def handle(socket):
            call = json.loads(await socket.recv())
            await socket.send(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": SNAPSHOT}))

        async with serve(handle, "127.0.0.1", 0) as server:
            base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            async with asyncio.timeout(3), PaceNotesClient(base, "trip") as client:
                with self.assertRaisesRegex(TransportError, "alternatives"):
                    await client.trip_read({"select": {"kind": "alternatives"}}, transport="websocket")
                with self.assertRaisesRegex(TransportError, "alternatives"):
                    await client.alternatives_update({
                        "expected": "a" * 64,
                        "change": {"kind": "select", "optionId": "late"},
                    }, transport="websocket")

    async def test_invalid_snapshot_does_not_release_queued_notices(self):
        async def handle(socket):
            call = json.loads(await socket.recv())
            await socket.send(json.dumps({"jsonrpc": "2.0", "method": "trip.changed", "params": CHANGE}))
            await socket.send(json.dumps({"jsonrpc": "2.0", "id": call["id"], "result": {"kind": "items"}}))

        seen = []
        async with serve(handle, "127.0.0.1", 0) as server:
            base = f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}"
            async with asyncio.timeout(3), PaceNotesClient(base, "trip") as client:
                with self.assertRaisesRegex(TransportError, "snapshot"):
                    await anext(client.events(transport="websocket", on_snapshot=seen.append))
        self.assertEqual(seen, [])
