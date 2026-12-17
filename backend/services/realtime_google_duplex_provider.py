"""Google Gemini Live Duplex 1 (v1beta Live Interactions API) provider mixin.

Gemini Live Duplex 1 (``gemini-live-duplex-1``) runs on the Live Interactions
WebSocket protocol (``POST /v1beta/interactions`` with ``store=False`` followed
by ``wss://generativelanguage.googleapis.com/v1beta/interactions/live``), rather
than the turn-based ``BidiGenerateContent`` endpoint.

Key protocol semantics handled here:
- Continuous full-duplex timeline: 16 kHz PCM16 audio input + 1 FPS JPEG video
  input (``input.audio.append`` / ``input.video.append``) and continuous 24 kHz
  PCM16 output (``output.audio.append``).
- Idle keepalive: streams 100 ms zero-PCM chunks when no client mic audio is
  arriving so a muted microphone does not hit the 60-second idle session limit.
- Speech gating (``DuplexAudioSpeechGate``): filters continuous zero/dither PCM
  frames emitted while the model is silently listening, while preserving a
  1-frame (40 ms) pre-roll and an 8-frame (320 ms) hangover tail for natural
  speech onsets, inter-word pauses, and overlapping backchannels.
- Incremental user/model transcripts via ``output.transcript.{start,delta,stop}``
  with ``source="user" | "model"`` and ``transcription_type="interim" | "final"``.
- Native barge-in via ``output.interrupted`` and asynchronous background tool
  calls via ``function_call`` -> ``function_result``.
- Planned server drain reconnection via ``interaction.requires_reconnection``.
"""
from __future__ import annotations

import asyncio
import base64
from collections import deque
import json
import logging
import time
from typing import Any

from fastapi import WebSocket, WebSocketDisconnect

from .interruption_classifier import (
    InterruptionClassifier,
    InterruptionDecisionCoordinator,
    InterruptionIntent,
)
from .live_screen_input import decode_screen_frame
from .realtime_constants import (
    DEFAULT_GOOGLE_REALTIME_VOICE,
    GEMINI_LIVE_DUPLEX_1_MODEL,
    GOOGLE_REALTIME_VOICES,
    _audio_energy_qwen,
    _merge_streaming_text,
)
from .realtime_memory_session import RealtimeMemorySession
from .realtime_session_recorder import VoiceAgentSessionRecorder
from .realtime_tool_protocol import (
    RealtimeToolCall,
    google_interactions_tool_declarations,
    tool_call_to_request,
    tool_error_payload,
    tool_result_payload,
)
from .voice_agent_tools import VoiceAgentToolSession

logger = logging.getLogger(__name__)

# Duplex 1 emits 40 ms 24 kHz PCM16 frames (1920 bytes). Idle SynthID/codec
# dither sits at mean(|sample|) <= ~20, whereas whispered/normal speech starts
# well above 100. A threshold of 45 cleanly separates idle dither from speech.
DUPLEX_SPEECH_ENERGY_THRESHOLD = 45.0
DUPLEX_TRANSCRIPT_ACTIVE_ENERGY_FLOOR = 22.0
DUPLEX_PREROLL_FRAMES = 1
DUPLEX_HANGOVER_FRAMES = 8  # 8 * 40ms = 320ms tail across inter-word pauses

# 100 ms of 16 kHz 16-bit mono zero-PCM keepalive (1600 samples = 3200 bytes).
DUPLEX_KEEPALIVE_INTERVAL_S = 0.20
DUPLEX_KEEPALIVE_IDLE_THRESHOLD_S = 0.25
DUPLEX_KEEPALIVE_PCM_B64 = base64.b64encode(b"\x00" * 3200).decode("ascii")

DUPLEX_DISCRETE_INPUT_REJECTED_MESSAGE = (
    "Gemini Live Duplex 1 runs on a continuous full-duplex audio/video stream "
    "and does not support discrete mid-session text or static file turns. "
    "Speak directly or share your screen. / "
    "Gemini Live Duplex 1 采用连续全双工音视频流，不支持中途发送离散文本或静态文件，"
    "请直接开口说话或开启屏幕共享。"
)


def _duplex_field(obj: Any, key: str, default: Any = None) -> Any:
    """Read *key* from either a Pydantic ServerEvent model or a raw dict."""
    if isinstance(obj, dict):
        val = obj.get(key, default)
        return default if val is None else val
    val = getattr(obj, key, default)
    return default if val is None else val


class DuplexAudioSpeechGate:
    """Filter continuous full-duplex zero/dither frames while preserving speech.

    Shared between direct Google Live Interactions (``output.audio.append``)
    and Vercel AI Gateway (``audio-chunk`` for ``google/gemini-live-duplex-1``).
    """

    def __init__(
        self,
        *,
        energy_threshold: float = DUPLEX_SPEECH_ENERGY_THRESHOLD,
        transcript_energy_floor: float = DUPLEX_TRANSCRIPT_ACTIVE_ENERGY_FLOOR,
        preroll_frames: int = DUPLEX_PREROLL_FRAMES,
        hangover_frames: int = DUPLEX_HANGOVER_FRAMES,
    ) -> None:
        self._energy_threshold = energy_threshold
        self._transcript_energy_floor = transcript_energy_floor
        self._preroll: deque[str] = deque(maxlen=max(0, preroll_frames))
        self._hangover_max = max(0, hangover_frames)
        self._hangover_remaining = 0
        self._speaking = False
        self._model_transcript_active = False

    @property
    def is_speaking(self) -> bool:
        return self._speaking

    def set_model_transcript_active(self, active: bool) -> None:
        self._model_transcript_active = bool(active)
        if not active and self._hangover_remaining == 0:
            self._speaking = False

    def reset(self) -> None:
        self._preroll.clear()
        self._hangover_remaining = 0
        self._speaking = False
        self._model_transcript_active = False

    def process_base64_pcm(self, audio_b64: str) -> list[str]:
        """Return 0, 1, or 2 (pre-roll + current) base64 PCM chunks to emit."""
        if not audio_b64:
            return []
        try:
            pcm_bytes = base64.b64decode(audio_b64, validate=True)
        except Exception:
            return []
        if not pcm_bytes or len(pcm_bytes) % 2:
            return []

        energy = _audio_energy_qwen(pcm_bytes)
        threshold = (
            self._transcript_energy_floor
            if self._model_transcript_active
            else self._energy_threshold
        )
        above = energy >= threshold

        if above:
            out: list[str] = []
            if not self._speaking and self._preroll:
                out.extend(self._preroll)
                self._preroll.clear()
            self._speaking = True
            self._hangover_remaining = self._hangover_max
            out.append(audio_b64)
            return out

        if self._speaking and self._hangover_remaining > 0:
            self._hangover_remaining -= 1
            if self._hangover_remaining == 0 and not self._model_transcript_active:
                self._speaking = False
            return [audio_b64]

        self._speaking = False
        self._preroll.append(audio_b64)
        return []


class GoogleDuplexRealtimeMixin:
    """Live Interactions API (``gemini-live-duplex-1``) methods for GoogleRealtimeMixin."""

    @classmethod
    def _build_google_duplex_create_kwargs(
        cls,
        *,
        voice: str = DEFAULT_GOOGLE_REALTIME_VOICE,
        instructions: str | None = None,
        thinking_level: str = "low",
    ) -> dict[str, Any]:
        voice_lookup = {v.lower(): v for v in GOOGLE_REALTIME_VOICES}
        safe_voice = voice_lookup.get(
            (voice or "").strip().lower(), DEFAULT_GOOGLE_REALTIME_VOICE
        )
        system_inst = instructions or cls._build_realtime_instructions()
        level = (thinking_level or "low").strip().lower()
        if level not in {"low", "medium", "high"}:
            level = "low"

        return {
            "model": GEMINI_LIVE_DUPLEX_1_MODEL,
            "store": False,
            "response_modalities": ["audio"],
            "system_instruction": system_inst,
            "generation_config": {
                "speech_config": [{"voice": safe_voice}],
                "thinking_level": level,
            },
            "tools": google_interactions_tool_declarations(include_google_search=True),
        }

    async def _send_google_duplex_tool_result(
        self,
        websocket: WebSocket,
        conn_holder: dict[str, Any],
        *,
        provider_call_id: str,
        tool_name: str,
        response_payload: dict[str, Any],
        result: dict[str, Any] | None = None,
        conversation_turn_id: str = "",
        tool_call_id: str = "",
        recorder: VoiceAgentSessionRecorder | None = None,
    ) -> None:
        conn = conn_holder.get("conn")
        if conn is None:
            raise RuntimeError("Google Live Duplex connection is not active.")
        is_error = not bool(response_payload.get("ok"))
        await conn.send(
            {
                "event_type": "function_result",
                "call_id": provider_call_id,
                "name": tool_name,
                "is_error": is_error,
                "result": response_payload,
            }
        )
        res = result or {}
        payload = {
            "provider": "Google",
            "provider_call_id": provider_call_id,
            "tool_name": tool_name,
            "query": str(res.get("query", "")),
            "turn_id": conversation_turn_id,
            "tool_call_id": tool_call_id,
            "route": "native",
            "source_count": int(res.get("source_count", 0) or 0),
            "sources": res.get("sources") or [],
            "elapsed_ms": int(res.get("elapsed_ms", 0) or 0),
            "status": "failed" if is_error else "completed",
        }
        if recorder is not None:
            await recorder.record_tool_event("tool_result_delivered", payload)
        await self._send_event(websocket, "tool_result_delivered", **payload)

    async def _google_duplex_keepalive_loop(
        self,
        conn_holder: dict[str, Any],
        state: dict[str, Any],
    ) -> None:
        """Stream zero-PCM frames during mic lulls so Duplex 1 does not idle-timeout."""
        try:
            while not state.get("closed"):
                await asyncio.sleep(DUPLEX_KEEPALIVE_INTERVAL_S)
                if state.get("closed"):
                    break
                conn = conn_holder.get("conn")
                if conn is None:
                    continue
                idle_for = time.monotonic() - float(state.get("last_audio_sent_at", 0.0))
                if idle_for >= DUPLEX_KEEPALIVE_IDLE_THRESHOLD_S:
                    try:
                        await conn.send(
                            {
                                "event_type": "input.audio.append",
                                "data": DUPLEX_KEEPALIVE_PCM_B64,
                            }
                        )
                    except Exception:
                        # Connection drain/reconnect or close handled by main loops.
                        pass
        except asyncio.CancelledError:
            return

    async def _client_to_google_duplex_loop(
        self,
        websocket: WebSocket,
        conn_holder: dict[str, Any],
        state: dict[str, Any],
        memory_session: RealtimeMemorySession,
        tool_session: VoiceAgentToolSession,
        recorder: VoiceAgentSessionRecorder | None = None,
        interruption: InterruptionDecisionCoordinator | None = None,
    ) -> None:
        interruption = interruption or InterruptionDecisionCoordinator()
        last_screen_frame_at: float | None = None

        while True:
            message = await websocket.receive()
            message_type = message.get("type")
            if message_type == "websocket.disconnect":
                state["closed"] = True
                break

            text_data = message.get("text")
            if text_data:
                try:
                    payload = json.loads(text_data)
                    if not isinstance(payload, dict):
                        raise ValueError("Expected an object")
                except Exception:
                    await self._send_event(websocket, "error", message="无效的实时语音消息。")
                    continue

                command_type = str(payload.get("type", "")).strip()
                if command_type == "screen_share_stopped":
                    continue
                if command_type == "screen_frame":
                    now = time.monotonic()
                    if last_screen_frame_at is not None and now - last_screen_frame_at < 1.0:
                        continue
                    try:
                        frame = decode_screen_frame(payload)
                    except ValueError as exc:
                        await self._send_event(
                            websocket, "input_rejected", input_type="screen", message=str(exc)
                        )
                        continue
                    conn = conn_holder.get("conn")
                    if conn is not None:
                        await conn.send(
                            {
                                "event_type": "input.video.append",
                                "data": base64.b64encode(frame).decode("ascii"),
                                "mime_type": "image/jpeg",
                            }
                        )
                        last_screen_frame_at = now
                    continue

                if command_type in {"text_input", "media_input"}:
                    input_kind = "text" if command_type == "text_input" else "image"
                    await self._send_event(
                        websocket,
                        "input_rejected",
                        input_type=input_kind,
                        message=DUPLEX_DISCRETE_INPUT_REJECTED_MESSAGE,
                    )
                    continue

                if command_type == "speech_activity_started":
                    # Native full-duplex timeline owns overlap and barge-in detection.
                    continue

                result = await self._handle_common_client_command(
                    command_type,
                    payload,
                    websocket=websocket,
                    memory_session=memory_session,
                    tool_session=tool_session,
                    recorder=recorder,
                    interruption=interruption,
                    provider="Google",
                    record_memory=True,
                    finalize_on_timeout=True,
                )
                if result == "stop":
                    state["closed"] = True
                    break
                continue

            audio_bytes = message.get("bytes")
            if audio_bytes:
                conn = conn_holder.get("conn")
                if conn is not None:
                    state["last_audio_sent_at"] = time.monotonic()
                    await conn.send(
                        {
                            "event_type": "input.audio.append",
                            "data": base64.b64encode(audio_bytes).decode("ascii"),
                        }
                    )

    async def _google_duplex_to_client_loop(
        self,
        websocket: WebSocket,
        client: Any,
        interaction_id: str,
        conn_holder: dict[str, Any],
        state: dict[str, Any],
        memory_session: RealtimeMemorySession,
        tool_session: VoiceAgentToolSession,
        recorder: VoiceAgentSessionRecorder | None = None,
        interruption: InterruptionDecisionCoordinator | None = None,
    ) -> None:
        interruption = interruption or InterruptionDecisionCoordinator()
        speech_gate = DuplexAudioSpeechGate()
        send_tool_event = self._tool_event_sender(websocket, recorder)
        gated_tool_turn_id = ""
        active_model_transcripts: set[str] = set()
        transcripts: dict[str, dict[str, str]] = {}
        published_model_text: dict[str, str] = {}
        interaction_status = "idle"
        has_open_model_turn = False

        async def finalize_model_utterance_if_ready() -> None:
            nonlocal has_open_model_turn
            if not has_open_model_turn:
                return
            if active_model_transcripts or gated_tool_turn_id or tool_session.has_active_task:
                return
            has_open_model_turn = False
            speech_gate.set_model_transcript_active(False)
            if interruption.defer_terminal({"type": "turn_complete", "provider": "Google"}):
                return
            memory_result = await memory_session.flush_turn()
            await self._send_memory_write(websocket, memory_session, memory_result)
            completed_turn_id = ""
            if recorder is not None:
                completed_turn_id = await recorder.complete_turn(memory_result)
            await self._send_event(
                websocket,
                "turn_complete",
                turn_id=completed_turn_id,
                interrupted=False,
            )

        while not state.get("closed"):
            conn = conn_holder.get("conn")
            if conn is None:
                break
            reconnect_requested = False

            async for event in conn.receive():
                event_type = str(_duplex_field(event, "event_type", "")).strip()
                if not event_type:
                    continue

                if event_type == "interaction.requires_reconnection":
                    reconnect_requested = True
                    logger.info("google_duplex_reconnection_requested: id=%s", interaction_id)
                    continue

                if event_type in {"interaction.created", "interaction.connected", "media.active", "media.standby"}:
                    continue

                if event_type in {"interaction.completed", "interaction.cancelled", "interaction.canceled"}:
                    state["closed"] = True
                    break

                if event_type == "error":
                    err_obj = _duplex_field(event, "error", {})
                    err_msg = (
                        str(_duplex_field(err_obj, "message", "") or _duplex_field(err_obj, "code", "")).strip()
                        or "Unknown Gemini Live Duplex error"
                    )
                    await self._send_event(
                        websocket,
                        "error",
                        provider="Google",
                        message=f"Gemini Live Duplex 错误: {err_msg}",
                    )
                    continue

                if event_type == "output.interrupted":
                    speech_gate.reset()
                    for tr_id in active_model_transcripts:
                        transcripts.pop(tr_id, None)
                        published_model_text.pop(tr_id, None)
                    active_model_transcripts.clear()
                    has_open_model_turn = False
                    gated_tool_turn_id = ""
                    await self._begin_interruption(
                        websocket,
                        interruption,
                        provider="Google",
                        provider_event_type="output.interrupted",
                        recorder=recorder,
                        tool_session=tool_session,
                    )
                    await self._decide_interruption(
                        websocket,
                        interruption,
                        "",
                        memory_session=memory_session,
                        tool_session=tool_session,
                        recorder=recorder,
                        provider_interrupted=True,
                    )
                    continue

                if event_type == "output.audio.start":
                    continue

                if event_type == "output.audio.stop":
                    speech_gate.reset()
                    await finalize_model_utterance_if_ready()
                    continue

                if event_type == "output.audio.append":
                    audio_b64 = str(_duplex_field(event, "data", "")).strip()
                    if not audio_b64 or gated_tool_turn_id:
                        continue
                    for gated_b64 in speech_gate.process_base64_pcm(audio_b64):
                        has_open_model_turn = True
                        await self._emit_assistant_output(
                            websocket,
                            interruption,
                            {
                                "type": "assistant_audio",
                                "audio": gated_b64,
                                "encoding": "pcm_s16le",
                                "sample_rate": 24000,
                            },
                            memory_session=memory_session,
                            recorder=recorder,
                            record_memory=True,
                        )
                    continue

                if event_type == "output.transcript.start":
                    tr_id = str(_duplex_field(event, "transcript_id", "")).strip() or "_default"
                    source = str(_duplex_field(event, "source", "")).strip().lower() or "model"
                    transcripts[tr_id] = {"source": source, "committed": "", "interim": ""}
                    if source == "model":
                        active_model_transcripts.add(tr_id)
                        published_model_text[tr_id] = ""
                        speech_gate.set_model_transcript_active(True)
                        has_open_model_turn = True
                    continue

                if event_type == "output.transcript.delta":
                    tr_id = str(_duplex_field(event, "transcript_id", "")).strip() or "_default"
                    entry = transcripts.get(tr_id)
                    if entry is None:
                        # A late delta after interruption must not revive a canceled turn.
                        continue
                    raw_text = _duplex_field(event, "text", None)
                    tr_type = str(_duplex_field(event, "transcription_type", "final") or "final").strip().lower()
                    delta_str = "" if raw_text is None else str(raw_text)

                    if tr_type == "interim":
                        entry["interim"] = delta_str
                    else:
                        entry["committed"] += delta_str
                        entry["interim"] = ""

                    full_text = f"{entry['committed']}{entry['interim']}"
                    source = entry["source"]

                    if source == "user":
                        cleaned = full_text.strip()
                        if (
                            cleaned
                            and InterruptionClassifier.classify_interruption(cleaned)
                            != InterruptionIntent.NOISE_OR_SILENCE
                        ):
                            await self._send_event(
                                websocket,
                                "user_transcript",
                                text=cleaned,
                                turn_id="",
                                interim=True,
                                cumulative=True,
                            )
                    else:
                        # Emit only committed (or monotonic novel) model text deltas so
                        # retractable interim hypotheses never corrupt assistant_text.
                        target_text = entry["committed"] if tr_type != "interim" else ""
                        if target_text and not gated_tool_turn_id:
                            prev_pub = published_model_text.get(tr_id, "")
                            if target_text.startswith(prev_pub):
                                novel = target_text[len(prev_pub):]
                                published_model_text[tr_id] = target_text
                            else:
                                merged, novel = _merge_streaming_text(prev_pub, target_text)
                                published_model_text[tr_id] = merged
                            if novel:
                                has_open_model_turn = True
                                await self._emit_assistant_output(
                                    websocket,
                                    interruption,
                                    {"type": "assistant_text", "text": novel},
                                    memory_session=memory_session,
                                    recorder=recorder,
                                    record_memory=True,
                                )
                    continue

                if event_type == "output.transcript.stop":
                    tr_id = str(_duplex_field(event, "transcript_id", "")).strip() or "_default"
                    entry = transcripts.pop(tr_id, None)
                    published_model_text.pop(tr_id, None)
                    if entry is not None and entry.get("source") == "user":
                        user_text = f"{entry.get('committed', '')}{entry.get('interim', '')}".strip()
                        if (
                            user_text
                            and InterruptionClassifier.classify_interruption(user_text)
                            != InterruptionIntent.NOISE_OR_SILENCE
                        ):
                            memory_session.note_user_transcript(user_text)
                            voice_turn_id = ""
                            if recorder is not None:
                                voice_turn_id = await recorder.note_user_transcript(user_text)
                            await self._send_event(
                                websocket,
                                "user_transcript",
                                text=user_text,
                                turn_id=voice_turn_id,
                            )
                            # Duplex accepts context at setup only. Keep the turn
                            # for memory writes without injecting a text turn.
                    else:
                        active_model_transcripts.discard(tr_id)
                        if not active_model_transcripts:
                            speech_gate.set_model_transcript_active(False)
                            if interaction_status != "in_progress":
                                await finalize_model_utterance_if_ready()
                    continue

                if event_type == "interaction.status_update":
                    interaction_status = str(_duplex_field(event, "status", "")).strip().lower()
                    if interaction_status == "idle":
                        await finalize_model_utterance_if_ready()
                    continue

                if event_type == "function_call":
                    provider_call_id = str(_duplex_field(event, "call_id", "")).strip()
                    tool_name = str(_duplex_field(event, "name", "")).strip()
                    raw_arguments = _duplex_field(event, "arguments", {}) or {}
                    logger.info(
                        "[REALTIME-TOOL-CALL] Gemini Live Duplex fired tool '%s' (call_id=%s)",
                        tool_name,
                        provider_call_id,
                    )
                    if not provider_call_id:
                        await self._send_event(
                            websocket,
                            "error",
                            provider="Google",
                            message="Gemini Live Duplex 返回了缺少 call_id 的工具请求，已拒绝执行。",
                        )
                        continue
                    if tool_session.has_seen_provider_call(provider_call_id):
                        continue

                    conversation_turn_id = recorder.current_turn_id if recorder is not None else ""
                    tool_turn_id = tool_session.reserve_tool_call_id()
                    try:
                        native_call = RealtimeToolCall(
                            provider="Google",
                            provider_call_id=provider_call_id,
                            tool_name=tool_name,
                            arguments=raw_arguments,
                        )
                        request = tool_call_to_request(native_call)
                    except Exception as exc:
                        tool_session.mark_provider_call_seen(provider_call_id)
                        await self._send_google_duplex_tool_result(
                            websocket,
                            conn_holder,
                            provider_call_id=provider_call_id,
                            tool_name=tool_name or "unknown_tool",
                            response_payload=tool_error_payload(str(exc)),
                            conversation_turn_id=conversation_turn_id,
                            tool_call_id=tool_turn_id,
                            recorder=recorder,
                        )
                        continue

                    async def on_duplex_tool_result(
                        result: dict[str, Any],
                        *,
                        call_id: str = provider_call_id,
                        name: str = tool_name,
                        canonical_turn_id: str = conversation_turn_id,
                        local_tool_call_id: str = tool_turn_id,
                    ) -> None:
                        nonlocal gated_tool_turn_id
                        gated_tool_turn_id = ""
                        await self._send_google_duplex_tool_result(
                            websocket,
                            conn_holder,
                            provider_call_id=call_id,
                            tool_name=name,
                            response_payload=tool_result_payload(result),
                            result=result,
                            conversation_turn_id=canonical_turn_id,
                            tool_call_id=local_tool_call_id,
                            recorder=recorder,
                        )

                    async def on_duplex_tool_error(
                        message: str,
                        *,
                        call_id: str = provider_call_id,
                        name: str = tool_name,
                        canonical_turn_id: str = conversation_turn_id,
                        local_tool_call_id: str = tool_turn_id,
                    ) -> None:
                        nonlocal gated_tool_turn_id
                        gated_tool_turn_id = ""
                        await self._send_google_duplex_tool_result(
                            websocket,
                            conn_holder,
                            provider_call_id=call_id,
                            tool_name=name,
                            response_payload=tool_error_payload(message),
                            conversation_turn_id=canonical_turn_id,
                            tool_call_id=local_tool_call_id,
                            recorder=recorder,
                        )

                    gated_tool_turn_id = tool_turn_id
                    await self._send_response_gated(
                        websocket,
                        provider="Google",
                        tool_name=tool_name,
                        query=request.query,
                        turn_id=tool_turn_id,
                        recorder=recorder,
                    )
                    await tool_session.handle_request(
                        request,
                        send_event=send_tool_event,
                        on_result=on_duplex_tool_result,
                        on_error=on_duplex_tool_error,
                        provider_call_id=provider_call_id,
                        conversation_turn_id=conversation_turn_id,
                        tool_call_id=tool_turn_id,
                    )

            if reconnect_requested and not state.get("closed"):
                # Never send mic or screen frames to the drained connection.
                conn_holder["conn"] = None
                old_ctx = conn_holder.get("ctx")
                if old_ctx is not None:
                    try:
                        await old_ctx.__aexit__(None, None, None)
                    except Exception:
                        pass
                new_ctx = client.aio.interactions.connect(interaction_id, api_version="v1beta")
                new_conn = await new_ctx.__aenter__()
                conn_holder["ctx"] = new_ctx
                conn_holder["conn"] = new_conn
                logger.info("google_duplex_reconnected: id=%s", interaction_id)
                continue

            break

    async def _stream_google_duplex_session(
        self,
        websocket: WebSocket,
        *,
        client: Any,
        provider: str,
        model: str,
        voice: str,
        instructions: str,
        memory_session: RealtimeMemorySession,
        tool_session: VoiceAgentToolSession,
        recorder: VoiceAgentSessionRecorder | None,
        on_session_opened: Any = None,
    ) -> None:
        if not hasattr(client.aio, "interactions") or not hasattr(client.aio.interactions, "connect"):
            raise RuntimeError(
                "Gemini Live Duplex 1 requires google-genai >= 3.11.0 with Live Interactions support. "
                "请升级 google-genai 至 3.11.0 或更高版本。"
            )

        create_kwargs = self._build_google_duplex_create_kwargs(
            voice=voice,
            instructions=instructions,
        )
        interaction = await client.aio.interactions.create(**create_kwargs)
        interaction_id = str(getattr(interaction, "id", "") or "").strip()
        if not interaction_id:
            raise RuntimeError("Gemini Live Duplex 1 did not return an interaction ID.")

        conn_ctx = client.aio.interactions.connect(interaction_id, api_version="v1beta")
        conn = await conn_ctx.__aenter__()
        if callable(on_session_opened):
            on_session_opened()
        conn_holder: dict[str, Any] = {"ctx": conn_ctx, "conn": conn}
        state: dict[str, Any] = {
            "closed": False,
            "last_audio_sent_at": time.monotonic(),
        }
        keepalive_task: asyncio.Task[Any] | None = None

        try:
            await self._send_event(
                websocket,
                "session_open",
                provider=provider,
                model=model,
                voice=voice,
                session_id=recorder.session_id if recorder is not None else interaction_id,
                mode="realtime_chat",
                avatar_name="",
                translation_mode="",
                source_language_code="",
                target_language_code="",
                echo_target_language=False,
            )
            interruption = InterruptionDecisionCoordinator()
            keepalive_task = asyncio.create_task(
                self._google_duplex_keepalive_loop(conn_holder, state)
            )
            send_task = asyncio.create_task(
                self._client_to_google_duplex_loop(
                    websocket,
                    conn_holder,
                    state,
                    memory_session,
                    tool_session,
                    recorder,
                    interruption,
                )
            )
            receive_task = asyncio.create_task(
                self._google_duplex_to_client_loop(
                    websocket,
                    client,
                    interaction_id,
                    conn_holder,
                    state,
                    memory_session,
                    tool_session,
                    recorder,
                    interruption,
                )
            )
            await self._run_duplex_tasks(send_task, receive_task)
        finally:
            state["closed"] = True
            if keepalive_task is not None:
                keepalive_task.cancel()
                try:
                    await keepalive_task
                except BaseException:
                    pass
            active_conn = conn_holder.get("conn")
            if active_conn is not None:
                cancel_fn = getattr(active_conn, "cancel", None)
                if callable(cancel_fn):
                    try:
                        await cancel_fn()
                    except Exception:
                        pass
            active_ctx = conn_holder.get("ctx")
            if active_ctx is not None:
                try:
                    await active_ctx.__aexit__(None, None, None)
                except Exception:
                    pass
