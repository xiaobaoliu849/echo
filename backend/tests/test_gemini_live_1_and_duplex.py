"""Comprehensive unit and async replay tests for Gemini Live 1 and Gemini Live Duplex 1."""
from __future__ import annotations

import asyncio
import base64
import json
from pathlib import Path
import struct
import tempfile
from types import SimpleNamespace
from typing import Any
import unittest
from unittest.mock import AsyncMock, MagicMock, patch

from routers.settings import (
    AGENT_PLATFORM_MODEL_LIST_SUPPLEMENTS,
    GOOGLE_MODEL_LIST_SUPPLEMENTS,
    VERCEL_MODEL_LIST_SUPPLEMENTS,
)
from services.config_loader import BackendConfig, PROVIDER_FALLBACK_MODELS
from services.hosted_mode import DEFAULT_HOSTED_PROVIDERS
from services.realtime_asr_service import (
    GEMINI_TRANSCRIBE_LIVE_1_MODEL,
    STREAMING_MODEL_LANGUAGE_HINT_CAPS,
    build_streaming_asr_session,
)
from services.realtime_constants import (
    DEFAULT_AGENT_PLATFORM_REALTIME_MODEL,
    DEFAULT_GOOGLE_REALTIME_MODEL,
    GEMINI_3_8_LIVE_MODEL,
    GEMINI_4_LIVE_MODEL,
    GEMINI_LIVE_1_MODEL,
    GEMINI_LIVE_DUPLEX_1_MODEL,
    GOOGLE_MULTIMODAL_LIVE_MODELS,
    VERCEL_GEMINI_LIVE_1,
    VERCEL_GEMINI_LIVE_DUPLEX_1,
    _is_google_duplex_realtime_model,
    _is_google_realtime_model,
    _is_vercel_realtime_model,
    normalize_google_realtime_model,
)
from services.realtime_google_duplex_provider import DuplexAudioSpeechGate
from services.realtime_vercel_provider import _normalize_vercel_voice
from services.realtime_voice_service import RealtimeVoiceService
from services.transcription_service import GEMINI_TRANSCRIBE_1_MODEL, TranscriptionService


def _make_pcm16_b64(amplitude: int, samples: int = 960) -> str:
    raw = struct.pack(f"<{samples}h", *([amplitude] * samples))
    return base64.b64encode(raw).decode("ascii")


class FakeWebSocket:
    """Minimal FastAPI WebSocket double supporting JSON and binary frames."""

    def __init__(self, incoming: list[dict[str, Any]] | None = None) -> None:
        self._queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue()
        for item in incoming or []:
            self._queue.put_nowait(item)
        self.sent_json: list[dict[str, Any]] = []

    def push(self, frame: dict[str, Any]) -> None:
        self._queue.put_nowait(frame)

    async def receive(self) -> dict[str, Any]:
        return await self._queue.get()

    async def send_json(self, payload: dict[str, Any]) -> None:
        self.sent_json.append(payload)


class FakeDuplexConnection:
    """Simulates google-genai InteractionWebSocketConnection."""

    def __init__(self, events: list[Any], *, after_events_disconnect_ws: FakeWebSocket | None = None) -> None:
        self._events = list(events)
        self._after_ws = after_events_disconnect_ws
        self.sent: list[Any] = []
        self.cancelled = False

    async def send(self, payload: Any) -> None:
        self.sent.append(payload)

    async def cancel(self) -> None:
        self.cancelled = True

    async def receive(self):
        for ev in self._events:
            await asyncio.sleep(0)
            yield ev
        if self._after_ws is not None:
            await asyncio.sleep(0.02)
            self._after_ws.push({"type": "websocket.disconnect"})
            await asyncio.Event().wait()


class FakeDuplexContext:
    def __init__(self, conn: FakeDuplexConnection) -> None:
        self.conn = conn
        self.exited = False

    async def __aenter__(self) -> FakeDuplexConnection:
        return self.conn

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
        self.exited = True
        return False


class DuplexSpeechGateTests(unittest.TestCase):
    def test_filters_idle_dither_and_preserves_preroll_plus_hangover_tail(self) -> None:
        gate = DuplexAudioSpeechGate(preroll_frames=1, hangover_frames=2)
        dither_1 = _make_pcm16_b64(8)
        dither_2 = _make_pcm16_b64(12)
        speech_1 = _make_pcm16_b64(1800)
        pause_1 = _make_pcm16_b64(10)
        pause_2 = _make_pcm16_b64(10)
        idle_after = _make_pcm16_b64(5)

        # Idle dither before speech produces zero assistant_audio frames.
        self.assertEqual(gate.process_base64_pcm(dither_1), [])
        self.assertEqual(gate.process_base64_pcm(dither_2), [])
        self.assertFalse(gate.is_speaking)

        # First speech frame flushes the 1-frame pre-roll (dither_2) + speech_1.
        self.assertEqual(gate.process_base64_pcm(speech_1), [dither_2, speech_1])
        self.assertTrue(gate.is_speaking)

        # Hangover tail preserves 2 inter-word pause frames, then closes cleanly.
        self.assertEqual(gate.process_base64_pcm(pause_1), [pause_1])
        self.assertEqual(gate.process_base64_pcm(pause_2), [pause_2])
        self.assertFalse(gate.is_speaking)
        self.assertEqual(gate.process_base64_pcm(idle_after), [])

    def test_reset_clears_hangover_and_speaking_state_immediately(self) -> None:
        gate = DuplexAudioSpeechGate(preroll_frames=1, hangover_frames=4)
        self.assertEqual(len(gate.process_base64_pcm(_make_pcm16_b64(1500))), 1)
        self.assertTrue(gate.is_speaking)
        gate.reset()
        self.assertFalse(gate.is_speaking)
        self.assertEqual(gate.process_base64_pcm(_make_pcm16_b64(10)), [])


class GeminiLive1CatalogAndConfigTests(unittest.TestCase):
    def test_constants_supplements_and_hosted_catalog(self) -> None:
        self.assertEqual(DEFAULT_GOOGLE_REALTIME_MODEL, "gemini-live-1")
        self.assertEqual(DEFAULT_AGENT_PLATFORM_REALTIME_MODEL, "gemini-live-1")
        self.assertEqual(GEMINI_LIVE_1_MODEL, "gemini-live-1")
        self.assertEqual(GEMINI_LIVE_DUPLEX_1_MODEL, "gemini-live-duplex-1")
        self.assertEqual(VERCEL_GEMINI_LIVE_1, "google/gemini-live-1")
        self.assertEqual(VERCEL_GEMINI_LIVE_DUPLEX_1, "google/gemini-live-duplex-1")
        self.assertEqual(PROVIDER_FALLBACK_MODELS["Vercel"], "google/gemini-live-1")

        self.assertIn("gemini-live-1", GOOGLE_MULTIMODAL_LIVE_MODELS)
        self.assertIn("gemini-live-duplex-1", GOOGLE_MULTIMODAL_LIVE_MODELS)
        self.assertIn("gemini-4-live", GOOGLE_MULTIMODAL_LIVE_MODELS)

        self.assertTrue(_is_google_realtime_model("gemini-live-1"))
        self.assertTrue(_is_google_realtime_model("gemini-live-duplex-1"))
        self.assertTrue(_is_google_duplex_realtime_model("gemini-live-duplex-1"))
        self.assertTrue(_is_google_duplex_realtime_model("google/gemini-live-duplex-1"))
        self.assertFalse(_is_google_duplex_realtime_model("gemini-live-1"))
        self.assertFalse(_is_google_duplex_realtime_model("google/gemini-live-1"))

        self.assertTrue(_is_vercel_realtime_model("google/gemini-live-1"))
        self.assertTrue(_is_vercel_realtime_model("google/gemini-live-duplex-1"))
        self.assertIn("google/gemini-live-1", VERCEL_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("google/gemini-live-duplex-1", VERCEL_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("google/gemini-live-1", DEFAULT_HOSTED_PROVIDERS["Vercel"]["models"])
        self.assertIn("google/gemini-live-duplex-1", DEFAULT_HOSTED_PROVIDERS["Vercel"]["models"])

        self.assertIn("gemini-live-1", GOOGLE_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("gemini-live-duplex-1", GOOGLE_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("gemini-transcribe-live-1", GOOGLE_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("gemini-transcribe-1", GOOGLE_MODEL_LIST_SUPPLEMENTS)
        self.assertIn("gemini-live-1", AGENT_PLATFORM_MODEL_LIST_SUPPLEMENTS)
        self.assertNotIn("gemini-live-duplex-1", AGENT_PLATFORM_MODEL_LIST_SUPPLEMENTS)

        self.assertEqual(_normalize_vercel_voice("google/gemini-live-1", "alloy"), "Puck")
        self.assertEqual(_normalize_vercel_voice("google/gemini-live-duplex-1", "Zephyr"), "Zephyr")

    def test_duplex_create_kwargs_enforce_store_false_voice_and_tools(self) -> None:
        kwargs = RealtimeVoiceService._build_google_duplex_create_kwargs(
            voice="Aoede",
            instructions="Stay concise.",
            thinking_level="medium",
        )
        self.assertEqual(kwargs["model"], "gemini-live-duplex-1")
        self.assertIs(kwargs["store"], False)
        self.assertEqual(kwargs["response_modalities"], ["audio"])
        self.assertEqual(kwargs["system_instruction"], "Stay concise.")
        self.assertEqual(kwargs["generation_config"]["speech_config"], [{"voice": "Aoede"}])
        self.assertEqual(kwargs["generation_config"]["thinking_level"], "medium")
        tool_types = [t.get("type") for t in kwargs["tools"]]
        tool_names = [t.get("name") for t in kwargs["tools"] if t.get("type") == "function"]
        self.assertIn("google_search", tool_types)
        self.assertIn("search_web", tool_names)
        self.assertIn("recall_memory", tool_names)
        self.assertIn("render_canvas", tool_names)

    def test_gemini_transcribe_live_1_asr_registration(self) -> None:
        self.assertEqual(STREAMING_MODEL_LANGUAGE_HINT_CAPS[GEMINI_TRANSCRIBE_LIVE_1_MODEL], 4)
        with tempfile.TemporaryDirectory() as tmp_dir:
            cfg_path = Path(tmp_dir) / "config.json"
            cfg_path.write_text(json.dumps({"api_keys": {"google_api_key": "test-gkey"}}), encoding="utf-8")
            cfg = BackendConfig(cfg_path)
            sess = build_streaming_asr_session(
                cfg,
                model="gemini-transcribe-live-1",
                language_hints=["en", "zh", "ja", "fr", "de"],
            )
            self.assertEqual(sess._model, "gemini-transcribe-live-1")
            self.assertEqual(len(sess._language_hints), 4)


class GeminiLiveDuplexAndFallbackAsyncTests(unittest.IsolatedAsyncioTestCase):
    def _make_service(self) -> RealtimeVoiceService:
        tmp_dir = tempfile.TemporaryDirectory()
        self.addCleanup(tmp_dir.cleanup)
        cfg_path = Path(tmp_dir.name) / "config.json"
        cfg_path.write_text(
            json.dumps({"api_keys": {"google_api_key": "test-key", "vercel_api_key": "v-key"}}),
            encoding="utf-8",
        )
        return RealtimeVoiceService(BackendConfig(cfg_path))

    async def test_parent_cancellation_stops_both_transport_loops(self) -> None:
        tasks = [asyncio.create_task(asyncio.Event().wait()) for _ in range(2)]
        parent = asyncio.create_task(self._make_service()._run_duplex_tasks(*tasks))
        await asyncio.sleep(0)
        parent.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await parent
        self.assertTrue(all(task.cancelled() for task in tasks))

    async def test_duplex_rejects_agent_platform_and_live_avatar(self) -> None:
        service = self._make_service()
        ws = FakeWebSocket()
        with self.assertRaisesRegex(ValueError, "Live Interactions API"):
            await service.stream_google_session(
                ws, provider="AgentPlatform", model="gemini-live-duplex-1"
            )
        with self.assertRaisesRegex(ValueError, "Live Avatar"):
            await service.stream_google_session(
                ws, provider="Google", model="gemini-live-duplex-1", avatar_name="Ben"
            )

    async def test_google_duplex_full_session_audio_transcripts_screen_rejection_and_tools(self) -> None:
        service = self._make_service()
        # Small valid 2x2 JPEG header/footer is decoded via patched decode_screen_frame
        ws = FakeWebSocket(
            [
                {"type": "websocket.receive", "bytes": b"\x01\x00" * 320},
                {"type": "websocket.receive", "text": json.dumps({"type": "text_input", "text": "typed"})},
                {"type": "websocket.receive", "text": json.dumps({"type": "screen_frame", "data": "fakejpeg"})},
            ]
        )

        idle_dither = _make_pcm16_b64(6)
        spoken_pcm = _make_pcm16_b64(2400)
        server_events = [
            {"event_type": "interaction.connected"},
            {"event_type": "output.audio.start", "stream_id": "out_0", "mime_type": "audio/pcm;rate=24000"},
            {"event_type": "output.audio.append", "stream_id": "out_0", "data": idle_dither},
            {"event_type": "output.transcript.start", "transcript_id": "tr_u1", "source": "user"},
            {"event_type": "output.transcript.delta", "transcript_id": "tr_u1", "text": "Hello", "transcription_type": "interim"},
            {"event_type": "output.transcript.delta", "transcript_id": "tr_u1", "text": "Hello duplex!", "transcription_type": "final"},
            {"event_type": "output.transcript.stop", "transcript_id": "tr_u1"},
            {"event_type": "function_call", "call_id": "fc_1", "name": "search_web", "arguments": {"query": "Gemini Live Duplex 1"}},
            {"event_type": "output.transcript.start", "transcript_id": "tr_m1", "source": "model"},
            {"event_type": "output.transcript.delta", "transcript_id": "tr_m1", "text": "Hi ", "transcription_type": "final"},
            {"event_type": "output.audio.append", "stream_id": "out_0", "data": spoken_pcm},
            {"event_type": "output.transcript.delta", "transcript_id": "tr_m1", "text": "there!", "transcription_type": "final"},
            {"event_type": "output.transcript.stop", "transcript_id": "tr_m1"},
            {"event_type": "interaction.status_update", "interaction_id": "int_123", "status": "idle"},
        ]
        duplex_conn = FakeDuplexConnection(server_events, after_events_disconnect_ws=ws)
        duplex_ctx = FakeDuplexContext(duplex_conn)

        fake_client = MagicMock()
        fake_client.aio.interactions.create = AsyncMock(return_value=SimpleNamespace(id="int_123"))
        fake_client.aio.interactions.connect = MagicMock(return_value=duplex_ctx)
        fake_client.aio.aclose = AsyncMock()

        memory = MagicMock()
        memory._config.get_service.return_value = None
        memory._explicitly_configured = True
        memory.flush_turn = AsyncMock(return_value={})
        memory.drain = AsyncMock()

        async def fake_handle_request(request, *, send_event, on_result, **kwargs):
            await on_result({"tool_name": request.tool_name, "query": request.query, "answer": "Found docs", "sources": [], "source_count": 1, "elapsed_ms": 12})

        tools = MagicMock()
        tools.has_seen_provider_call.return_value = False
        tools.reserve_tool_call_id.return_value = "tool_turn_1"
        tools.has_active_task = False
        tools.handle_request = AsyncMock(side_effect=fake_handle_request)
        tools.drain = AsyncMock()

        with patch("services.realtime_google_provider.genai.Client", return_value=fake_client), \
             patch("services.realtime_google_duplex_provider.decode_screen_frame", return_value=b"\xff\xd8\xff\xd9"), \
             patch.object(service, "_create_voice_session_recorder", new=AsyncMock(return_value=None)), \
             patch("services.realtime_google_provider.RealtimeMemorySession", return_value=memory), \
             patch("services.realtime_google_provider.VoiceAgentToolSession", return_value=tools):
            await service.stream_google_session(
                ws, provider="Google", model="gemini-live-duplex-1", voice="Kore", accent="en-US"
            )

        # Verify create(store=False) & clean cancel() on teardown
        create_kwargs = fake_client.aio.interactions.create.await_args.kwargs
        self.assertEqual(create_kwargs["model"], "gemini-live-duplex-1")
        self.assertIs(create_kwargs["store"], False)
        self.assertEqual(create_kwargs["generation_config"]["speech_config"], [{"voice": "Kore"}])
        self.assertIn("General American", create_kwargs["system_instruction"])
        self.assertTrue(duplex_conn.cancelled)
        self.assertTrue(duplex_ctx.exited)

        # Verify client -> server wire payloads (audio append, video append, function_result)
        sent_types = [p.get("event_type") for p in duplex_conn.sent if isinstance(p, dict)]
        self.assertIn("input.audio.append", sent_types)
        self.assertIn("input.video.append", sent_types)
        self.assertIn("function_result", sent_types)
        fn_res = next(p for p in duplex_conn.sent if p.get("event_type") == "function_result")
        self.assertEqual(fn_res["call_id"], "fc_1")
        self.assertFalse(fn_res["is_error"])

        # Verify server -> client events (session_open, input_rejected for text, interim+final user_transcript, assistant_text, speech-gated assistant_audio, turn_complete)
        event_types = [e["type"] for e in ws.sent_json]
        self.assertIn("session_open", event_types)
        self.assertIn("input_rejected", event_types)
        rejected = next(e for e in ws.sent_json if e["type"] == "input_rejected")
        self.assertEqual(rejected["input_type"], "text")

        user_events = [e for e in ws.sent_json if e["type"] == "user_transcript"]
        self.assertTrue(any(e.get("interim") is True and e["text"] == "Hello" for e in user_events))
        self.assertTrue(any(not e.get("interim") and e["text"] == "Hello duplex!" for e in user_events))

        assistant_texts = "".join(e["text"] for e in ws.sent_json if e["type"] == "assistant_text")
        self.assertEqual(assistant_texts, "Hi there!")

        audio_events = [e for e in ws.sent_json if e["type"] == "assistant_audio"]
        # Spoken chunk (+ pre-roll dither) emitted, not unbounded idle frames
        self.assertGreaterEqual(len(audio_events), 1)
        self.assertIn(spoken_pcm, [e["audio"] for e in audio_events])
        self.assertIn("turn_complete", event_types)

    async def test_google_duplex_handles_reconnection_and_interruption(self) -> None:
        service = self._make_service()
        ws = FakeWebSocket()

        conn_1 = FakeDuplexConnection(
            [
                {"event_type": "output.transcript.start", "transcript_id": "tr_m", "source": "model"},
                {"event_type": "output.audio.append", "data": _make_pcm16_b64(2000)},
                {"event_type": "output.interrupted"},
                {"event_type": "output.transcript.delta", "transcript_id": "tr_m", "text": "stale"},
                {"event_type": "interaction.requires_reconnection"},
            ]
        )
        conn_2 = FakeDuplexConnection(
            [
                {"event_type": "output.transcript.start", "transcript_id": "tr_m2", "source": "model"},
                {"event_type": "output.transcript.delta", "transcript_id": "tr_m2", "text": "Resumed!", "transcription_type": "final"},
                {"event_type": "output.transcript.stop", "transcript_id": "tr_m2"},
            ],
            after_events_disconnect_ws=ws,
        )
        ctx_1 = FakeDuplexContext(conn_1)
        ctx_2 = FakeDuplexContext(conn_2)

        fake_client = MagicMock()
        fake_client.aio.interactions.create = AsyncMock(return_value=SimpleNamespace(id="int_reconnect"))
        fake_client.aio.interactions.connect = MagicMock(side_effect=[ctx_1, ctx_2])
        fake_client.aio.aclose = AsyncMock()

        memory = MagicMock()
        memory._config.get_service.return_value = None
        memory._explicitly_configured = True
        memory.flush_turn = AsyncMock(return_value={})
        memory.drain = AsyncMock()
        tools = MagicMock()
        tools.has_active_task = False
        tools.cancel_active = AsyncMock()
        tools.cancel = AsyncMock()
        tools.drain = AsyncMock()

        with patch("services.realtime_google_provider.genai.Client", return_value=fake_client), \
             patch.object(service, "_create_voice_session_recorder", new=AsyncMock(return_value=None)), \
             patch("services.realtime_google_provider.RealtimeMemorySession", return_value=memory), \
             patch("services.realtime_google_provider.VoiceAgentToolSession", return_value=tools):
            await service.stream_google_session(ws, provider="Google", model="gemini-live-duplex-1")

        self.assertEqual(fake_client.aio.interactions.connect.call_count, 2)
        self.assertTrue(ctx_1.exited)
        self.assertTrue(ctx_2.exited)
        event_types = [e["type"] for e in ws.sent_json]
        self.assertIn("interruption_pending", event_types)
        self.assertIn("interrupted", event_types)
        self.assertLess(event_types.index("interrupted"), event_types.index("assistant_text"))
        texts = "".join(e["text"] for e in ws.sent_json if e["type"] == "assistant_text")
        self.assertEqual(texts, "Resumed!")

    async def test_agent_platform_falls_back_to_gemini_3_8_live_when_publisher_model_not_found(self) -> None:
        service = self._make_service()
        ws = FakeWebSocket([{"type": "websocket.disconnect"}])

        class FakeBidiSession:
            async def receive(self):
                await asyncio.Event().wait()
                if False:
                    yield None

        attempted_models: list[str] = []

        def fake_live_connect(*, model: str, config: Any):
            attempted_models.append(model)
            cm = MagicMock()
            if model == "gemini-live-1":
                cm.__aenter__ = AsyncMock(
                    side_effect=RuntimeError("1008 None. Publisher model `projects/p/locations/us-central1/publishers/google/models/gemini-live-1` was not found")
                )
            else:
                cm.__aenter__ = AsyncMock(return_value=FakeBidiSession())
            cm.__aexit__ = AsyncMock(return_value=False)
            return cm

        fake_client = MagicMock()
        fake_client.aio.live.connect.side_effect = fake_live_connect
        fake_client.aio.aclose = AsyncMock()

        memory = MagicMock()
        memory._config.get_service.return_value = None
        memory._explicitly_configured = True
        memory.flush_turn = AsyncMock(return_value={})
        memory.drain = AsyncMock()
        tools = MagicMock()
        tools.drain = AsyncMock()

        with patch.object(service, "_resolve_google_settings", return_value={
            "model": "gemini-live-1", "provider": "AgentPlatform", "api_key": "", "base_url": "", "sa_file": "sa.json", "project_id": "p", "location": "us-central1",
        }), patch("services.realtime_google_provider.resolve_agent_platform_service_account_file", return_value="sa.json"), \
             patch.object(service, "_create_agent_platform_client", return_value=(fake_client, "p", "us-central1")), \
             patch.object(service, "_create_voice_session_recorder", new=AsyncMock(return_value=None)), \
             patch("services.realtime_google_provider.RealtimeMemorySession", return_value=memory), \
             patch("services.realtime_google_provider.VoiceAgentToolSession", return_value=tools):
            await service.stream_google_session(ws, provider="AgentPlatform", model="gemini-live-1")

        self.assertEqual(attempted_models, ["gemini-live-1", GEMINI_3_8_LIVE_MODEL])
        opened = next(e for e in ws.sent_json if e["type"] == "session_open")
        self.assertEqual(opened["model"], GEMINI_3_8_LIVE_MODEL)

    async def test_vercel_duplex_uses_16khz_gates_audio_chunks_and_coalesces_user_transcripts(self) -> None:
        service = self._make_service()
        ws = FakeWebSocket(
            [
                {"type": "websocket.receive", "bytes": b"\x02\x00" * 160},
                {"type": "websocket.receive", "text": json.dumps({"type": "text_input", "text": "no discrete text"})},
            ]
        )

        idle_b64 = _make_pcm16_b64(4)
        speech_b64 = _make_pcm16_b64(2200)
        upstream_frames = [
            json.dumps({"type": "session-created", "sessionId": "s_dup"}),
            json.dumps({"type": "audio-chunk", "delta": _make_pcm16_b64(3000)}),
            json.dumps({"type": "custom", "rawType": "output.interrupted"}),
            json.dumps({"type": "audio-chunk", "delta": idle_b64}),
            json.dumps({"type": "input-transcription-completed", "transcript": "What is", "raw": {"event_type": "output.transcript.delta", "transcript_id": "tr_0"}}),
            json.dumps({"type": "input-transcription-completed", "transcript": "What is 2+2?", "raw": {"event_type": "output.transcript.delta", "transcript_id": "tr_0"}}),
            json.dumps({"type": "custom", "rawType": "output.transcript.stop", "raw": {"event_type": "output.transcript.stop", "transcript_id": "tr_0"}}),
            json.dumps({"type": "custom", "rawType": "output.transcript.start", "raw": {"event_type": "output.transcript.start", "transcript_id": "tr_1", "source": "model"}}),
            json.dumps({"type": "audio-transcript-delta", "delta": "Four!"}),
            json.dumps({"type": "audio-chunk", "delta": speech_b64}),
            json.dumps({"type": "custom", "rawType": "output.transcript.stop", "raw": {"event_type": "output.transcript.stop", "transcript_id": "tr_1"}}),
            json.dumps({"type": "response-done", "status": "completed"}),
        ]

        class FakeVercelWS:
            def __init__(self) -> None:
                self.sent: list[dict[str, Any]] = []

            async def __aenter__(self) -> "FakeVercelWS":
                return self

            async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> bool:
                return False

            async def send(self, raw: str) -> None:
                self.sent.append(json.loads(raw))

            def __aiter__(self):
                return self._iter()

            async def _iter(self):
                for frame in upstream_frames:
                    await asyncio.sleep(0)
                    yield frame
                await asyncio.sleep(0.02)
                ws.push({"type": "websocket.disconnect"})
                await asyncio.Event().wait()

        fake_vws = FakeVercelWS()
        memory = MagicMock()
        memory.flush_turn = AsyncMock(return_value={})
        memory.drain = AsyncMock()

        with patch.object(service, "_mint_vercel_client_secret", new=AsyncMock(return_value="vcst_tok")), \
             patch("services.realtime_vercel_provider.websockets.connect", return_value=fake_vws), \
             patch.object(service, "_create_voice_session_recorder", new=AsyncMock(return_value=None)), \
             patch("services.realtime_vercel_provider.RealtimeMemorySession", return_value=memory):
            await service.stream_vercel_session(ws, model="google/gemini-live-duplex-1", voice="Puck")

        session_update = next(m for m in fake_vws.sent if m.get("type") == "session-update")
        self.assertEqual(session_update["config"]["inputAudioFormat"]["rate"], 16000)
        self.assertNotIn("turnDetection", session_update["config"])
        # No discrete conversation-item-create or response-create sent on Duplex
        self.assertFalse(any(m.get("type") in {"conversation-item-create", "response-create"} for m in fake_vws.sent))

        # Audio bytes sent at 16 kHz (320 bytes unchanged, NOT upsampled to 480 bytes)
        first_audio = next(m for m in fake_vws.sent if m.get("type") == "input-audio-append")
        self.assertEqual(len(base64.b64decode(first_audio["audio"])), 320)

        # User transcript coalesced: 2 interim updates + exactly 1 final commit
        user_events = [e for e in ws.sent_json if e["type"] == "user_transcript"]
        final_user_events = [e for e in user_events if not e.get("interim")]
        self.assertEqual(len(final_user_events), 1)
        self.assertEqual(final_user_events[0]["text"], "What is 2+2?")
        memory.note_user_transcript.assert_called_once_with("What is 2+2?")

        # Text input rejected gracefully; speech audio chunk emitted
        self.assertTrue(any(e["type"] == "input_rejected" and e["input_type"] == "text" for e in ws.sent_json))
        audio_out = [e["audio"] for e in ws.sent_json if e["type"] == "assistant_audio"]
        self.assertIn("interrupted", [e["type"] for e in ws.sent_json])
        self.assertIn(speech_b64, audio_out)
        self.assertFalse(any(m.get("type") == "response-cancel" for m in fake_vws.sent))

    async def test_transcription_service_routes_gemini_transcribe_1_explicit_model(self) -> None:
        with tempfile.TemporaryDirectory() as tmp_dir:
            audio_file = Path(tmp_dir) / "sample.wav"
            audio_file.write_bytes(b"RIFF0000WAVEfmt ")
            cfg_path = Path(tmp_dir) / "config.json"
            cfg_path.write_text(json.dumps({"api_keys": {"google_api_key": "gkey"}}), encoding="utf-8")
            svc = TranscriptionService(config=BackendConfig(cfg_path))
            svc._transcribe_with_google_gemini = AsyncMock(
                return_value={"text": "Transcribed v1", "duration_seconds": 1.5, "words": None}
            )
            with patch.object(svc, "_validate_file", return_value=None):
                res = await svc.transcribe_file(str(audio_file), provider=GEMINI_TRANSCRIBE_1_MODEL)
            self.assertEqual(res["provider"], "google")
            self.assertEqual(res["text"], "Transcribed v1")
            self.assertEqual(
                svc._transcribe_with_google_gemini.await_args.kwargs["model"],
                "gemini-transcribe-1",
            )


if __name__ == "__main__":
    unittest.main()
