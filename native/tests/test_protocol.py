import io, json, struct, unittest
from native.app.protocol import MAX_MESSAGE_SIZE, ProtocolError, encode_message, iter_messages, read_message, write_message


class Chunked(io.BytesIO):
    def read(self, count=-1): return super().read(min(count, 2) if count >= 0 else count)


class ProtocolTests(unittest.TestCase):
    def test_round_trip_and_partial_reads(self):
        value = {"type": "PING", "text": "héllo"}
        self.assertEqual(read_message(Chunked(encode_message(value))), value)

    def test_multiple_messages(self):
        stream = io.BytesIO(encode_message({"n": 1}) + encode_message({"n": 2}))
        self.assertEqual(list(iter_messages(stream)), [{"n": 1}, {"n": 2}])

    def test_malformed_json(self):
        with self.assertRaises(ProtocolError): read_message(io.BytesIO(struct.pack("=I", 1) + b"{"))

    def test_oversized(self):
        with self.assertRaises(ProtocolError): read_message(io.BytesIO(struct.pack("=I", MAX_MESSAGE_SIZE + 1)))

    def test_write(self):
        stream = io.BytesIO(); write_message(stream, {"ok": True}); stream.seek(0)
        self.assertEqual(read_message(stream), {"ok": True})
