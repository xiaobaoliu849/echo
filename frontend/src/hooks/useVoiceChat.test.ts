import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  ensureEverMemConversationGroupIdMock,
  fetchVoiceAgentMetricsSummaryMock,
  fetchVoiceAgentSessionMock,
  listVoiceAgentSessionsMock,
} = vi.hoisted(() => ({
  ensureEverMemConversationGroupIdMock: vi.fn(),
  fetchVoiceAgentMetricsSummaryMock: vi.fn(),
  fetchVoiceAgentSessionMock: vi.fn(),
  listVoiceAgentSessionsMock: vi.fn(),
}));

vi.mock("../api", async () => {
  const actual = await vi.importActual<typeof import("../api")>("../api");
  return {
    ...actual,
    ensureEverMemConversationGroupId: ensureEverMemConversationGroupIdMock,
    fetchVoiceAgentMetricsSummary: fetchVoiceAgentMetricsSummaryMock,
    fetchVoiceAgentSession: fetchVoiceAgentSessionMock,
    listVoiceAgentSessions: listVoiceAgentSessionsMock,
  };
});

import { configureEverMemRuntime, persistEverMemConversationGroupId } from "../api";
import useVoiceChat from "./useVoiceChat";
import { createFormatErrorMessageStub } from "../test/factories";

class FakeTrack {
  stop = vi.fn();
}

class FakeMediaStream {
  private readonly track = new FakeTrack();

  getTracks() {
    return [this.track];
  }

  getAudioTracks() {
    return [this.track];
  }
}

class FakeAudioNode {
  disconnect = vi.fn();
  connect = vi.fn();
}

class FakeProcessorNode extends FakeAudioNode {
  onaudioprocess: ((event: { inputBuffer: { getChannelData: () => Float32Array } }) => void) | null = null;
}

class FakeGainNode extends FakeAudioNode {
  gain = {
    value: 1,
    cancelScheduledValues: vi.fn(),
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    setTargetAtTime: vi.fn((value: number) => {
      this.gain.value = value;
    }),
  };
}

class FakeBufferSourceNode extends FakeAudioNode {
  buffer: { duration: number } | null = null;
  start = vi.fn();
  stop = vi.fn();
  addEventListener = vi.fn();
}

class FakeAnalyserNode extends FakeAudioNode {
  fftSize = 64;
  frequencyBinCount = 32;
  getByteFrequencyData = vi.fn();
}

class FakeAudioContext {
  static instances: FakeAudioContext[] = [];
  static processors: FakeProcessorNode[] = [];
  static gains: FakeGainNode[] = [];
  static bufferSources: FakeBufferSourceNode[] = [];
  state = "running";
  currentTime = 0;
  sampleRate = 48000;
  destination = {};

  constructor() {
    FakeAudioContext.instances.push(this);
  }

  resume = vi.fn(async (): Promise<void> => undefined);
  close = vi.fn(async () => undefined);
  createMediaStreamSource = vi.fn(() => new FakeAudioNode());
  createScriptProcessor = vi.fn(() => {
    const processor = new FakeProcessorNode();
    FakeAudioContext.processors.push(processor);
    return processor;
  });
  createGain = vi.fn(() => {
    const gain = new FakeGainNode();
    FakeAudioContext.gains.push(gain);
    return gain;
  });
  createBuffer = vi.fn((_channels: number, length: number, sampleRate: number) => ({
    duration: length / sampleRate,
    getChannelData: () => new Float32Array(length),
  }));
  createBufferSource = vi.fn(() => {
    const source = new FakeBufferSourceNode();
    FakeAudioContext.bufferSources.push(source);
    return source;
  });
  createAnalyser = vi.fn(() => new FakeAnalyserNode());
}

class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  static OPEN = 1;
  static CONNECTING = 0;
  static CLOSED = 3;

  readyState = FakeWebSocket.CONNECTING;
  bufferedAmount = 0;
  binaryType = "";
  sent: Array<string | ArrayBuffer> = [];
  onopen: (() => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((event: { data: string | ArrayBuffer }) => void) | null = null;

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  send(payload: string | ArrayBuffer) {
    this.sent.push(payload);
  }

  close() {
    this.readyState = FakeWebSocket.CLOSED;
  }

  emitOpen() {
    this.readyState = FakeWebSocket.OPEN;
    this.onopen?.();
  }

  emitMessage(payload: unknown) {
    this.onmessage?.({ data: JSON.stringify(payload) });
  }

  emitClose(code = 1000, reason = "") {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.({ code, reason } as CloseEvent);
  }
}

describe("useVoiceChat", () => {
  it("starts MOSS calls with the Donald Trump voice and preserves explicit voice choices", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["MOSS"],
      preferredProvider: "MOSS", preferredModel: "moss-live-1.0",
    }));
    expect(result.current.voiceChatVoice).toBe("5e36ed14-b48a-5cb9-8c81-f61b00bab50e");
    await act(async () => { await result.current.onToggleRecording(); });
    expect(new URL(FakeWebSocket.instances[0].url).searchParams.get("voice"))
      .toBe("5e36ed14-b48a-5cb9-8c81-f61b00bab50e");
    await act(async () => { await result.current.onToggleRecording(); });
    act(() => result.current.onVoiceChange("default"));
    expect(result.current.voiceChatVoice).toBe("default");
  });

  it("keeps Vercel realtime choices available without claiming screen-share support", () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["Vercel"],
      preferredProvider: "Vercel", preferredModel: "google/gemini-3.8-live",
      providerModelCatalog: { Vercel: { defaultModel: "google/gemini-3.8-live", availableModels: ["google/gemini-3.8-live"] } },
    }));
    expect(result.current.voiceChatProvider).toBe("Vercel");
    expect(result.current.voiceChatProviderOptions).toContain("Vercel");
    expect(result.current.voiceChatScreenShareSupported).toBe(false);
  });

  it.each(["hangup", "disconnect", "history", "rejection"])("releases avatar screen capture immediately on %s", async (action) => {
    const displayTrack = Object.assign(new EventTarget(), { label: "Lesson", readyState: "live", stop: vi.fn() });
    const displayStream = { getTracks: () => [displayTrack], getVideoTracks: () => [displayTrack] } as unknown as MediaStream;
    Object.assign(navigator.mediaDevices, { getDisplayMedia: vi.fn().mockResolvedValue(displayStream) });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
    vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {});
    vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(768);
    vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(432);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage: vi.fn() } as unknown as CanvasRenderingContext2D);
    vi.spyOn(HTMLCanvasElement.prototype, "toDataURL").mockReturnValue("data:image/jpeg;base64,/9j/2Q==");
    const { result, unmount } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["AgentPlatform"],
      preferredProvider: "AgentPlatform", preferredModel: "gemini-3.8-live",
      providerModelCatalog: { AgentPlatform: { defaultModel: "gemini-3.8-live", availableModels: ["gemini-3.8-live"] } },
    }));
    act(() => result.current.onAvatarEnabledChange(true));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => { socket.emitOpen(); socket.emitMessage({ type: "session_open", model: "gemini-3.8-live", mode: "live_avatar" }); });
    await act(async () => { await result.current.voiceChatScreenShare.start(); });
    expect(result.current.voiceChatScreenShare.sharing).toBe(true);
    expect(socket.sent.some(item => typeof item === "string" && JSON.parse(item).type === "screen_frame")).toBe(true);
    await act(async () => {
      if (action === "hangup") await result.current.onToggleRecording();
      else if (action === "disconnect") socket.emitClose();
      else if (action === "rejection") socket.emitMessage({ type: "input_rejected", input_type: "screen", message: "Invalid screen frame" });
      else result.current.replaceSession([]);
    });
    expect(displayTrack.stop).toHaveBeenCalled();
    expect(result.current.voiceChatScreenShare.sharing).toBe(false);
    if (action === "rejection") {
      expect(result.current.voiceChatConnected).toBe(true);
      expect(result.current.voiceChatScreenShare.error).toBe("Invalid screen frame");
    }
    unmount();
  });

  async function startTranscriptTestSession() {
    const hook = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.1-flash-live-preview",
    }));
    await act(async () => { await hook.result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.1-flash-live-preview" });
    });
    return { ...hook, socket };
  }

  it("reconnects mid-call when the coach prompt changes, but not for card-only or reverted changes", async () => {
    const { result, socket } = await startTranscriptTestSession();
    expect(socket.url).not.toContain("tutor=true");

    // Cards are applied live over the socket; they don't touch the system prompt.
    act(() => result.current.onCoachConfigChange({ enabled: true }));
    // Toggled on and back off within the debounce window: nothing to apply.
    act(() => result.current.onCoachConfigChange({ tutor: true }));
    act(() => result.current.onCoachConfigChange({ tutor: false }));
    await new Promise((resolve) => setTimeout(resolve, 900));
    expect(FakeWebSocket.instances).toHaveLength(1);
    expect(result.current.voiceChatConnected).toBe(true);

    act(() => result.current.onToggleMute());
    act(() => result.current.onCoachConfigChange({ tutor: true, level: "beginner" }));
    act(() => result.current.onCoachConfigChange({ scenario: "travel" }));
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2), { timeout: 2000 });
    // A muted learner must not go live just because the coach reconnected.
    // The state update may commit after the socket exists, so wait for it.
    await waitFor(() => expect(result.current.voiceChatMuted).toBe(true));
    const micStreams = await Promise.all(
      vi.mocked(navigator.mediaDevices.getUserMedia).mock.results.map((item) => item.value as Promise<FakeMediaStream>)
    );
    expect(micStreams.at(-1)?.getTracks().every((track) => (track as FakeTrack & { enabled?: boolean }).enabled === false)).toBe(true);
    const next = FakeWebSocket.instances[1];
    expect(next.url).toContain("tutor=true");
    expect(next.url).toContain("tutor_level=beginner");
    expect(next.url).toContain("tutor_scenario=travel");
    act(() => next.emitOpen());
    // Cards now ride on the coach, so the new session asks for them.
    const coachCommands = next.sent
      .filter((item): item is string => typeof item === "string")
      .map((item) => JSON.parse(item))
      .filter((item) => item.type === "coach_config");
    expect(coachCommands.at(-1)?.coach?.level).toBe("beginner");
  });

  it("recovers one established MOSS call after a transport reset and preserves mute", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["MOSS"], preferredProvider: "MOSS", preferredModel: "moss-live-1.0",
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const open = { type: "session_open", provider: "MOSS", model: "moss-live-1.0" };
    const drop = { type: "error", provider: "MOSS", code: "upstream_disconnected", message: "disconnected" };
    const first = FakeWebSocket.instances[0];
    act(() => { first.emitOpen(); first.emitMessage(open); });
    act(() => result.current.onToggleMute());
    act(() => first.emitMessage(drop));
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2));
    expect(result.current.voiceChatMuted).toBe(true);
    const second = FakeWebSocket.instances[1];
    act(() => { second.emitOpen(); second.emitMessage(open); second.emitMessage(drop); });
    expect(result.current.voiceChatConnected).toBe(false);
    expect(result.current.voiceChatError).toContain("MOSS-Live");
    expect(FakeWebSocket.instances).toHaveLength(2);
  });

  it("never sends the coach to a transcription-only model", async () => {
    localStorage.setItem("vs_speaking_coach", JSON.stringify({ v: 2, tutor: true, enabled: true }));
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.5-transcribe-live",
      providerModelCatalog: {
        Google: { defaultModel: "gemini-3.5-transcribe-live", availableModels: ["gemini-3.5-transcribe-live"] },
      },
    }));
    expect(result.current.voiceChatModel).toBe("gemini-3.5-transcribe-live");
    expect(result.current.voiceChatCoachSupported).toBe(false);
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    expect(socket.url).not.toContain("tutor=true");
    act(() => socket.emitOpen());
    expect(socket.sent.some((item) => typeof item === "string" && JSON.parse(item).type === "coach_config")).toBe(false);
  });

  it("starts a migrated coach with spoken feedback and no automatic transcript reviews", async () => {
    localStorage.setItem("vs_speaking_coach", JSON.stringify({ v: 2, tutor: true, enabled: true }));
    const { socket } = await startTranscriptTestSession();
    expect(new URL(socket.url).searchParams.get("tutor")).toBe("true");
    expect(new URL(socket.url).searchParams.get("tutor_feedback_mode")).toBe("conversation");
    expect(socket.sent.some((item) => typeof item === "string" && JSON.parse(item).type === "coach_config")).toBe(false);
  });

  it("applies requested-only feedback to the next call and ignores late transcript reviews", async () => {
    localStorage.setItem("vs_speaking_coach", JSON.stringify({ v: 3, tutor: true, enabled: true }));
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      // Feedback arrives before the message is committed, then the user switches modes.
      socket.emitMessage({ type: "coach_feedback", id: 1, verdict: "improve", user_text: "I go yesterday", corrected: "I went yesterday", issues: [], vocabulary: [], tip: "" });
      result.current.onCoachConfigChange({ feedback_mode: "on_request" });
      socket.emitMessage({ type: "user_transcript", text: "I go yesterday" });
      socket.emitMessage({ type: "turn_complete" });
      socket.emitMessage({ type: "coach_feedback", id: 2, verdict: "improve", user_text: "I go yesterday", corrected: "I went yesterday", issues: [], vocabulary: [], tip: "" });
    });
    expect(result.current.voiceChatMessages.find((message) => message.role === "user")?.coach).toBeUndefined();
    expect(JSON.parse(socket.sent.filter((item): item is string => typeof item === "string").at(-1)!))
      .toEqual({ type: "coach_config", coach: null });
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2), { timeout: 2000 });
    expect(new URL(FakeWebSocket.instances[1].url).searchParams.get("tutor_feedback_mode")).toBe("on_request");
  });

  it("keeps a typed opening message for the session that replaces a superseded one", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.1-flash-live-preview",
    }));
    await act(async () => { await result.current.startRecordingWithInitialPrompt("Hello coach"); });
    const first = FakeWebSocket.instances[0];
    vi.useFakeTimers();
    try {
      act(() => first.emitOpen());
      act(() => result.current.onCoachConfigChange({ tutor: true }));
      act(() => { vi.advanceTimersByTime(790); });
      // session_open lands just before the reconnect, which then supersedes
      // the session inside the 50 ms deferred-send window.
      act(() => first.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.1-flash-live-preview" }));
      await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    } finally {
      vi.useRealTimers();
    }
    await waitFor(() => expect(FakeWebSocket.instances).toHaveLength(2), { timeout: 2000 });
    const textInputs = (socket: FakeWebSocket) => socket.sent
      .filter((item): item is string => typeof item === "string")
      .map((item) => JSON.parse(item))
      .filter((item) => item.type === "text_input");
    const second = FakeWebSocket.instances[1];
    act(() => {
      second.emitOpen();
      second.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.1-flash-live-preview" });
    });
    await waitFor(() => expect(textInputs(second).map((item) => item.text)).toEqual(["Hello coach"]));
    expect(textInputs(first)).toEqual([]);
  });

  it("drops an unsent opening message when the user hangs up", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.1-flash-live-preview",
    }));
    await act(async () => { await result.current.startRecordingWithInitialPrompt("Old prompt"); });
    const first = FakeWebSocket.instances[0];
    act(() => {
      first.emitOpen();
      first.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.1-flash-live-preview" });
    });
    await act(async () => { await result.current.onToggleRecording(); }); // hang up inside the 50 ms window
    await new Promise((resolve) => setTimeout(resolve, 100));
    await act(async () => { await result.current.onToggleRecording(); });
    const second = FakeWebSocket.instances[1];
    act(() => {
      second.emitOpen();
      second.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.1-flash-live-preview" });
    });
    await new Promise((resolve) => setTimeout(resolve, 100));
    const sentTexts = [first, second].flatMap((socket) => socket.sent
      .filter((item): item is string => typeof item === "string")
      .map((item) => JSON.parse(item))
      .filter((item) => item.type === "text_input"));
    expect(sentTexts).toEqual([]);
  });

  it("attaches each coach review only to its own turn, never to a later identical sentence", async () => {
    localStorage.setItem("vs_speaking_coach", JSON.stringify({ v: 3, tutor: true, enabled: true }));
    const { result, socket } = await startTranscriptTestSession();
    const review = (id: number) => ({
      type: "coach_feedback", id, verdict: "improve", user_text: "Thank you very much.",
      corrected: `fix ${id}`, issues: [], vocabulary: [], tip: "",
    });
    const sayThanks = (turnId: string) => {
      socket.emitMessage({ type: "user_transcript", text: "Thank you very much.", turn_id: turnId });
      socket.emitMessage({ type: "assistant_text", text: "You're welcome." });
      socket.emitMessage({ type: "turn_complete", turn_id: turnId });
    };
    const userCoachIds = () =>
      result.current.voiceChatMessages.filter(m => m.role === "user").map(m => m.coach?.id ?? null);

    act(() => sayThanks("t1"));
    act(() => socket.emitMessage(review(1)));
    expect(userCoachIds()).toEqual([1]);

    act(() => sayThanks("t2"));
    expect(userCoachIds()).toEqual([1, null]);
    act(() => socket.emitMessage(review(2)));
    expect(userCoachIds()).toEqual([1, 2]);

    // A review that arrives before its turn is committed is held and attached once.
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Thank you very much.", turn_id: "t3" });
      socket.emitMessage(review(3));
      socket.emitMessage({ type: "assistant_text", text: "Anytime." });
      socket.emitMessage({ type: "turn_complete", turn_id: "t3" });
    });
    expect(userCoachIds()).toEqual([1, 2, 3]);
    act(() => sayThanks("t4"));
    expect(userCoachIds()).toEqual([1, 2, 3, null]);
  });

  it("marks a turn saved while its memories sync and keeps a late cloud result off the next turn", async () => {
    const { result, socket } = await startTranscriptTestSession();
    const savedFlags = () =>
      result.current.voiceChatMessages.filter(m => m.role === "user").map(m => m.memorySaved);

    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "以后默认都用中文女声。", turn_id: "t1" });
      socket.emitMessage({ type: "assistant_text", text: "好的。" });
      socket.emitMessage({ type: "memory_write", attempted_count: 1, saved_count: 0, failed_count: 0, local_pending_count: 1, reason: "saving" });
    });
    expect(result.current.voiceChatMemoryWriteStatus).toContain("正在保存");
    act(() => {
      socket.emitMessage({ type: "turn_complete", turn_id: "t1" });
      socket.emitMessage({ type: "user_transcript", text: "今天天气怎么样？", turn_id: "t2" });
      // The first turn's cloud outcome lands during the second turn.
      socket.emitMessage({ type: "memory_write", attempted_count: 1, saved_count: 1, failed_count: 0, local_pending_count: 1, reason: "", followup: true });
      socket.emitMessage({ type: "assistant_text", text: "晴天。" });
      socket.emitMessage({ type: "turn_complete", turn_id: "t2" });
    });
    expect(savedFlags()).toEqual([true, false]);
    expect(result.current.voiceChatMemoryWriteStatus).not.toContain("本轮");
  });

  it("shows provisional corrections without archiving them and saves only final words", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Book a flight to Austin", interim: true });
      socket.emitMessage({ type: "user_transcript", text: "Book a flight to Boston", interim: true });
    });
    expect(result.current.voiceChatTranscript).toBe("Book a flight to Boston");
    expect(result.current.voiceChatTranscriptIsInterim).toBe(true);
    expect(result.current.voiceChatArchiveMessages).toEqual([]);
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Please book a flight to Boston.", turn_id: "new" });
      socket.emitMessage({ type: "assistant_text", text: "When?" });
      socket.emitMessage({ type: "turn_complete", turn_id: "new" });
    });
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Please book a flight to Boston.", "When?"]);
  });

  it("keeps repeated Gemini previews and corrected confirmations in one canonical turn", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Book Austin", interim: true, cumulative: true });
      socket.emitMessage({ type: "user_transcript", text: "Book Austin", turn_id: "same" });
      socket.emitMessage({ type: "assistant_text", text: "Which date?" });
      socket.emitMessage({ type: "user_transcript", text: "Book Boston instead", interim: true, cumulative: true });
      socket.emitMessage({ type: "user_transcript", text: "Book Boston instead", turn_id: "same" });
    });
    expect(result.current.voiceChatMessages).toEqual([]);
    expect(result.current.voiceChatTranscript).toBe("Book Boston instead");
    expect(result.current.voiceChatReply).toBe("Which date?");
    act(() => { socket.emitMessage({ type: "turn_complete", turn_id: "same" }); });
    expect(result.current.voiceChatMessages.map(message => message.content)).toEqual(["Book Boston instead", "Which date?"]);
  });

  it("replaces streamed assistant words with the canonical final transcript", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "assistant_text", text: "Book Austin" });
      socket.emitMessage({ type: "assistant_text", text: "Book Boston", cumulative: true, replace: true });
    });
    expect(result.current.voiceChatReply).toBe("Book Boston");
    act(() => { socket.emitMessage({ type: "turn_complete" }); });
    expect(result.current.voiceChatMessages.at(-1)?.content).toBe("Book Boston");
  });

  it.each(["interrupted", "turn_complete"])("preserves the previous utterance and pending caption across %s", async (terminal) => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Tell me a story", turn_id: "old" });
      socket.emitMessage({ type: "assistant_text", text: "Once upon a time" });
      socket.emitMessage({ type: "user_transcript", text: "Actually cats", interim: true });
    });
    expect(result.current.voiceChatArchiveMessages.map(m => m.content)).toEqual(["Tell me a story", "Once upon a time"]);
    act(() => { socket.emitMessage({ type: terminal, turn_id: "old" }); });
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Tell me a story", "Once upon a time"]);
    expect(result.current.voiceChatTranscript).toBe("Actually cats");
    expect(result.current.voiceChatTranscriptIsInterim).toBe(true);
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Actually, tell me about cats.", turn_id: "new" });
      socket.emitMessage({ type: "assistant_text", text: "Cats are curious." });
      socket.emitMessage({ type: "turn_complete", turn_id: "new" });
    });
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual([
      "Tell me a story", "Once upon a time", "Actually, tell me about cats.", "Cats are curious.",
    ]);
  });

  it("does not save an unfinished preview on hangup or retain it in a replacement session", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => { socket.emitMessage({ type: "user_transcript", text: "Unconfirmed", interim: true }); });
    await act(async () => { await result.current.onToggleRecording(); });
    expect(result.current.voiceChatMessages).toEqual([]);
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
    expect(result.current.voiceChatTranscript).toBe("");
    act(() => { result.current.replaceSession([]); });
    expect(result.current.voiceChatArchiveMessages).toEqual([]);
  });

  it.each(["BACKCHANNEL", "NOISE_OR_SILENCE"])("discards a preview classified as %s without changing the ongoing answer", async (classification) => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Tell me a story", turn_id: "old" });
      socket.emitMessage({ type: "assistant_text", text: "Once upon a time" });
      socket.emitMessage({ type: "user_transcript", text: "Uh huh", interim: true });
      socket.emitMessage({ type: "interruption_decision", candidate_id: "candidate", classification });
    });
    expect(result.current.voiceChatTranscript).toBe("Tell me a story");
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
    act(() => { socket.emitMessage({ type: "turn_complete", turn_id: "old" }); });
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Tell me a story", "Once upon a time"]);
  });

  it("removes a withdrawn preview without erasing confirmed conversation text", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Tell me a story", turn_id: "old" });
      socket.emitMessage({ type: "user_transcript", text: "Uncertain", interim: true });
      socket.emitMessage({ type: "user_transcript", text: "" });
    });
    expect(result.current.voiceChatTranscript).toBe("Tell me a story");
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
    expect(result.current.voiceChatArchiveMessages.map(m => m.content)).toEqual(["Tell me a story"]);
  });

  it("removes a withdrawn interim preview without saving it", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Maybe", interim: true });
      socket.emitMessage({ type: "user_transcript", text: "", interim: true });
    });
    expect(result.current.voiceChatTranscript).toBe("");
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
    expect(result.current.voiceChatArchiveMessages).toEqual([]);
  });

  it("archives a final transcript even when its text is identical to the preview", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => { socket.emitMessage({ type: "user_transcript", text: "Hello", interim: true }); });
    expect(result.current.voiceChatArchiveMessages).toEqual([]);
    act(() => { socket.emitMessage({ type: "user_transcript", text: "Hello", turn_id: "final" }); });
    expect(result.current.voiceChatArchiveMessages.map(m => m.content)).toEqual(["Hello"]);
    expect(result.current.voiceChatTranscriptIsInterim).toBe(false);
  });

  it.each([true, false])("keeps repeated words as a new utterance (previous turn complete: %s)", async (complete) => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Hello", turn_id: "first" });
      socket.emitMessage({ type: "assistant_text", text: "Hi!" });
      if (complete) socket.emitMessage({ type: "turn_complete", turn_id: "first" });
      socket.emitMessage({ type: "user_transcript", text: "Hello", interim: true });
      socket.emitMessage({ type: "user_transcript", text: "Hello", turn_id: "second" });
      socket.emitMessage({ type: "assistant_text", text: "Hello again!" });
      socket.emitMessage({ type: "turn_complete", turn_id: "second" });
    });
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Hello", "Hi!", "Hello", "Hello again!"]);
  });

  it("separates a new preview from an unanswered question when the provider omits turn IDs", async () => {
    const { result, socket } = await startTranscriptTestSession();
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "Hello" });
      socket.emitMessage({ type: "user_transcript", text: "Hello again", interim: true });
      socket.emitMessage({ type: "user_transcript", text: "Hello again" });
    });
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Hello"]);
    expect(result.current.voiceChatArchiveMessages.map(m => m.content)).toEqual(["Hello", "Hello again"]);
  });
  beforeEach(() => {
    FakeWebSocket.instances = [];
    FakeAudioContext.instances = [];
    FakeAudioContext.processors = [];
    FakeAudioContext.gains = [];
    FakeAudioContext.bufferSources = [];
    localStorage.clear();
    configureEverMemRuntime({
      enabled: true,
      api_url: "https://memory.example.com",
      api_key: "memory-key",
      scope_id: "workspace-main",
      temporary_session: false,
      remember_chat: true,
      remember_voice_chat: true,
      remember_recordings: true,
      remember_podcast: true,
      remember_tts: true,
      store_transcript_fulltext: false,
    });
    Object.defineProperty(window, "AudioContext", {
      value: FakeAudioContext,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, "WebSocket", {
      value: FakeWebSocket,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis.navigator, "mediaDevices", {
      value: {
        getUserMedia: vi.fn(async () => new FakeMediaStream()),
      },
      configurable: true,
    });
  });

  afterEach(() => {
    vi.useRealTimers();
    ensureEverMemConversationGroupIdMock.mockReset();
    fetchVoiceAgentMetricsSummaryMock.mockReset();
    fetchVoiceAgentSessionMock.mockReset();
    listVoiceAgentSessionsMock.mockReset();
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it("waits for session_open before streaming microphone audio", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-audio-gate");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.1-flash-live-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.1-flash-live-preview",
            availableModels: ["gemini-3.1-flash-live-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
    });
    const processor = FakeAudioContext.processors[0];
    expect(processor).toBeDefined();

    const audioPayloads = () => socket.sent.filter((item) => typeof item !== "string");
    const beforeAudioPayloadCount = audioPayloads().length;
    act(() => {
      processor.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array([0.1, -0.1, 0.05]) },
      });
    });
    expect(audioPayloads()).toHaveLength(beforeAudioPayloadCount);

    act(() => {
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.1-flash-live-preview",
        voice: "Puck",
      });
      processor.onaudioprocess?.({
        inputBuffer: { getChannelData: () => new Float32Array([0.1, -0.1, 0.05]) },
      });
    });

    expect(audioPayloads().length).toBeGreaterThan(beforeAudioPayloadCount);
  });

  it("ignores stale websocket close events after a new realtime session starts", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-001");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope", "Google"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
          Google: {
            defaultModel: "gemini-2.5-flash-native-audio-preview-12-2025",
            availableModels: ["gemini-2.5-flash-native-audio-preview-12-2025"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const firstSocket = FakeWebSocket.instances[0];
    expect(firstSocket).toBeDefined();

    act(() => {
      firstSocket.emitOpen();
      firstSocket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3-omni-flash-realtime-2025-12-01",
        voice: "Cherry",
      });
    });

    expect(result.current.voiceChatConnected).toBe(true);

    act(() => {
      result.current.onToggleRecording();
    });

    expect(result.current.voiceChatConnected).toBe(false);

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const secondSocket = FakeWebSocket.instances[1];
    expect(secondSocket).toBeDefined();

    act(() => {
      secondSocket.emitOpen();
      secondSocket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3-omni-flash-realtime-2025-12-01",
        voice: "Cherry",
      });
    });

    expect(result.current.voiceChatConnected).toBe(true);

    act(() => {
      firstSocket.emitClose();
    });

    expect(result.current.voiceChatConnected).toBe(true);
    expect(result.current.voiceChatStatus).toContain("实时会话已连接");
  });

  it("reports an unexpected WebSocket close after the voice session connected", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["DashScope"],
      preferredProvider: "DashScope",
      preferredModel: "qwen-audio-3.1-realtime-plus",
      providerModelCatalog: {
        DashScope: {
          defaultModel: "qwen-audio-3.1-realtime-plus",
          availableModels: ["qwen-audio-3.1-realtime-plus"],
        },
      },
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open", provider: "DashScope",
        model: "qwen-audio-3.1-realtime-plus", voice: "betty_v3.1",
      });
    });
    expect(result.current.voiceChatConnected).toBe(true);
    act(() => socket.emitClose(1006, "upstream connection lost"));
    expect(result.current.voiceChatConnected).toBe(false);
    expect(result.current.voiceChatError).toContain("1006");
  });

  it("sends the current EverMem group_id in websocket config and refreshes it after reset", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock
      .mockResolvedValueOnce("voice-group-001")
      .mockResolvedValueOnce("voice-group-002");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const firstSocket = FakeWebSocket.instances[0];
    act(() => {
      firstSocket.emitOpen();
    });
    expect(JSON.parse(String(firstSocket.sent[0]))).toMatchObject({
      type: "config",
      memory: {
        group_id: "voice-group-001",
      },
    });

    act(() => {
      result.current.onResetSession();
    });

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const secondSocket = FakeWebSocket.instances[1];
    act(() => {
      secondSocket.emitOpen();
    });
    expect(JSON.parse(String(secondSocket.sent[0]))).toMatchObject({
      type: "config",
      memory: {
        group_id: "voice-group-002",
      },
    });
    expect(ensureEverMemConversationGroupIdMock.mock.calls).toEqual([
      ["voice_chat", ""],
      ["voice_chat", ""],
    ]);
  });

  it("restores a persisted EverMem group_id after remount", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    persistEverMemConversationGroupId("voice_chat", "voice-group-restore");
    ensureEverMemConversationGroupIdMock.mockImplementation(async (_scene, currentGroupId) => currentGroupId);

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
    });

    expect(ensureEverMemConversationGroupIdMock).toHaveBeenCalledWith("voice_chat", "voice-group-restore");
    expect(JSON.parse(String(socket.sent[0]))).toMatchObject({
      type: "config",
      memory: {
        group_id: "voice-group-restore",
      },
    });
  });

  it("falls back to a realtime voice model even when provider defaults point to text models", () => {
    const formatErrorMessage = createFormatErrorMessageStub();

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen-plus",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen-plus",
            availableModels: ["qwen-plus", "qwen-max"],
          },
        },
      })
    );

    // The DashScope fallback is the 3.8 omni default (verified live 2026-09-26).
    expect(result.current.voiceChatModel).toBe("qwen3.8-omni-flash-realtime");
    // Only the current omni/live-translate generations are offered, with 3.5
    // omni kept as a fallback for workspaces without 3.8 access.
    expect(result.current.voiceChatModelOptions).toEqual([
      "qwen3.8-omni-flash-realtime",
      "qwen3.5-omni-plus-realtime",
      "qwen3.8-livetranslate-flash-realtime",
      "qwen-audio-3.1-realtime-plus",
    ]);
  });

  it("keeps configured DashScope realtime models outside the built-in defaults", () => {
    const formatErrorMessage = createFormatErrorMessageStub();

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3.5-omni-plus-realtime-2026-03-15",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3.5-omni-plus-realtime-2026-03-15",
            availableModels: ["qwen3.5-omni-plus-realtime-2026-03-15"],
          },
        },
      })
    );

    expect(result.current.voiceChatModel).toBe("qwen3.5-omni-plus-realtime-2026-03-15");
    expect(result.current.voiceChatModelOptions).toContain("qwen3.5-omni-plus-realtime-2026-03-15");
  });

  it("filters old and lookalike Qwen realtime models without compatibility fallback", () => {
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: [
              "qwen3-omni-flash-realtime-2025-12-01",
              "custom-qwen3.5-omni-plus-realtime",
              "qwen3.5-omni-plus-realtime-fake",
              "qwen3.5-omni-plus-livetranslate",
              "qwen3.5-omni-flash-realtime",
            ],
          },
        },
      })
    );

    expect(result.current.voiceChatModel).toBe("qwen3.8-omni-flash-realtime");
    expect(result.current.voiceChatModelOptions).toEqual([
      "qwen3.8-omni-flash-realtime",
      "qwen3.5-omni-plus-realtime",
      "qwen3.8-livetranslate-flash-realtime",
      "qwen-audio-3.1-realtime-plus",
      "qwen3.5-omni-flash-realtime",
    ]);
  });

  it("uses longan voices for Qwen Audio realtime models", async () => {
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen-audio-3.0-realtime-plus",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen-audio-3.0-realtime-plus",
            availableModels: ["qwen-audio-3.0-realtime-plus"],
          },
        },
      })
    );

    expect(result.current.voiceChatModel).toBe("qwen-audio-3.0-realtime-plus");
    expect(result.current.voiceChatVoiceOptions.map((item) => item.value)).toContain("longanqian");
    expect(result.current.voiceChatVoiceOptions.map((item) => item.value)).not.toContain("Cherry");
    await waitFor(() => expect(result.current.voiceChatVoice).toBe("longanqian"));
  });

  it("keeps a selected Qwen Audio 3.1 voice instead of resetting it to the 3.0 default", async () => {
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen-audio-3.1-realtime-plus",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen-audio-3.1-realtime-plus",
            availableModels: ["qwen-audio-3.1-realtime-plus"],
          },
        },
      })
    );

    expect(result.current.voiceChatVoice).toBe("longanqian_v3.1");
    expect(result.current.voiceChatVoiceOptions.map((item) => item.value)).toContain("cally_v3.1");
    act(() => result.current.onVoiceChange("cally_v3.1"));
    await waitFor(() => expect(result.current.voiceChatVoice).toBe("cally_v3.1"));
    await act(async () => { await result.current.onToggleRecording(); });
    expect(new URL(FakeWebSocket.instances[0].url).searchParams.get("voice")).toBe("cally_v3.1");
  });

  it("adds Live Translate target language parameters to the websocket URL", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    act(() => {
      result.current.onTargetLanguageCodeChange("zh-Hans");
      result.current.onEchoTargetLanguageChange(false);
    });

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socketUrl = new URL(FakeWebSocket.instances[0].url);
    expect(socketUrl.searchParams.get("provider")).toBe("Google");
    expect(socketUrl.searchParams.get("model")).toBe("gemini-3.5-live-translate-preview");
    expect(socketUrl.searchParams.get("target_language_code")).toBe("zh-Hans");
    expect(socketUrl.searchParams.get("echo_target_language")).toBe("false");
  });

  it("exposes the full Google Live Translate target language list", () => {
    const formatErrorMessage = createFormatErrorMessageStub();

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    const values = result.current.voiceChatTargetLanguageOptions.map((item) => item.value);
    expect(values.length).toBeGreaterThanOrEqual(70);
    expect(values).toEqual(expect.arrayContaining(["af", "en", "ja", "ko", "pl", "pt-PT", "zh-Hans", "zh-Hant", "zu"]));
  });

  it("uses Chinese-friendly Live Translate language labels", () => {
    const formatErrorMessage = createFormatErrorMessageStub();

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
        language: "zh-CN",
      })
    );

    expect(result.current.voiceChatTargetLanguageOptions[0].value).toBe("zh-Hans");
    expect(result.current.voiceChatTargetLanguageOptions.find((item) => item.value === "ja")?.label).toContain("日语");
  });

  it("commits completed Live Translate pairs when a new source segment starts", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
        target_language_code: "zh-Hans",
        echo_target_language: true,
      });
      socket.emitMessage({ type: "user_transcript", text: "あ、もしもし。" });
      socket.emitMessage({ type: "assistant_text", text: "喂，你好。" });
      socket.emitMessage({ type: "user_transcript", text: "今何時ですか？" });
    });

    expect(result.current.sessionSummary).toEqual([
      { role: "user", content: "あ、もしもし。", memorySaved: false, id: expect.any(String) },
      {
        role: "assistant",
        content: "喂，你好。",
        memoriesUsed: undefined,
        memorySourceSummary: undefined,
        memoryRetrievalAttempted: false,
        id: expect.any(String),
      },
    ]);
    expect(result.current.voiceChatTranscript).toBe("今何時ですか？");
    expect(result.current.voiceChatReply).toBe("");
  });

  it("archives each completed Live Translate pair before streaming the next sentence", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-turns");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
      });
      socket.emitMessage({ type: "user_transcript", text: "How are you?", turn_id: "turn-1" });
      socket.emitMessage({ type: "assistant_text", text: "你好吗？", turn_id: "turn-1" });
      socket.emitMessage({ type: "turn_complete", turn_id: "turn-1" });
      socket.emitMessage({ type: "user_transcript", text: "Nice to meet you.", turn_id: "turn-2" });
    });

    expect(result.current.voiceChatMessages).toEqual([
      { role: "user", content: "How are you?", memorySaved: false, turnId: "turn-1", id: expect.any(String) },
      {
        role: "assistant",
        content: "你好吗？",
        memoriesUsed: undefined,
        memorySourceSummary: undefined,
        memoryRetrievalAttempted: false,
        turnId: "turn-1",
        interrupted: undefined,
        toolCalls: undefined,
        id: expect.any(String),
      },
    ]);
    expect(result.current.voiceChatTranscript).toBe("Nice to meet you.");
    expect(result.current.voiceChatReply).toBe("");
  });

  it("splits cumulative Google Live Translate transcripts after each short pause", async () => {
    vi.useFakeTimers();
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-cumulative");

    const { result, unmount } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
      });
      socket.emitMessage({ type: "user_transcript", text: "Hello, can you hear me?" });
      // The Google backend emits assistant transcripts as verbatim deltas (see
      // _merge_streaming_text in realtime_google_provider.py and the replay test
      // test_google_output_transcription_emits_only_novel_overlapping_text). The
      // user side, by contrast, is sent cumulatively.
      socket.emitMessage({ type: "assistant_text", text: "もしもし、聞こえますか？" });
      vi.advanceTimersByTime(900);
    });

    expect(result.current.voiceChatMessages).toHaveLength(2);

    act(() => {
      socket.emitMessage({
        type: "user_transcript",
        text: "Hello, can you hear me?Uh, can you tell me your name?",
      });
      socket.emitMessage({
        type: "assistant_text",
        text: "あの、お名前を教えていただけますか？",
      });
      vi.advanceTimersByTime(900);
    });

    act(() => {
      socket.emitMessage({
        type: "user_transcript",
        text: "Hello, can you hear me?Uh, can you tell me your name?I want to go to bed.",
      });
      socket.emitMessage({
        type: "assistant_text",
        text: "寝たいんです。",
      });
      vi.advanceTimersByTime(900);
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "Hello, can you hear me?",
      "もしもし、聞こえますか？",
      "Uh, can you tell me your name?",
      "あの、お名前を教えていただけますか？",
      "I want to go to bed.",
      "寝たいんです。",
    ]);
    expect(result.current.voiceChatTranscript).toBe("");
    expect(result.current.voiceChatReply).toBe("");

    unmount();
    vi.useRealTimers();
  });

  it("replaces the pending source with a cumulative DashScope snapshot instead of merging it", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-dashscope-cumulative");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3.5-livetranslate-flash-realtime",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3.5-livetranslate-flash-realtime",
            availableModels: ["qwen3.5-livetranslate-flash-realtime"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3.5-livetranslate-flash-realtime",
        voice: "Cherry",
        mode: "live_translate",
      });
      // Qwen LiveTranslate streams `input_audio_transcription.text` as a
      // per-item cumulative snapshot: each frame replaces the whole in-progress
      // utterance instead of extending it.
      socket.emitMessage({
        type: "user_transcript",
        text: "Um, do you",
        cumulative: true,
        item_id: "item-1",
      });
      socket.emitMessage({
        type: "user_transcript",
        text: "Um, do you know Longcha?",
        cumulative: true,
        item_id: "item-1",
      });
      socket.emitMessage({ type: "assistant_text", text: "あの、ご存知ですか？" });
    });

    // A cumulative snapshot must not be merged onto the previous pending draft,
    // which would show the utterance twice.
    expect(result.current.voiceChatTranscript).toBe("Um, do you know Longcha?");
    expect(result.current.voiceChatReply).toBe("あの、ご存知ですか？");
  });

  it("keeps a per-item DashScope transcript whole after the previous pair is committed", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-dashscope-items");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3.5-livetranslate-flash-realtime",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3.5-livetranslate-flash-realtime",
            availableModels: ["qwen3.5-livetranslate-flash-realtime"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3.5-livetranslate-flash-realtime",
        voice: "Cherry",
        mode: "live_translate",
      });
      socket.emitMessage({
        type: "user_transcript",
        text: "你好。",
        cumulative: true,
        item_id: "item-1",
      });
      socket.emitMessage({ type: "assistant_text", text: "Hello." });
      socket.emitMessage({ type: "turn_complete" });
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "你好。",
      "Hello.",
    ]);

    act(() => {
      socket.emitMessage({
        type: "user_transcript",
        text: "早上好。",
        cumulative: true,
        item_id: "item-2",
      });
      socket.emitMessage({ type: "assistant_text", text: "Good morning." });
    });

    expect(result.current.voiceChatTranscript).toBe("早上好。");
    expect(result.current.voiceChatReply).toBe("Good morning.");

    act(() => {
      socket.emitMessage({ type: "turn_complete" });
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "你好。",
      "Hello.",
      "早上好。",
      "Good morning.",
    ]);
  });

  it("does not treat a new DashScope utterance as a session-cumulative snapshot", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-dashscope-prefix");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3.5-livetranslate-flash-realtime",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3.5-livetranslate-flash-realtime",
            availableModels: ["qwen3.5-livetranslate-flash-realtime"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3.5-livetranslate-flash-realtime",
        voice: "Cherry",
        mode: "live_translate",
      });
      socket.emitMessage({
        type: "user_transcript",
        text: "你好",
        cumulative: true,
        item_id: "item-1",
      });
      socket.emitMessage({ type: "assistant_text", text: "Hello" });
      socket.emitMessage({ type: "turn_complete" });
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "你好",
      "Hello",
    ]);

    // The committed text happens to be a prefix of the next utterance. Qwen
    // LiveTranslate sends per-item snapshots, so this must stay one full
    // utterance rather than being sliced into "吗？".
    act(() => {
      socket.emitMessage({
        type: "user_transcript",
        text: "你好吗？",
        cumulative: true,
        item_id: "item-2",
      });
    });

    expect(result.current.voiceChatTranscript).toBe("你好吗？");
  });

  it("waits for a lagging Live Translate target before committing the pair", async () => {
    vi.useFakeTimers();
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-lagging");

    const { result, unmount } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
      });
      socket.emitMessage({ type: "user_transcript", text: "Hey, I wanted to chat." });
      socket.emitMessage({ type: "assistant_text", text: "ねえ、話" });
      vi.advanceTimersByTime(1200);
    });

    expect(result.current.voiceChatMessages).toEqual([]);
    expect(result.current.voiceChatReply).toBe("ねえ、話");

    act(() => {
      socket.emitMessage({ type: "assistant_text", text: "したいんだけど。" });
      vi.advanceTimersByTime(900);
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "Hey, I wanted to chat.",
      "ねえ、話したいんだけど。",
    ]);
    expect(result.current.voiceChatTranscript).toBe("");
    expect(result.current.voiceChatReply).toBe("");

    unmount();
    vi.useRealTimers();
  });

  it("does not split Live Translate while local speech is still active", async () => {
    vi.useFakeTimers();
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate-vad");

    const { result, unmount } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
      });
    });
    const processor = FakeAudioContext.processors[0];
    const emitAudioFrame = (samples: Float32Array) => {
      processor.onaudioprocess?.({ inputBuffer: { getChannelData: () => samples } });
    };

    act(() => {
      emitAudioFrame(new Float32Array([0.1, 0.1, 0.1, 0.1]));
      emitAudioFrame(new Float32Array([0.1, 0.1, 0.1, 0.1]));
      socket.emitMessage({ type: "user_transcript", text: "This is still one sentence." });
      socket.emitMessage({ type: "assistant_text", text: "これはまだ一つの文です。" });
      vi.advanceTimersByTime(2000);
    });

    expect(result.current.voiceChatMessages).toEqual([]);

    act(() => {
      for (let index = 0; index < 5; index += 1) {
        emitAudioFrame(new Float32Array([0, 0, 0, 0]));
      }
      vi.advanceTimersByTime(900);
    });

    expect(result.current.voiceChatMessages.map((message) => message.content)).toEqual([
      "This is still one sentence.",
      "これはまだ一つの文です。",
    ]);

    unmount();
    vi.useRealTimers();
  });

  it("coalesces short Latin Live Translate fragments into one active turn", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-live-translate");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
        target_language_code: "ja",
        echo_target_language: true,
      });
      socket.emitMessage({ type: "user_transcript", text: "Um, do you know" });
      socket.emitMessage({ type: "assistant_text", text: "あの、" });
      socket.emitMessage({ type: "user_transcript", text: "the" });
      socket.emitMessage({ type: "assistant_text", text: "ご存知ですか？" });
      socket.emitMessage({ type: "user_transcript", text: "Longcha?" });
      socket.emitMessage({ type: "assistant_text", text: "ロンチャを。" });
    });

    expect(result.current.sessionSummary).toEqual([]);
    expect(result.current.voiceChatTranscript).toBe("Um, do you know the Longcha?");
    expect(result.current.voiceChatReply).toBe("あの、ご存知ですか？ロンチャを。");
  });

  it("exposes the first active Live Translate pair for sidebar archiving before turn completion", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-first-live");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.5-live-translate-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.5-live-translate-preview",
            availableModels: ["gemini-3.5-live-translate-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "Google",
        model: "gemini-3.5-live-translate-preview",
        voice: "Puck",
        mode: "live_translate",
        target_language_code: "zh-Hans",
        echo_target_language: true,
      });
      socket.emitMessage({ type: "user_transcript", text: "Hello, can you hear me?" });
      socket.emitMessage({ type: "assistant_text", text: "你好，听得到。" });
    });

    expect(result.current.sessionSummary).toEqual([]);
    expect(result.current.voiceChatArchiveMessages).toEqual([
      { role: "user", content: "Hello, can you hear me?", memorySaved: false },
      {
        role: "assistant",
        content: "你好，听得到。",
        memoriesUsed: undefined,
        memorySourceSummary: undefined,
        memoryRetrievalAttempted: false,
      },
    ]);
  });

  it("keeps the full voice session history instead of truncating older turns", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-full-history");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model: "qwen3-omni-flash-realtime-2025-12-01",
        voice: "Cherry",
        mode: "voice_chat",
      });
      for (let i = 1; i <= 8; i += 1) {
        socket.emitMessage({ type: "user_transcript", text: `第 ${i} 轮用户` });
        socket.emitMessage({ type: "assistant_text", text: `第 ${i} 轮助手` });
        socket.emitMessage({ type: "turn_complete" });
      }
    });

    expect(result.current.voiceChatMessages).toHaveLength(16);
    expect(result.current.sessionSummary).toHaveLength(16);
    expect(result.current.sessionSummary[0]).toMatchObject({ role: "user", content: "第 1 轮用户" });
  });

  it("tracks voice agent tool progress and grounded search sources", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-001");

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const toolSocket = FakeWebSocket.instances[0];
    act(() => {
      toolSocket.emitOpen();
      toolSocket.emitMessage({
        type: "user_transcript",
        text: "帮我搜索 AI voice agent 的资料",
      });
      toolSocket.emitMessage({
        type: "tool_call_started",
        tool_name: "search_web",
        turn_id: "voice-turn-1",
        tool_call_id: "voice-tool-1",
        provider_call_id: "call-qwen-1",
        route: "native",
        query: "AI voice agent",
        message: "正在搜索相关资料...",
      });
    });

    expect(result.current.voiceChatAgentToolStatus).toBe("正在搜索相关资料...");
    expect(result.current.voiceChatAgentRunMeta).toBe("voice-turn-1 · search_web");
    expect(result.current.voiceChatAgentSources).toEqual([]);

    act(() => {
      toolSocket.emitMessage({
        type: "agent_result",
        turn_id: "voice-turn-1",
        query: "AI voice agent",
        answer: "我查到这些信息，可以先按来源做一个简要整合。",
        source_count: 1,
        elapsed_ms: 320,
        sources: [
          {
            title: "Research source",
            uri: "https://example.com/research",
            snippet: "Fetched research content",
            source_type: "web_search",
          },
        ],
      });
    });

    expect(result.current.voiceChatReply).toBe("");
    expect(result.current.voiceChatAgentToolStatus).toBe("已基于 1 个来源生成搜索摘要");
    expect(result.current.voiceChatAgentRunMeta).toBe("voice-turn-1 · 1 sources · 320ms");
    expect(result.current.voiceChatAgentSources).toEqual([
      {
        title: "Research source",
        uri: "https://example.com/research",
        snippet: "Fetched research content",
        source_type: "web_search",
      },
    ]);

    act(() => {
      toolSocket.emitMessage({
        type: "tool_result_delivered",
        provider: "DashScope",
        tool_name: "search_web",
        turn_id: "voice-turn-1",
        tool_call_id: "voice-tool-1",
        provider_call_id: "call-qwen-1",
        query: "AI voice agent",
        source_count: 1,
        elapsed_ms: 320,
        status: "completed",
        sources: [
          {
            title: "Research source",
            uri: "https://example.com/research",
            snippet: "Fetched research content",
            source_type: "web_search",
          },
        ],
      });
    });

    expect(result.current.voiceChatAgentToolStatus).toBe("工具结果已交给模型，正在生成回答…");
    expect(result.current.voiceChatStatus).toBe("正在基于工具结果回答…");

    act(() => {
      toolSocket.emitMessage({ type: "assistant_text", text: "这是模型基于工具结果生成的最终回答。" });
      toolSocket.emitMessage({ type: "turn_complete" });
    });

    expect(result.current.voiceChatMessages).toHaveLength(2);
    expect(result.current.voiceChatAgentToolStatus).toBe("");
    expect(result.current.voiceChatAgentRunMeta).toBe("");
    expect(result.current.voiceChatAgentSources).toEqual([]);
    expect(result.current.voiceChatMessages[0]).toMatchObject({
      role: "user",
      content: "帮我搜索 AI voice agent 的资料",
    });
    expect(result.current.voiceChatMessages[1]).toMatchObject({
      role: "assistant",
      content: "这是模型基于工具结果生成的最终回答。",
      toolCalls: expect.arrayContaining([
        expect.objectContaining({
          status: "started",
          tool_name: "search_web",
          turn_id: "voice-turn-1",
          query: "AI voice agent",
        }),
        expect.objectContaining({
          status: "result",
          query: "AI voice agent",
          source_count: 1,
          sources: [
            expect.objectContaining({
              title: "Research source",
              uri: "https://example.com/research",
            }),
          ],
        }),
        expect.objectContaining({
          status: "result_delivered",
          provider: "DashScope",
          tool_name: "search_web",
          sources: [
            expect.objectContaining({
              title: "Research source",
              uri: "https://example.com/research",
            }),
          ],
        }),
      ]),
    });
  });

  it("loads persisted voice agent sessions and exports the selected detail as JSON", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    fetchVoiceAgentMetricsSummaryMock.mockResolvedValue({
      provider: "all",
      session_count: 1,
      turn_count: 1,
      completed_turn_count: 1,
      interrupted_turn_count: 0,
      decision_count: 0,
      classifications: {},
      false_interruption_rate: null,
      first_audio_ms: { count: 1, avg: 80, p50: 80, p95: 80, min: 80, max: 80 },
      interruption_decision_ms: { count: 0, avg: null, p50: null, p95: null, min: null, max: null },
      interruption_stop_ms: { count: 0, avg: null, p50: null, p95: null, min: null, max: null },
      turn_completion_ms: { count: 1, avg: 3000, p50: 3000, p95: 3000, min: 3000, max: 3000 },
      providers: [],
    });
    listVoiceAgentSessionsMock.mockResolvedValue({
      count: 1,
      sessions: [
        {
          id: "voice-session-1",
          provider: "DashScope",
          model: "qwen3-omni-flash-realtime-2025-12-01",
          voice: "Cherry",
          status: "closed",
          started_at: "2026-07-07 10:00:00",
          ended_at: "2026-07-07 10:01:00",
          meta: { transport: "websocket" },
        },
      ],
    });
    fetchVoiceAgentSessionMock.mockResolvedValue({
      id: "voice-session-1",
      provider: "DashScope",
      model: "qwen3-omni-flash-realtime-2025-12-01",
      voice: "Cherry",
      status: "closed",
      started_at: "2026-07-07 10:00:00",
      ended_at: "2026-07-07 10:01:00",
      meta: { transport: "websocket" },
      turns: [
        {
          id: 1,
          session_id: "voice-session-1",
          turn_id: "voice-tool-1",
          user_text: "帮我搜索 voice agent",
          assistant_text: "已整理来源。",
          memory_payload: { saved_count: 1 },
          completed: true,
          started_at: "2026-07-07 10:00:01",
          completed_at: "2026-07-07 10:00:04",
        },
      ],
      tool_events: [
        {
          id: 2,
          session_id: "voice-session-1",
          turn_id: "voice-tool-1",
          event_type: "agent_result",
          tool_name: "search_web",
          query: "voice agent",
          payload: { answer: "已整理来源。" },
          created_at: "2026-07-07 10:00:03",
        },
      ],
      timeline: [
        {
          id: "session:voice-session-1:open",
          event_type: "session_open",
          source: "session",
          turn_id: "",
          tool_name: "",
          query: "",
          text: "",
          timestamp: "2026-07-07 10:00:00",
          payload: { provider: "DashScope" },
        },
        {
          id: "turn:1:user",
          event_type: "user_transcript",
          source: "turn",
          turn_id: "voice-tool-1",
          tool_name: "",
          query: "",
          text: "帮我搜索 voice agent",
          timestamp: "2026-07-07 10:00:01",
          payload: { completed: true },
        },
        {
          id: "tool_event:2",
          event_type: "agent_result",
          source: "tool_event",
          turn_id: "voice-tool-1",
          tool_name: "search_web",
          query: "voice agent",
          text: "已整理来源。",
          timestamp: "2026-07-07 10:00:03",
          payload: { answer: "已整理来源。" },
        },
      ],
    });

    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: "qwen3-omni-flash-realtime-2025-12-01",
        providerModelCatalog: {
          DashScope: {
            defaultModel: "qwen3-omni-flash-realtime-2025-12-01",
            availableModels: ["qwen3-omni-flash-realtime-2025-12-01"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onLoadVoiceAgentHistory();
    });

    expect(listVoiceAgentSessionsMock).toHaveBeenCalledWith(20);
    expect(fetchVoiceAgentMetricsSummaryMock).toHaveBeenCalledWith(200);
    expect(result.current.voiceAgentHistorySessions).toHaveLength(1);
    expect(result.current.voiceAgentMetricsSummary?.first_audio_ms.p50).toBe(80);
    expect(result.current.voiceAgentHistorySessions[0].id).toBe("voice-session-1");

    await act(async () => {
      await result.current.onOpenVoiceAgentSession("voice-session-1");
    });

    expect(fetchVoiceAgentSessionMock).toHaveBeenCalledWith("voice-session-1");
    expect(result.current.voiceAgentHistoryDetail?.turns[0].user_text).toBe("帮我搜索 voice agent");
    expect(result.current.voiceAgentHistoryDetail?.tool_events[0].event_type).toBe("agent_result");

    let exported = "";
    act(() => {
      exported = result.current.onExportVoiceAgentSession();
    });

    const parsed = JSON.parse(exported);
    expect(parsed.session.id).toBe("voice-session-1");
    expect(parsed.session.turns[0].assistant_text).toBe("已整理来源。");
    expect(parsed.session.timeline[2].event_type).toBe("agent_result");
    expect(result.current.voiceAgentHistoryExportText).toContain("\"voice-session-1\"");

    fetchVoiceAgentSessionMock.mockRejectedValueOnce(new Error("not found"));
    await act(async () => {
      await result.current.onOpenVoiceAgentSession("missing-session");
    });

    expect(fetchVoiceAgentSessionMock).toHaveBeenCalledWith("missing-session");
    expect(result.current.voiceAgentHistoryDetail).toBeNull();
    expect(result.current.voiceAgentHistoryExportText).toBe("");
    expect(result.current.voiceAgentHistoryError).toBe("加载历史语音 Agent 会话详情失败。");
  });

  it("clears queued Qwen audio when server VAD detects speech after response completion", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["DashScope"],
      preferredProvider: "DashScope",
      preferredModel: "qwen-audio-3.1-realtime-plus",
      providerModelCatalog: {
        DashScope: {
          defaultModel: "qwen-audio-3.1-realtime-plus",
          availableModels: ["qwen-audio-3.1-realtime-plus"],
        },
      },
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open", provider: "DashScope",
        model: "qwen-audio-3.1-realtime-plus", voice: "longanqian_v3.1",
      });
      socket.emitMessage({ type: "assistant_audio", audio: "AAA=", sample_rate: 24000 });
      socket.emitMessage({ type: "turn_complete" });
    });
    expect(FakeAudioContext.bufferSources).toHaveLength(1);
    act(() => {
      socket.emitMessage({ type: "assistant_playback_stop" });
    });
    expect(FakeAudioContext.bufferSources[0].stop).toHaveBeenCalledTimes(1);
    expect(result.current.voiceChatAssistantSpeaking).toBe(false);
  });

  it("fades only the edges of playback gaps so chunk seams do not click", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.8-live",
      providerModelCatalog: {
        Google: { defaultModel: "gemini-3.8-live", availableModels: ["gemini-3.8-live"] },
      },
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    const context = FakeAudioContext.instances[FakeAudioContext.instances.length - 1];
    // 100 ms of 24 kHz PCM16, long enough to carry fade ramps.
    const chunk = btoa(" ".repeat(4800));
    const chunkGain = () => FakeAudioContext.gains[FakeAudioContext.gains.length - 1];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.8-live", voice: "Puck" });
    });
    context.currentTime = 1;
    act(() => { socket.emitMessage({ type: "assistant_audio", audio: chunk, sample_rate: 24000 }); });
    const first = chunkGain();
    // A fresh run of speech fades in and is prepared to fade out.
    expect(first.gain.setValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
    expect(first.gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));

    act(() => { socket.emitMessage({ type: "assistant_audio", audio: chunk, sample_rate: 24000 }); });
    const second = chunkGain();
    // Seamless continuation: no fade-in, and the predecessor's fade-out is undone.
    expect(second.gain.setValueAtTime).not.toHaveBeenCalledWith(0, expect.any(Number));
    expect(first.gain.cancelScheduledValues).toHaveBeenCalledTimes(1);

    context.currentTime = 5; // the queue ran dry
    act(() => { socket.emitMessage({ type: "assistant_audio", audio: chunk, sample_rate: 24000 }); });
    expect(chunkGain().gain.setValueAtTime).toHaveBeenCalledWith(0, expect.any(Number));
    expect(second.gain.cancelScheduledValues).not.toHaveBeenCalled();
  });

  it("stops all queued audio on native interruption and cannot resume from a stale timeout", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-3.8-live",
      providerModelCatalog: {
        Google: { defaultModel: "gemini-3.8-live", availableModels: ["gemini-3.8-live"] },
      },
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "Google", model: "gemini-3.8-live", voice: "Puck" });
      socket.emitMessage({ type: "user_transcript", text: "Tell me a story", turn_id: "old" });
      socket.emitMessage({ type: "assistant_text", text: "Once upon a time", turn_id: "old" });
      for (let i = 0; i < 3; i++) {
        socket.emitMessage({ type: "assistant_audio", audio: "AAA=", sample_rate: 24000, turn_id: "old" });
      }
    });
    expect(FakeAudioContext.bufferSources).toHaveLength(3);
    vi.useFakeTimers();
    try {
      act(() => {
        // A confirmed native event must also retire any older pending hint.
        socket.emitMessage({ type: "interruption_pending", candidate_id: "hint", provider: "Google", interrupted_turn_id: "old" });
        socket.emitMessage({ type: "interrupted", candidate_id: "native", turn_id: "old", interrupted: true });
      });
      for (const source of FakeAudioContext.bufferSources) {
        expect(source.stop).toHaveBeenCalledTimes(1);
      }
      expect(result.current.voiceChatAssistantSpeaking).toBe(false);
      expect(result.current.voiceChatInterruptionState.phase).toBe("interrupted");
      act(() => { vi.advanceTimersByTime(3000); });
      expect(socket.sent.some(p => typeof p === "string" && p.includes("interruption_timeout"))).toBe(false);
      act(() => {
        socket.emitMessage({ type: "assistant_audio", audio: "AAA=", sample_rate: 24000, turn_id: "old" });
        socket.emitMessage({ type: "interruption_decision", candidate_id: "hint", classification: "BACKCHANNEL" });
      });
      expect(FakeAudioContext.bufferSources).toHaveLength(3);
      expect(result.current.voiceChatInterruptionState.phase).toBe("interrupted");
      act(() => {
        socket.emitMessage({ type: "user_transcript", text: "Now cats", turn_id: "new" });
        socket.emitMessage({ type: "assistant_audio", audio: "AAA=", sample_rate: 24000, turn_id: "new" });
      });
      expect(FakeAudioContext.bufferSources).toHaveLength(4);
      expect(FakeAudioContext.gains[0].gain.value).toBe(1);
      expect(result.current.voiceChatMessages.filter(m => m.role === "assistant")[0].interrupted).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("sends the real Cloud model with avatar mode and delivers every video packet in order", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["AgentPlatform"],
      preferredProvider: "AgentPlatform", preferredModel: "gemini-3.8-live",
      providerModelCatalog: { AgentPlatform: { defaultModel: "gemini-3.8-live", availableModels: ["gemini-3.8-live"] } },
    }));
    act(() => {
      result.current.onAvatarEnabledChange(true);
      result.current.onAvatarNameChange("  Ben  ");
      result.current.onVoiceChange("Kore");
      result.current.onAccentChange("en-GB");
    });
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    expect(new URL(socket.url).searchParams.get("model")).toBe("gemini-3.8-live");
    expect(new URL(socket.url).searchParams.get("avatar_name")).toBe("Ben");
    expect(new URL(socket.url).searchParams.get("voice")).toBe("Kore");
    expect(new URL(socket.url).searchParams.get("accent")).toBe("en-GB");
    const packets: string[] = [];
    const reset = vi.fn();
    result.current.voiceChatVideoStream.addEventListener("frame", (e) => packets.push((e as MessageEvent).data.data));
    result.current.voiceChatVideoStream.addEventListener("reset", reset);
    result.current.voiceChatVideoStream.addEventListener("interrupt", reset);
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "AgentPlatform", model: "gemini-3.8-live", voice: "Puck", mode: "live_avatar" });
      socket.emitMessage({ type: "assistant_video_frame", mime_type: "video/mp4", data: "first" });
      socket.emitMessage({ type: "assistant_video_frame", mime_type: "video/mp4", data: "second" });
      socket.emitMessage({ type: "interrupted" });
    });
    expect(packets).toEqual(["first", "second"]);
    expect(reset).toHaveBeenCalled();
    await act(async () => { await result.current.onToggleRecording(); });
    expect(reset.mock.calls.length).toBeGreaterThan(1);
  });

  it("recovers a persisted AI Studio avatar alias onto Cloud avatar mode", () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["Google", "AgentPlatform"],
      preferredProvider: "Google", preferredModel: "gemini-3.8-live-avatar",
    }));
    expect(result.current.voiceChatProvider).toBe("AgentPlatform");
    expect(result.current.voiceChatModel).toBe("gemini-live-1");
    expect(result.current.voiceChatLiveAvatar).toBe(true);
  });

  it("starts typed realtime chat with the latest avatar, voice and accent and cleans up on history switch", async () => {
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(), providerOptions: ["AgentPlatform"],
      preferredProvider: "AgentPlatform", preferredModel: "gemini-3.8-live",
      providerModelCatalog: { AgentPlatform: { defaultModel: "gemini-3.8-live", availableModels: ["gemini-3.8-live"] } },
    }));
    const start = result.current.startRecordingWithInitialPrompt;
    act(() => {
      result.current.onAvatarEnabledChange(true);
      result.current.onAvatarNameChange("Ben");
      result.current.onVoiceChange("Kore");
      result.current.onAccentChange("en-AU");
    });
    await act(async () => { await start("Hello"); });
    const socket = FakeWebSocket.instances[0];
    const url = new URL(socket.url);
    expect(url.searchParams.get("voice")).toBe("Kore");
    expect(url.searchParams.get("avatar_name")).toBe("Ben");
    expect(url.searchParams.get("accent")).toBe("en-AU");
    const reset = vi.fn();
    result.current.voiceChatVideoStream.addEventListener("reset", reset);
    act(() => {
      socket.emitOpen();
      result.current.replaceSession([{ role: "user", content: "Earlier conversation" }], "earlier-group");
    });
    expect(reset).toHaveBeenCalledOnce();
    expect(result.current.voiceChatRecording).toBe(false);
    expect(result.current.voiceChatConnected).toBe(false);
    act(() => socket.emitMessage({ type: "assistant_text", text: "Late reply" }));
    expect(result.current.voiceChatMessages.map(m => m.content)).toEqual(["Earlier conversation"]);
  });

  it("ducks on a candidate, resumes backchannels, and archives confirmed interruptions", async () => {
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-interruption");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["OpenAI"],
        preferredProvider: "OpenAI",
        preferredModel: "gpt-realtime-2",
        providerModelCatalog: {
          OpenAI: { defaultModel: "gpt-realtime-2", availableModels: ["gpt-realtime-2"] },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "OpenAI", model: "gpt-realtime-2", voice: "alloy" });
      socket.emitMessage({ type: "user_transcript", text: "继续解释", turn_id: "voice-turn-1" });
      socket.emitMessage({ type: "assistant_text", text: "这是还没说完的回答", turn_id: "voice-turn-1" });
      socket.emitMessage({
        type: "tool_call_started",
        tool_name: "search_web",
        turn_id: "voice-turn-1",
        tool_call_id: "voice-tool-interrupted",
        provider_call_id: "provider-tool-interrupted",
        route: "native",
        query: "interrupted query",
        message: "正在搜索相关资料...",
      });
      socket.emitMessage({
        type: "interruption_pending",
        candidate_id: "interruption-1",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-1",
      });
    });

    expect(result.current.voiceChatInterruptionState.phase).toBe("evaluating");
    expect(result.current.voiceChatAgentToolStatus).toBe("正在搜索相关资料...");
    expect(FakeAudioContext.gains[0].gain.value).toBe(0.18);

    act(() => {
      socket.emitMessage({
        type: "interruption_decision",
        candidate_id: "interruption-1",
        classification: "BACKCHANNEL",
        rule: "backchannel_pattern:^嗯(嗯)?$",
        decision: "resume",
        transcript: "嗯嗯",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-1",
        elapsed_ms: 37,
      });
    });

    expect(result.current.voiceChatMessages).toHaveLength(0);
    expect(result.current.voiceChatReply).toBe("这是还没说完的回答");
    expect(result.current.voiceChatMetrics.falseInterruptionRate).toBe(1);
    expect(FakeAudioContext.gains[0].gain.value).toBe(1);

    await act(async () => {
      socket.emitMessage({
        type: "assistant_audio",
        audio: "AAA=",
        encoding: "pcm_s16le",
        sample_rate: 24000,
        turn_id: "voice-turn-1",
        first_audio_ms: 84,
      });
      socket.emitMessage({
        type: "interruption_pending",
        candidate_id: "interruption-2",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-1",
      });
      socket.emitMessage({
        type: "interruption_decision",
        candidate_id: "interruption-2",
        classification: "TRUE_BARGE_IN",
        rule: "non_backchannel_speech",
        decision: "cancel",
        transcript: "等一下",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-1",
        elapsed_ms: 42,
        stop_latency_ms: 42,
      });
      await Promise.resolve();
    });

    expect(FakeAudioContext.bufferSources[0].stop).toHaveBeenCalledTimes(1);
    expect(
      socket.sent.some(
        (payload) => typeof payload === "string" && payload.includes('"type":"interruption_client_stopped"')
      )
    ).toBe(true);
    expect(result.current.voiceChatMessages).toHaveLength(0);

    act(() => {
      socket.emitMessage({
        type: "interrupted",
        candidate_id: "interruption-2",
        turn_id: "voice-turn-1",
        interrupted: true,
        stop_latency_ms: 42,
      });
    });

    expect(result.current.voiceChatAssistantInterrupted).toBe(true);
    expect(result.current.voiceChatAgentToolStatus).toBe("");
    expect(result.current.voiceChatAgentRunMeta).toBe("");
    expect(result.current.voiceChatAgentSources).toEqual([]);
    expect(result.current.voiceChatMetrics.firstAudioMs).toBe(84);
    expect(result.current.voiceChatMetrics.decisionCount).toBe(2);
    expect(result.current.voiceChatMetrics.falseInterruptionRate).toBe(0.5);
    expect(result.current.voiceChatMetrics.interruptionStopMs).not.toBeNull();
    expect(FakeAudioContext.bufferSources[0].stop).toHaveBeenCalledTimes(1);
    expect(result.current.voiceChatMessages).toEqual([
      expect.objectContaining({ role: "user", content: "继续解释", turnId: "voice-turn-1" }),
      expect.objectContaining({
        role: "assistant",
        content: "这是还没说完的回答",
        turnId: "voice-turn-1",
        interrupted: true,
      }),
    ]);

    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "现在继续", turn_id: "voice-turn-2" });
      socket.emitMessage({ type: "assistant_text", text: "这是新一轮", turn_id: "voice-turn-2" });
      socket.emitMessage({
        type: "interrupted",
        candidate_id: "interruption-2",
        turn_id: "voice-turn-1",
        interrupted: true,
      });
      socket.emitMessage({ type: "turn_complete", turn_id: "voice-turn-1", interrupted: true });
    });

    expect(result.current.voiceChatReply).toBe("这是新一轮");
    expect(result.current.voiceChatMessages).toHaveLength(2);
    expect(result.current.voiceChatAssistantInterrupted).toBe(false);
  });

  it("recovers while timeout is pending and still accepts the authoritative decision", async () => {
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-timeout");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["OpenAI"],
        preferredProvider: "OpenAI",
        preferredModel: "gpt-realtime-2",
        providerModelCatalog: {
          OpenAI: { defaultModel: "gpt-realtime-2", availableModels: ["gpt-realtime-2"] },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "OpenAI", model: "gpt-realtime-2", voice: "alloy" });
      socket.emitMessage({ type: "user_transcript", text: "解释一下", turn_id: "voice-turn-timeout" });
      socket.emitMessage({ type: "assistant_text", text: "正在回答", turn_id: "voice-turn-timeout" });
      socket.emitMessage({
        type: "assistant_audio",
        audio: "AAA=",
        encoding: "pcm_s16le",
        sample_rate: 24000,
        turn_id: "voice-turn-timeout",
      });
      socket.emitMessage({
        type: "interruption_pending",
        candidate_id: "interruption-timeout",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-timeout",
      });
    });
    expect(result.current.voiceChatInterruptionState.phase).toBe("evaluating");

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2600));
    });

    expect(result.current.voiceChatInterruptionState.phase).toBe("idle");
    expect(FakeAudioContext.gains[0].gain.value).toBe(1);
    expect(
      socket.sent.some(
        (payload) => typeof payload === "string" && payload.includes('"type":"interruption_timeout"')
      )
    ).toBe(true);

    act(() => {
      socket.emitMessage({
        type: "interruption_decision",
        candidate_id: "interruption-timeout",
        classification: "TRUE_BARGE_IN",
        rule: "non_backchannel_speech",
        decision: "cancel",
        transcript: "等一下",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-timeout",
        elapsed_ms: 2800,
      });
      socket.emitMessage({
        type: "interrupted",
        candidate_id: "interruption-timeout",
        turn_id: "voice-turn-timeout",
        interrupted: true,
      });
    });

    expect(FakeAudioContext.bufferSources[0].stop).toHaveBeenCalledTimes(1);
    expect(result.current.voiceChatInterruptionState.phase).toBe("interrupted");
    expect(result.current.voiceChatAssistantInterrupted).toBe(true);
    expect(result.current.voiceChatMetrics.interruptionStopMs).not.toBeNull();
    expect(result.current.voiceChatMessages).toEqual([
      expect.objectContaining({ role: "user", content: "解释一下", turnId: "voice-turn-timeout" }),
      expect.objectContaining({
        role: "assistant",
        content: "正在回答",
        turnId: "voice-turn-timeout",
        interrupted: true,
      }),
    ]);
  }, 5000);

  it("does not schedule stale audio after interruption while the audio context resumes", async () => {
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-resume-race");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["OpenAI"],
        preferredProvider: "OpenAI",
        preferredModel: "gpt-realtime-2",
        providerModelCatalog: {
          OpenAI: { defaultModel: "gpt-realtime-2", availableModels: ["gpt-realtime-2"] },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];
    const context = FakeAudioContext.instances[0];
    let finishResume: (() => void) | undefined;
    const resumePromise = new Promise<void>((resolve) => {
      finishResume = resolve;
    });
    context.state = "suspended";
    context.resume = vi.fn(() => resumePromise);

    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "OpenAI", model: "gpt-realtime-2", voice: "alloy" });
      socket.emitMessage({ type: "user_transcript", text: "解释一下", turn_id: "voice-turn-race" });
      socket.emitMessage({
        type: "assistant_audio",
        audio: "AAA=",
        encoding: "pcm_s16le",
        sample_rate: 24000,
        turn_id: "voice-turn-race",
      });
      socket.emitMessage({
        type: "interruption_pending",
        candidate_id: "interruption-race",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-race",
      });
      socket.emitMessage({
        type: "interruption_decision",
        candidate_id: "interruption-race",
        classification: "TRUE_BARGE_IN",
        rule: "non_backchannel_speech",
        decision: "cancel",
        transcript: "等一下",
        provider: "OpenAI",
        interrupted_turn_id: "voice-turn-race",
        elapsed_ms: 30,
      });
    });

    await act(async () => {
      finishResume?.();
      await resumePromise;
    });

    expect(context.resume).toHaveBeenCalledTimes(1);
    expect(FakeAudioContext.bufferSources).toHaveLength(0);
  });

  it.each(["qwen3.5-livetranslate-flash-realtime", "qwen3.8-livetranslate-flash-realtime"])("handles %s streaming without duplicating messages or previews", async (model) => {
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-livetranslate");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage: createFormatErrorMessageStub(),
        providerOptions: ["DashScope"],
        preferredProvider: "DashScope",
        preferredModel: model,
        providerModelCatalog: {
          DashScope: {
            defaultModel: model,
            availableModels: [model],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });
    const socket = FakeWebSocket.instances[0];

    act(() => {
      socket.emitOpen();
      socket.emitMessage({
        type: "session_open",
        provider: "DashScope",
        model,
        voice: "Tina",
        mode: "live_translate",
      });
      // Source ASR arrives
      socket.emitMessage({
        type: "user_transcript",
        text: "今天的太阳好大",
        turn_id: "lt-turn-1",
      });
      // First confirmed translation chunk arrives
      socket.emitMessage({
        type: "assistant_text",
        text: "今日の太陽、",
        turn_id: "lt-turn-1",
      });
      // Speculative preview (stash) arrives
      socket.emitMessage({
        type: "translation_preview",
        text: "今日の太陽、",
        tentative: "すごく大きいですね。",
        turn_id: "lt-turn-1",
      });
      // Final confirmed translation chunk arrives
      socket.emitMessage({
        type: "assistant_text",
        text: "すごく大きいですね。",
        turn_id: "lt-turn-1",
      });
      // Turn complete arrives
      socket.emitMessage({
        type: "turn_complete",
        turn_id: "lt-turn-1",
      });
    });

    expect(result.current.voiceChatMessages).toEqual([
      expect.objectContaining({ role: "user", content: "今天的太阳好大", turnId: "lt-turn-1" }),
      expect.objectContaining({
        role: "assistant",
        content: "今日の太陽、すごく大きいですね。",
        turnId: "lt-turn-1",
      }),
    ]);
    expect(result.current.voiceChatReply).toBe("");
    expect(result.current.voiceChatTranscript).toBe("");
  });

  it("keeps the 3.8 socket alive on stop until the final translation is flushed", async () => {
    const model = "qwen3.8-livetranslate-flash-realtime";
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage: createFormatErrorMessageStub(),
      providerOptions: ["DashScope"], preferredProvider: "DashScope", preferredModel: model,
      providerModelCatalog: { DashScope: { defaultModel: model, availableModels: [model] } },
    }));
    await act(async () => { await result.current.onToggleRecording(); });
    const socket = FakeWebSocket.instances[0];
    act(() => {
      socket.emitOpen();
      socket.emitMessage({ type: "session_open", provider: "DashScope", model, voice: "Tina", mode: "live_translate" });
    });
    await act(async () => { await result.current.onToggleRecording(); });
    expect(socket.sent).toContain(JSON.stringify({ type: "stop" }));
    expect(socket.readyState).toBe(FakeWebSocket.OPEN);
    expect(result.current.voiceChatBusy).toBe(true);
    act(() => {
      socket.emitMessage({ type: "user_transcript", text: "再见", final: true, item_id: "last" });
      socket.emitMessage({ type: "assistant_text", text: "Bye" });
      socket.emitMessage({ type: "assistant_text", text: " bye" });
      socket.emitMessage({ type: "turn_complete" });
      socket.emitMessage({ type: "session_finished" });
    });
    expect(result.current.voiceChatMessages).toEqual(expect.arrayContaining([
      expect.objectContaining({ role: "assistant", content: "Bye bye" }),
    ]));
    expect(socket.readyState).toBe(FakeWebSocket.CLOSED);
    expect(result.current.voiceChatBusy).toBe(false);
  });

  it("correctly resolves Doubao provider and defaults to doubao-realtime model and voice", () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope", "Doubao"],
        preferredProvider: "Doubao",
        preferredModel: "doubao-realtime",
        providerModelCatalog: {
          Doubao: {
            defaultModel: "doubao-realtime",
            availableModels: ["doubao-realtime"],
          },
          DashScope: {
            defaultModel: "qwen3.5-omni-plus-realtime",
            availableModels: ["qwen3.5-omni-plus-realtime"],
          },
        },
      })
    );

    expect(result.current.voiceChatProvider).toBe("Doubao");
    expect(result.current.voiceChatModel).toBe("doubao-realtime");
    expect(result.current.voiceChatVoice).toBe("zh_female_vv_jupiter_bigtts");
  });

  it("keeps Duplex text out of the timeline and avoids starting a microphone session", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    const { result } = renderHook(() => useVoiceChat({
      formatErrorMessage,
      providerOptions: ["Google"],
      preferredProvider: "Google",
      preferredModel: "gemini-live-duplex-1",
      providerModelCatalog: {},
    }));
    await act(async () => {
      await result.current.startRecordingWithInitialPrompt("draft");
      expect(result.current.sendTextMessage("draft")).toBe(false);
    });
    expect(result.current.voiceChatError).toContain("Duplex");
    expect(result.current.voiceChatMessages).toHaveLength(0);
    expect(FakeWebSocket.instances).toHaveLength(0);
  });

  it("sends text and image attachments over websocket and updates conversation messages", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-multimodal");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.1-flash-live-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.1-flash-live-preview",
            availableModels: ["gemini-3.1-flash-live-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeDefined();

    act(() => {
      ws.emitOpen();
      ws.emitMessage({ type: "session_open", model: "gemini-3.1-flash-live-preview" });
    });

    expect(result.current.voiceChatConnected).toBe(true);

    // Send plain text message
    act(() => {
      const sent = result.current.sendTextMessage("这是文字测试");
      expect(sent).toBe(true);
    });

    expect(ws.sent).toContain(JSON.stringify({ type: "text_input", text: "这是文字测试" }));
    expect(result.current.voiceChatMessages).toHaveLength(1);
    expect(result.current.voiceChatMessages[0].content).toBe("这是文字测试");

    // Send image attachment message
    act(() => {
      const sent = result.current.sendTextMessage("看这张图片", [
        { name: "test.png", content: "[Image]", type: "image", mimeType: "image/png", dataUrl: "data:image/png;base64,ABC" },
      ]);
      expect(sent).toBe(true);
    });

    expect(ws.sent).toContain(
      JSON.stringify({
        type: "media_input",
        media_type: "image",
        mime_type: "image/png",
        data: "data:image/png;base64,ABC",
        text: "看这张图片",
      })
    );
    expect(result.current.voiceChatMessages).toHaveLength(2);
    expect(result.current.voiceChatMessages[1].content).toBe("看这张图片");
    expect(result.current.voiceChatMessages[1].attachments).toHaveLength(1);
  });

  it("sends a recall command with the query over the websocket", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-recall");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.1-flash-live-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.1-flash-live-preview",
            availableModels: ["gemini-3.1-flash-live-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeDefined();

    act(() => {
      ws.emitOpen();
      ws.emitMessage({ type: "session_open", model: "gemini-3.1-flash-live-preview" });
    });

    act(() => {
      const sent = result.current.recallMemory("上次聊的重点工作");
      expect(sent).toBe(true);
    });

    expect(ws.sent).toContain(
      JSON.stringify({ type: "recall", query: "上次聊的重点工作" })
    );
  });

  it("renders explicit zero-hit memory_context as 'no matching memories found'", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    ensureEverMemConversationGroupIdMock.mockResolvedValue("voice-group-recall-miss");
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["Google"],
        preferredProvider: "Google",
        preferredModel: "gemini-3.1-flash-live-preview",
        providerModelCatalog: {
          Google: {
            defaultModel: "gemini-3.1-flash-live-preview",
            availableModels: ["gemini-3.1-flash-live-preview"],
          },
        },
      })
    );

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeDefined();

    act(() => {
      ws.emitOpen();
      ws.emitMessage({ type: "session_open", model: "gemini-3.1-flash-live-preview" });
    });

    act(() => {
      ws.emitMessage({
        type: "memory_context",
        memories_retrieved: 0,
        local_pending_count: 0,
        cloud_count: 0,
        attempted: true,
        explicit: true,
        query: "上次聊的",
      });
    });

    expect(result.current.voiceChatMemorySourceStatus).toContain("没有找到相关记忆");
  });

  it("exposes reactive micAnalyser and assistantAnalyser instances on session start and clears them on stop", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        preferredProvider: "Google",
        preferredModel: "gemini-3.1-flash-live-preview",
      })
    );

    expect(result.current.micAnalyser).toBeNull();
    expect(result.current.assistantAnalyser).toBeNull();

    await act(async () => {
      await result.current.onToggleRecording();
    });

    const ws = FakeWebSocket.instances[0];
    expect(ws).toBeDefined();

    act(() => {
      ws.emitOpen();
      ws.emitMessage({ type: "session_open", model: "gemini-3.1-flash-live-preview" });
    });

    expect(result.current.voiceChatConnected).toBe(true);
    expect(result.current.micAnalyser).not.toBeNull();
    expect(result.current.assistantAnalyser).not.toBeNull();

    await act(async () => {
      await result.current.onToggleRecording();
    });

    expect(result.current.voiceChatConnected).toBe(false);
    expect(result.current.micAnalyser).toBeNull();
    expect(result.current.assistantAnalyser).toBeNull();
  });

  it("initializes and switches to Gradium with default Emma voice", async () => {
    const formatErrorMessage = createFormatErrorMessageStub();
    const { result } = renderHook(() =>
      useVoiceChat({
        formatErrorMessage,
        providerOptions: ["DashScope", "Gradium"],
        preferredProvider: "Gradium",
        preferredModel: "gradium-realtime",
      })
    );

    expect(result.current.voiceChatProvider).toBe("Gradium");
    expect(result.current.voiceChatModel).toBe("gradium-realtime");
    expect(result.current.voiceChatVoice).toBe("YTpq7expH9539ERJ");
    expect(result.current.voiceChatVoiceLabel).toContain("Emma");

    act(() => {
      result.current.onProviderChange("Gradium");
    });
    expect(result.current.voiceChatVoice).toBe("YTpq7expH9539ERJ");
  });
});
