from __future__ import annotations

import json
import struct
from typing import BinaryIO, Iterator

MAX_MESSAGE_SIZE = 1024 * 1024


class ProtocolError(Exception):
    pass


def read_exact(stream: BinaryIO, count: int) -> bytes | None:
    chunks = bytearray()
    while len(chunks) < count:
        chunk = stream.read(count - len(chunks))
        if not chunk:
            return None if not chunks else (_ for _ in ()).throw(ProtocolError("Unexpected end of stream"))
        chunks.extend(chunk)
    return bytes(chunks)


def read_message(stream: BinaryIO) -> dict | None:
    prefix = read_exact(stream, 4)
    if prefix is None:
        return None
    size = struct.unpack("=I", prefix)[0]
    if size <= 0 or size > MAX_MESSAGE_SIZE:
        raise ProtocolError("Invalid message length")
    payload = read_exact(stream, size)
    if payload is None:
        raise ProtocolError("Unexpected end of stream")
    try:
        result = json.loads(payload.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ProtocolError("Malformed JSON") from exc
    if not isinstance(result, dict):
        raise ProtocolError("Message must be an object")
    return result


def iter_messages(stream: BinaryIO) -> Iterator[dict]:
    while True:
        message = read_message(stream)
        if message is None:
            return
        yield message


def encode_message(message: dict) -> bytes:
    payload = json.dumps(message, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(payload) > MAX_MESSAGE_SIZE:
        raise ProtocolError("Response too large")
    return struct.pack("=I", len(payload)) + payload


def write_message(stream: BinaryIO, message: dict) -> None:
    stream.write(encode_message(message))
    stream.flush()
