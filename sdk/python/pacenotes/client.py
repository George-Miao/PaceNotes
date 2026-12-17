"""Async PaceNotes v1 JSON-RPC client and changed-ID event streams."""

from __future__ import annotations

import json
import re
import uuid
from collections import deque
from collections.abc import AsyncIterator, Awaitable, Callable, Mapping
from inspect import isawaitable
from typing import Any, Literal, cast
from urllib.parse import urlsplit, urlunsplit

import httpx
from websockets.asyncio.client import ClientConnection, connect
from websockets.exceptions import WebSocketException

from . import types as wire

CallTransport = Literal["http", "websocket"]
EventTransport = Literal["sse", "websocket"]
Credential = str | Callable[[], str | Awaitable[str]]
_SnapshotCallback = Callable[[wire.SnapshotRead], None | Awaitable[None]]

_ERROR_NAMES = {
    -32602: "INVALID_PARAMS",
    -32003: "FORBIDDEN",
    -32004: "NOT_FOUND",
    -32009: "CONFLICT",
    -32029: "RATE_LIMIT",
    -32052: "PROVIDER_UNAVAILABLE",
}
_CREATE_METHODS = frozenset({
    "trip.create", "item.create", "tripmate.create", "expense.create", "payment.create",
})
_WITHOUT_TRIP = frozenset({
    "trip.create", "place.search", "gohan.search", "gohan.get", "gohan.add",
    "gohan.setWanted",
})
_KEY = re.compile(r"[A-Za-z0-9_-]{16,128}\Z")
_HEADER_TOKEN = re.compile(r"[!-~]+")


class _DirectConnect(connect):
    # websockets otherwise reuses additional_headers when a handshake redirects.
    def process_redirect(self, exc: Exception) -> Exception:
        return exc


class PaceNotesError(Exception):
    """A JSON-RPC error. The original error data is available in ``data``."""

    def __init__(self, code: int, message: str, data: object = None):
        self.code = code
        self.name = _ERROR_NAMES.get(code, "RPC_ERROR")
        self.message = message
        self.data = data
        super().__init__(f"{self.name} ({code}): {message}")


class ConflictError(PaceNotesError):
    """A stale write. ``current`` and ``version`` are the server's current values."""

    @property
    def current(self) -> object:
        return self.data.get("current") if isinstance(self.data, dict) else None

    @property
    def version(self) -> str | None:
        value = self.data.get("version") if isinstance(self.data, dict) else None
        return value if isinstance(value, str) else None


class TransportError(Exception):
    """The network stream ended or the remote side sent invalid JSON-RPC data.

    Streams do not replay changes. After a disconnect, start a new stream
    with ``events(on_snapshot=...)`` to get a fresh snapshot first.
    """


def _json(value: str | bytes) -> object:
    try:
        return json.loads(value)
    except (ValueError, UnicodeDecodeError) as exc:
        raise TransportError("Invalid JSON from PaceNotes") from exc


def _result(message: object, request_id: str) -> object:
    if not isinstance(message, dict) or message.get("jsonrpc") != "2.0" or message.get("id") != request_id:
        raise TransportError("Invalid JSON-RPC response")
    error = message.get("error")
    if error is not None:
        if not isinstance(error, dict) or not isinstance(error.get("code"), int) or not isinstance(error.get("message"), str):
            raise TransportError("Invalid JSON-RPC error")
        cls = ConflictError if error["code"] == -32009 else PaceNotesError
        raise cls(error["code"], error["message"], error.get("data"))
    if "result" not in message:
        raise TransportError("JSON-RPC response has no result")
    return message["result"]


def _alternatives(value: object) -> wire.AlternativesRead:
    if (
        not isinstance(value, dict) or value.get("kind") != "alternatives"
        or not isinstance(value.get("choices"), list) or not isinstance(value.get("items"), dict)
        or not isinstance(value.get("order"), list) or not isinstance(value.get("version"), str)
    ):
        raise TransportError("Invalid alternatives result")
    return cast(wire.AlternativesRead, value)


def _change(value: object) -> wire.TripChange:
    if not isinstance(value, dict):
        raise TransportError("Invalid trip.changed notification")
    value.setdefault("alternatives", False)
    for field in ("trip", "order", "alternatives"):
        if not isinstance(value.get(field), bool):
            raise TransportError("Invalid trip.changed notification")
    for field in ("items", "tripmates", "expenses", "payments"):
        ids = value.get(field)
        if not isinstance(ids, list) or any(not isinstance(item, str) for item in ids):
            raise TransportError("Invalid trip.changed notification")
    return cast(wire.TripChange, value)


def _request(method: wire.Method, params: Mapping[str, Any]) -> dict[str, Any]:
    return {"jsonrpc": "2.0", "id": uuid.uuid4().hex, "method": method, "params": dict(params)}


def _notice(message: object) -> wire.TripChange | None:
    if (
        isinstance(message, dict) and message.get("jsonrpc") == "2.0"
        and message.get("method") == "trip.changed" and "id" not in message
    ):
        return _change(message.get("params"))
    return None


async def _socket_call(
    socket: ClientConnection, request: dict[str, Any], pending: deque[wire.TripChange] | None = None,
) -> object:
    await socket.send(json.dumps(request))
    while True:
        message = _json(await socket.recv())
        change = _notice(message)
        if change is None:
            return _result(message, request["id"])
        if pending is not None:
            pending.append(change)


async def _deliver_snapshot(value: object, callback: _SnapshotCallback) -> None:
    if (
        not isinstance(value, dict) or value.get("kind") != "snapshot"
        or not isinstance(value.get("snapshot"), dict) or not isinstance(value.get("versions"), dict)
    ):
        raise TransportError("Invalid trip.read snapshot")
    result = callback(cast(wire.SnapshotRead, value))
    if isawaitable(result):
        await result


class PaceNotesClient:
    """One client for a known trip, or no trip for bootstrap and account calls.

    Set ``credential`` to a raw API key, an access token, or a sync/async
    callable returning the current token. Without it the trip ID is the bearer.
    Each WebSocket RPC call uses its own connection. The client keeps no trip
    state and never retries a write without its caller's idempotency key.
    """

    def __init__(
        self, base_url: str, trip_id: str | None = None, *,
        credential: Credential | None = None, timeout: float = 30.0,
    ):
        parts = urlsplit(base_url)
        if (
            parts.scheme not in ("http", "https") or not parts.hostname
            or parts.username is not None or "\\" in base_url or parts.query or parts.fragment
        ):
            raise ValueError("base_url must be an HTTP(S) origin or URL path without credentials")
        if credential is not None and parts.scheme != "https" and parts.hostname not in ("localhost", "127.0.0.1", "::1"):
            raise ValueError("Credentials require HTTPS except on loopback")
        if trip_id and not _HEADER_TOKEN.fullmatch(trip_id):
            raise ValueError("Invalid trip ID")
        self._base_url = base_url.rstrip("/")
        self._trip_id = trip_id
        self._credential = credential
        self._http = httpx.AsyncClient(timeout=timeout, follow_redirects=False)
        self._closed = False

    async def __aenter__(self) -> PaceNotesClient:
        if self._closed:
            raise RuntimeError("PaceNotesClient is closed")
        return self

    async def __aexit__(self, *args: object) -> None:
        await self.aclose()

    async def aclose(self) -> None:
        await self._http.aclose()
        self._closed = True

    async def _headers(self) -> dict[str, str]:
        if self._credential is None:
            return {"Authorization": f"Bearer {self._trip_id}"} if self._trip_id is not None else {}
        token = self._credential() if callable(self._credential) else self._credential
        if isawaitable(token):
            token = await token
        if not isinstance(token, str) or not _HEADER_TOKEN.fullmatch(token):
            raise ValueError("Invalid credential")
        headers = {"Authorization": f"Bearer {token}"}
        if self._trip_id is not None:
            headers["X-PaceNotes-Trip-Id"] = self._trip_id
        return headers

    def _url(self, path: str) -> str:
        return self._base_url + path

    def _ws_url(self) -> str:
        url = urlsplit(self._url("/api/v1/ws"))
        return urlunsplit(("wss" if url.scheme == "https" else "ws", url.netloc, url.path, url.query, ""))

    async def call(self, method: wire.Method, params: Mapping[str, Any], *, transport: CallTransport = "http") -> object:
        """Call a v1 method. Use typed method wrappers for typed results."""
        if self._closed:
            raise RuntimeError("PaceNotesClient is closed")
        if method not in _WITHOUT_TRIP and self._trip_id is None:
            raise ValueError("A trip ID is required for this method")
        if method in _CREATE_METHODS and not (
            isinstance(params.get("idempotencyKey"), str) and _KEY.fullmatch(params["idempotencyKey"])
        ):
            raise ValueError("Create actions require a 16-128 character idempotencyKey")
        request = _request(method, params)
        if transport == "http":
            headers = await self._headers()
            try:
                response = await self._http.post(self._url("/api/v1/rpc"), json=request, headers=headers)
            except httpx.HTTPError as exc:
                raise TransportError("PaceNotes HTTP request failed") from exc
            if response.is_redirect:
                raise TransportError(f"PaceNotes HTTP redirect refused ({response.status_code})")
            if not response.content:
                raise TransportError(f"PaceNotes HTTP returned {response.status_code} without JSON-RPC")
            value = _json(response.content)
            result = _result(value, request["id"])
            if response.is_error:
                raise TransportError(f"PaceNotes HTTP returned {response.status_code}")
            return result
        if transport == "websocket":
            headers = await self._headers()
            try:
                async with _DirectConnect(self._ws_url(), additional_headers=headers) as socket:
                    return await _socket_call(socket, request)
            except (OSError, TimeoutError, WebSocketException) as exc:
                raise TransportError("PaceNotes WebSocket disconnected") from exc
        raise ValueError("transport must be 'http' or 'websocket'")

    async def events(
        self, *, transport: EventTransport = "sse", on_snapshot: _SnapshotCallback | None = None,
    ) -> AsyncIterator[wire.TripChange]:
        """Yield change flags and record IDs. Streams do not reconnect or replay changes.

        Set ``on_snapshot`` to read a snapshot after the server subscribes.
        The stream buffers notices until the sync or async callback completes.
        After a disconnect, call ``events`` again with the same callback.
        """
        if self._closed:
            raise RuntimeError("PaceNotesClient is closed")
        if self._trip_id is None:
            raise ValueError("A trip ID is required for events")
        if transport == "sse":
            headers = await self._headers()
            headers["Accept"] = "text/event-stream"
            try:
                async with self._http.stream(
                    "GET", self._url("/api/v1/events"),
                    headers=headers,
                    timeout=None,
                ) as response:
                    if response.status_code != 200:
                        raise TransportError(f"PaceNotes SSE returned {response.status_code}")
                    if on_snapshot is not None:
                        # The server sends headers after it subscribes. The open
                        # response buffers notices during the separate HTTP read.
                        await _deliver_snapshot(
                            await self.trip_read({"select": {"kind": "snapshot"}}), on_snapshot,
                        )
                    event = ""
                    data: list[str] = []
                    async for line in response.aiter_lines():
                        if not line:
                            if event == "trip.changed" and data:
                                yield _change(_json("\n".join(data)))
                            event, data = "", []
                        elif line.startswith("event:"):
                            event = line[6:].lstrip(" ")
                        elif line.startswith("data:"):
                            data.append(line[5:].lstrip(" "))
                    raise TransportError("PaceNotes SSE stream disconnected")
            except httpx.HTTPError as exc:
                raise TransportError("PaceNotes SSE stream disconnected") from exc
        elif transport == "websocket":
            headers = await self._headers()
            try:
                async with _DirectConnect(self._ws_url(), additional_headers=headers) as socket:
                    if on_snapshot is not None:
                        # The server waits for the subscription before it handles
                        # RPCs on this socket. The handshake alone is not enough.
                        pending: deque[wire.TripChange] = deque()
                        request = _request("trip.read", {"select": {"kind": "snapshot"}})
                        await _deliver_snapshot(await _socket_call(socket, request, pending), on_snapshot)
                        while pending:
                            yield pending.popleft()
                    async for raw in socket:
                        change = _notice(_json(raw))
                        if change is None:
                            raise TransportError("Unexpected WebSocket response")
                        yield change
                    raise TransportError("PaceNotes WebSocket disconnected")
            except (OSError, TimeoutError, WebSocketException) as exc:
                raise TransportError("PaceNotes WebSocket disconnected") from exc
        else:
            raise ValueError("transport must be 'sse' or 'websocket'")

    async def trip_create(self, params: wire.TripCreateParams, *, transport: CallTransport = "http") -> wire.TripCreateResult:
        return cast(wire.TripCreateResult, await self.call("trip.create", params, transport=transport))

    async def place_search(self, params: wire.PlaceSearchParams, *, transport: CallTransport = "http") -> wire.PlaceSearchResult:
        return cast(wire.PlaceSearchResult, await self.call("place.search", params, transport=transport))

    async def gohan_search(self, params: wire.GohanSearchParams, *, transport: CallTransport = "http") -> wire.GohanSearchResult:
        return cast(wire.GohanSearchResult, await self.call("gohan.search", params, transport=transport))

    async def gohan_near_item(self, params: wire.GohanNearItemParams, *, transport: CallTransport = "http") -> wire.GohanSearchResult:
        return cast(wire.GohanSearchResult, await self.call("gohan.nearItem", params, transport=transport))

    async def gohan_get(self, params: wire.GohanGetParams, *, transport: CallTransport = "http") -> wire.GohanDetail:
        return cast(wire.GohanDetail, await self.call("gohan.get", params, transport=transport))

    async def gohan_add(self, params: wire.GohanAddParams, *, transport: CallTransport = "http") -> wire.GohanAddResult:
        return cast(wire.GohanAddResult, await self.call("gohan.add", params, transport=transport))

    async def gohan_set_wanted(self, params: wire.GohanSetWantedParams, *, transport: CallTransport = "http") -> wire.GohanDetail:
        return cast(wire.GohanDetail, await self.call("gohan.setWanted", params, transport=transport))

    async def trip_read(self, params: wire.TripReadParams, *, transport: CallTransport = "http") -> wire.ReadResult:
        result = await self.call("trip.read", params, transport=transport)
        if params["select"]["kind"] == "alternatives":
            return _alternatives(result)
        return cast(wire.ReadResult, result)

    async def trip_update(self, params: wire.TripUpdateParams, *, transport: CallTransport = "http") -> wire.TripResult:
        return cast(wire.TripResult, await self.call("trip.update", params, transport=transport))

    async def trip_set_dates(self, params: wire.TripSetDatesParams, *, transport: CallTransport = "http") -> wire.TripResult:
        return cast(wire.TripResult, await self.call("trip.setDates", params, transport=transport))

    async def trip_change_currency(self, params: wire.TripChangeCurrencyParams, *, transport: CallTransport = "http") -> wire.TripResult:
        return cast(wire.TripResult, await self.call("trip.changeCurrency", params, transport=transport))

    async def alternatives_update(self, params: wire.AlternativesUpdateParams, *, transport: CallTransport = "http") -> wire.AlternativesRead:
        return _alternatives(await self.call("alternatives.update", params, transport=transport))

    async def item_create(self, params: wire.ItemCreateParams, *, transport: CallTransport = "http") -> wire.ItemResult:
        return cast(wire.ItemResult, await self.call("item.create", params, transport=transport))

    async def item_update(self, params: wire.ItemUpdateParams, *, transport: CallTransport = "http") -> wire.ItemResult:
        return cast(wire.ItemResult, await self.call("item.update", params, transport=transport))

    async def item_move(self, params: wire.ItemMoveParams, *, transport: CallTransport = "http") -> wire.ItemResult:
        return cast(wire.ItemResult, await self.call("item.move", params, transport=transport))

    async def item_reorder(self, params: wire.ItemReorderParams, *, transport: CallTransport = "http") -> wire.ItemReorderResult:
        return cast(wire.ItemReorderResult, await self.call("item.reorder", params, transport=transport))

    async def item_remove(self, params: wire.ItemRemoveParams | wire.IdExpectedParams, *, transport: CallTransport = "http") -> wire.ItemRemovedResult:
        return cast(wire.ItemRemovedResult, await self.call("item.remove", params, transport=transport))

    async def tripmate_create(self, params: wire.TripmateCreateParams, *, transport: CallTransport = "http") -> wire.TripmateResult:
        return cast(wire.TripmateResult, await self.call("tripmate.create", params, transport=transport))

    async def tripmate_update(self, params: wire.TripmateUpdateParams, *, transport: CallTransport = "http") -> wire.TripmateResult:
        return cast(wire.TripmateResult, await self.call("tripmate.update", params, transport=transport))

    async def tripmate_remove(self, params: wire.IdExpectedParams, *, transport: CallTransport = "http") -> wire.RemovedResult:
        return cast(wire.RemovedResult, await self.call("tripmate.remove", params, transport=transport))

    async def expense_create(self, params: wire.ExpenseCreateParams, *, transport: CallTransport = "http") -> wire.ExpenseResult:
        return cast(wire.ExpenseResult, await self.call("expense.create", params, transport=transport))

    async def expense_update(self, params: wire.ExpenseUpdateParams, *, transport: CallTransport = "http") -> wire.ExpenseResult:
        return cast(wire.ExpenseResult, await self.call("expense.update", params, transport=transport))

    async def expense_remove(self, params: wire.IdExpectedParams, *, transport: CallTransport = "http") -> wire.RemovedResult:
        return cast(wire.RemovedResult, await self.call("expense.remove", params, transport=transport))

    async def payment_create(self, params: wire.PaymentCreateParams, *, transport: CallTransport = "http") -> wire.PaymentResult:
        return cast(wire.PaymentResult, await self.call("payment.create", params, transport=transport))

    async def payment_update(self, params: wire.PaymentUpdateParams, *, transport: CallTransport = "http") -> wire.PaymentResult:
        return cast(wire.PaymentResult, await self.call("payment.update", params, transport=transport))

    async def payment_remove(self, params: wire.IdExpectedParams, *, transport: CallTransport = "http") -> wire.RemovedResult:
        return cast(wire.RemovedResult, await self.call("payment.remove", params, transport=transport))
