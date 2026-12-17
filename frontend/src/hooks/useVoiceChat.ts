import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildVoiceChatSessionConfig,
  buildVoiceChatWebSocketUrl,
  clearPersistedEverMemConversationGroupId,
  ensureEverMemConversationGroupId,
  fetchVoiceAgentMetricsSummary,
  fetchVoiceAgentSession,
  getPersistedEverMemConversationGroupId,
  listVoiceAgentSessions,
  persistEverMemConversationGroupId,
  type ChatMessage,
  type ChatAttachment,
  type CoachConfig,
  type CoachFeedback,
  deleteCoachFeedback,
  saveLearningItem,
  type LearningItemKind,
  type VoiceAgentSource,
  type VoiceAgentSessionHistory,
  type VoiceAgentSessionHistoryDetailResponse,
  type VoiceAgentMetricsSummary,
  type VoiceChatServerEvent,
  type VoiceAgentToolRecord,
} from "../api";
import { createInlineTranslator } from "../i18n";
import { createMessageId, ensureMessageIds } from "../utils/messageId";
import {
  coachCardsActive,
  coachSupportedModel,
  coachTextKey,
  COACH_CONFIG_EVENT,
  readStoredCoachConfig,
  tutorPromptKey,
  writeStoredCoachConfig,
} from "../utils/speakingCoach";
import {
  DASHSCOPE_PROVIDER,
  DEFAULT_DASHSCOPE_MODEL,
  DEFAULT_PERSONAPLEX_VOICE,
  DOUBAO_PROVIDER,
  DOUBAO_REALTIME_VOICES,
  EMPTY_VOICE_CHAT_METRICS,
  GOOGLE_PROVIDER,
  AGENT_PLATFORM_PROVIDER,
  GOOGLE_REALTIME_VOICES,
  GLM4VOICE_PROVIDER,
  CARTESIA_PROVIDER,
  CARTESIA_REALTIME_VOICES,
  GRADIUM_PROVIDER,
  GRADIUM_REALTIME_VOICES,
  DEFAULT_MOSS_VOICE,
  MOSS_PROVIDER,
  MOSS_REALTIME_VOICES,
  OPENAI_PROVIDER,
  OPENAI_REALTIME_VOICES,
  PERSONAPLEX_PROVIDER,
  PERSONAPLEX_REALTIME_VOICES,
  QWEN_AUDIO_31_VOICES,
  QWEN_AUDIO_VOICES,
  QWEN_LIVETRANSLATE_VOICES,
  QWEN_OMNI_REALTIME_VOICES,
  QWEN_OMNI_38_REALTIME_VOICES,
  TAVUS_PROVIDER,
  VERCEL_PROVIDER,
  buildToolMeta,
  decodeBase64Pcm,
  encodePcm16k,
  endsWithSentencePunctuation,
  formatLiveTranslateLanguageOptions,
  formatRealtimeVoiceOptions,
  getAudioContextCtor,
  isLiveTranslateModel,
  isGoogleDuplexModel,
  isQwenAudio31Model,
  isQwenAudioModel,
  isRealtimeVoiceModel,
  supportsLiveAvatar,
  isTranscriptContinuation,
  appendAssistantDelta,
  mergeAssistantText,
  normalizeVoiceCaptureError,
  resolveDefaultModel,
  resolveRealtimeModelOptions,
  resolveRealtimeProvider,
  shouldCoalesceLiveTranslateSegment,
  isCJKPredominant,
  type Options,
  type TranslationMode,
  type VoiceChatInterruptionState,
  type VoiceChatMetrics
} from "./useVoiceChatHelpers";
import { serializeSelectionTrace, traceSelection } from "./voiceSelectionTrace";
import { IS_HOSTED_BUILD, publishHostedBalance } from "../hosted";
import { GEMINI_LIVE_ACCENTS, supportsRealtimeAccent } from "../utils/geminiLivePreferences";
import useLiveScreenShare from "./useLiveScreenShare";
import { supportsLiveScreenShare } from "../utils/liveScreenShare";

export type VoiceChatCanvasData = {
  code: string;
  mode: "react" | "html";
  title: string;
};

/** An early coach review only belongs to a turn committed shortly after it. */
const COACH_PENDING_TTL_MS = 30_000;

// Assistant audio scheduling: headroom before a fresh run of speech, and the
// fade applied at the edges of playback gaps to avoid clicks.
const PLAYBACK_START_LEAD_SECONDS = 0.2;
const PLAYBACK_FADE_SECONDS = 0.004;
const PLAYBACK_STOP_FADE_SECONDS = 0.012;
const PLAYBACK_OUTPUT_LATENCY_SECONDS = 0.08;
// Vercel runs server VAD on whatever the mic sends; on loudspeakers the
// AI's own voice leaks back and trips false barge-ins. While it is talking,
// mic frames are held back unless local speech is detected. The pre-roll
// keeps the onset of a real interruption.
const VERCEL_ECHO_GATE_PREROLL_FRAMES = 6;

type PlaybackStatsContext = AudioContext & {
  playbackStats?: { underrunEvents: number; underrunDuration: number; totalDuration: number; averageLatency: number; maximumLatency: number };
};

// Underruns are what the user hears as a buzz; log them server-side so a
// report can be checked against numbers instead of a screen recording.
function sendPlaybackStats(ws: WebSocket, context: AudioContext | null) {
  const stats = (context as PlaybackStatsContext | null)?.playbackStats;
  if (!stats || ws.readyState !== WebSocket.OPEN) {
    return;
  }
  ws.send(JSON.stringify({
    type: "audio_stats",
    underrunEvents: stats.underrunEvents,
    underrunDuration: stats.underrunDuration,
    totalDuration: stats.totalDuration,
    averageLatency: stats.averageLatency,
    maximumLatency: stats.maximumLatency,
    baseLatency: context?.baseLatency,
  }));
}

export default function useVoiceChat({
  formatErrorMessage,
  providerOptions = [],
  providerModelCatalog = {},
  preferredProvider,
  preferredModel,
  language = "zh-CN",
}: Options) {
  const t = createInlineTranslator(language);
  const resolvedProviders = useMemo(
    () => [
      DASHSCOPE_PROVIDER,
      GOOGLE_PROVIDER,
      AGENT_PLATFORM_PROVIDER,
      TAVUS_PROVIDER,
      VERCEL_PROVIDER,
      DOUBAO_PROVIDER,
      CARTESIA_PROVIDER,
      GRADIUM_PROVIDER,
      MOSS_PROVIDER,
      OPENAI_PROVIDER,
      PERSONAPLEX_PROVIDER,
      GLM4VOICE_PROVIDER,
    ].filter(p => providerOptions.includes(p)),
    [providerOptions],
  );

  const initialProvider = resolveRealtimeProvider(preferredProvider, resolvedProviders);
  // The selection sync effect only sees subsequent changes. Honor a saved
  // voice selection on first mount when the provider still offers it.
  const initialModel = preferredProvider === initialProvider && preferredModel &&
    resolveRealtimeModelOptions(initialProvider, providerModelCatalog).includes(preferredModel)
    ? preferredModel
    : resolveDefaultModel(initialProvider, providerModelCatalog);
  const [voiceChatProvider, setVoiceChatProvider] = useState(initialProvider);
  const [voiceChatModel, setVoiceChatModel] = useState(initialModel);
  const [voiceChatAvatarEnabled, setVoiceChatAvatarEnabled] = useState(false);
  const [voiceChatAvatarName, setVoiceChatAvatarName] = useState(() => {
    try {
      return localStorage.getItem("vs_live_avatar_name") || "Ben";
    } catch {
      return "Ben";
    }
  });
  const handleAvatarNameChange = useCallback((name: string) => {
    setVoiceChatAvatarName(name);
    try {
      localStorage.setItem("vs_live_avatar_name", name);
    } catch {
      // Ignore storage errors in restricted contexts
    }
  }, []);
  const [voiceChatCoachConfig, setVoiceChatCoachConfigState] = useState<CoachConfig>(readStoredCoachConfig);
  const coachConfigRef = useRef(voiceChatCoachConfig);
  // Reviews arrive asynchronously, possibly before the user turn is committed
  // to the message list. Only such early reviews wait here (keyed by
  // normalized utterance text); each is consumed once and expires, so a later
  // identical sentence can never inherit an old review.
  const coachFeedbackByTextRef = useRef(new Map<string, { feedback: CoachFeedback; receivedAt: number }>());
  const voiceChatVideoStream = useMemo(() => new EventTarget(), []);
  const voiceChatAvatarSupported = supportsLiveAvatar(voiceChatProvider, voiceChatModel);
  const voiceChatLiveAvatar = voiceChatAvatarSupported && voiceChatAvatarEnabled;
  const [voiceChatAccent, setVoiceChatAccent] = useState("");
  const [voiceChatVoice, setVoiceChatVoice] = useState(
    initialProvider === DASHSCOPE_PROVIDER
      ? (isQwenAudio31Model(initialModel) ? "longanqian_v3.1"
        : isQwenAudioModel(initialModel) ? "longanqian"
        : "Tina")
      : initialProvider === OPENAI_PROVIDER ? "alloy"
      : initialProvider === DOUBAO_PROVIDER ? "zh_female_vv_jupiter_bigtts"
      : initialProvider === CARTESIA_PROVIDER ? "f786b574-daa5-4673-aa0c-cbe3e8534c02"
      : initialProvider === GRADIUM_PROVIDER ? "YTpq7expH9539ERJ"
      : initialProvider === MOSS_PROVIDER ? DEFAULT_MOSS_VOICE
      : "Puck"
  );
  const [voiceChatTranslationMode, setVoiceChatTranslationMode] = useState<TranslationMode>("bidirectional");
  const [voiceChatSourceLanguageCode, setVoiceChatSourceLanguageCode] = useState("zh-Hans");
  const [voiceChatTargetLanguageCode, setVoiceChatTargetLanguageCode] = useState("en");
  const [voiceChatEchoTargetLanguage, setVoiceChatEchoTargetLanguage] = useState(true);
  const [voiceChatEnableVoiceClone, setVoiceChatEnableVoiceClone] = useState(false);
  const [voiceChatVoiceCloneFrequency, setVoiceChatVoiceCloneFrequency] = useState<"once" | "always" | "never">("once");
  const [voiceChatBusy, setVoiceChatBusy] = useState(false);
  const [voiceChatRecording, setVoiceChatRecording] = useState(false);
  const [voiceChatSupported, setVoiceChatSupported] = useState(true);
  const [voiceChatStatus, setVoiceChatStatus] = useState(
    t("点击开始实时语音聊天", "Click to start realtime voice chat")
  );
  const [voiceChatError, setVoiceChatError] = useState("");
  const [voiceChatTranscript, setVoiceChatTranscript] = useState("");
  const [voiceChatTranscriptIsInterim, setVoiceChatTranscriptIsInterim] = useState(false);
  const [voiceChatReply, setVoiceChatReply] = useState("");
  const [voiceChatMessages, setVoiceChatMessages] = useState<ChatMessage[]>([]);
  const voiceChatMessagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    voiceChatMessagesRef.current = voiceChatMessages;
  }, [voiceChatMessages]);
  const [voiceChatConnected, setVoiceChatConnected] = useState(false);
  const [voiceChatMemoriesRetrieved, setVoiceChatMemoriesRetrieved] = useState(0);
  const [voiceChatMemoryWriteStatus, setVoiceChatMemoryWriteStatus] = useState("");
  const [voiceChatMemorySourceStatus, setVoiceChatMemorySourceStatus] = useState("");
  const [voiceChatMemoryScope, setVoiceChatMemoryScope] = useState("");
  const [voiceChatAgentToolStatus, setVoiceChatAgentToolStatus] = useState("");
  const [voiceChatAgentSources, setVoiceChatAgentSources] = useState<VoiceAgentSource[]>([]);
  const [voiceChatAgentRunMeta, setVoiceChatAgentRunMeta] = useState("");
  const [voiceChatInterruptionState, setVoiceChatInterruptionState] =
    useState<VoiceChatInterruptionState>({ phase: "idle" });
  const [voiceChatAssistantInterrupted, setVoiceChatAssistantInterrupted] = useState(false);
  const [voiceChatAssistantSpeaking, setVoiceChatAssistantSpeaking] = useState(false);
  const [voiceChatMuted, setVoiceChatMuted] = useState(false);
  const [voiceChatDuration, setVoiceChatDuration] = useState(0);
  const [voiceChatMetrics, setVoiceChatMetrics] = useState<VoiceChatMetrics>(EMPTY_VOICE_CHAT_METRICS);
  const [voiceChatMemoryGroupId, setVoiceChatMemoryGroupId] = useState(
    () => getPersistedEverMemConversationGroupId("voice_chat")
  );
  const [voiceAgentHistorySessions, setVoiceAgentHistorySessions] = useState<VoiceAgentSessionHistory[]>([]);
  const [voiceAgentHistoryDetail, setVoiceAgentHistoryDetail] =
    useState<VoiceAgentSessionHistoryDetailResponse | null>(null);
  const [voiceAgentHistoryBusy, setVoiceAgentHistoryBusy] = useState(false);
  const [voiceAgentHistoryError, setVoiceAgentHistoryError] = useState("");
  const [voiceAgentHistoryExportText, setVoiceAgentHistoryExportText] = useState("");
  const [voiceAgentMetricsSummary, setVoiceAgentMetricsSummary] =
    useState<VoiceAgentMetricsSummary | null>(null);
  const [micAnalyser, setMicAnalyser] = useState<AnalyserNode | null>(null);
  const [assistantAnalyser, setAssistantAnalyser] = useState<AnalyserNode | null>(null);
  const [voiceChatCanvas, setVoiceChatCanvas] = useState<VoiceChatCanvasData | null>(null);

  const isMutedRef = useRef(false);
  isMutedRef.current = voiceChatMuted;

  const websocketRef = useRef<WebSocket | null>(null);

  const sendCoachConfig = useCallback((ws: WebSocket | null, config: CoachConfig) => {
    if (!ws || ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ type: "coach_config", coach: coachCardsActive(config) ? config : null }));
  }, []);

  // The coach lives in the realtime system prompt, which providers only take
  // at session start. Changing it mid-call reconnects (debounced, so a few
  // quick clicks cost one reconnect) instead of silently waiting for the
  // next call. null = no running session whose prompt could go stale.
  const sessionTutorKeyRef = useRef<string | null>(null);
  const coachRestartTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCoachRestartRef = useRef(false);
  // A muted learner stays muted across the reconnect.
  const canRetryDropRef = useRef(true);
  const pendingDropRestartRef = useRef(false);
  const restartMutedRef = useRef(false);
  const stopSessionRef = useRef<() => void>(() => {});

  const updateVoiceChatCoachConfig = useCallback((patch: Partial<CoachConfig>) => {
    const next = { ...coachConfigRef.current, ...patch };
    coachConfigRef.current = next;
    setVoiceChatCoachConfigState(next);
    writeStoredCoachConfig(next);
    if (!coachCardsActive(next)) coachFeedbackByTextRef.current.clear();
    sendCoachConfig(websocketRef.current, next);
    if (sessionTutorKeyRef.current === null) return;
    if (coachRestartTimerRef.current !== null) clearTimeout(coachRestartTimerRef.current);
    coachRestartTimerRef.current = setTimeout(() => {
      coachRestartTimerRef.current = null;
      const sessionKey = sessionTutorKeyRef.current;
      if (sessionKey === null || !websocketRef.current) return;
      if (sessionKey === tutorPromptKey(coachConfigRef.current)) return;
      pendingCoachRestartRef.current = true;
      restartMutedRef.current = isMutedRef.current;
      stopSessionRef.current();
      setVoiceChatStatus(
        coachConfigRef.current.tutor
          ? t("正在切换口语教练设置…", "Applying speaking coach settings…")
          : t("正在关闭口语教练…", "Turning off the speaking coach…")
      );
    }, 800);
  }, [sendCoachConfig, t]);

  // Settings outside the call UI (hosted "learning preferences") push changes here.
  useEffect(() => {
    const onCoachConfig = (event: Event) => {
      const patch = (event as CustomEvent<Partial<CoachConfig>>).detail;
      if (patch && typeof patch === "object") {
        updateVoiceChatCoachConfig(patch);
      }
    };
    window.addEventListener(COACH_CONFIG_EVENT, onCoachConfig);
    return () => window.removeEventListener(COACH_CONFIG_EVENT, onCoachConfig);
  }, [updateVoiceChatCoachConfig]);

  const dismissCoachFeedback = useCallback((id: number) => {
    for (const [key, item] of coachFeedbackByTextRef.current) {
      if (item.feedback.id === id) coachFeedbackByTextRef.current.delete(key);
    }
    setVoiceChatMessages((prev) =>
      prev.map((msg) => (msg.coach?.id === id ? { ...msg, coach: undefined } : msg))
    );
    void deleteCoachFeedback(id).catch(() => {
      // Best effort: the card is already hidden locally.
    });
  }, []);

  const saveCoachItem = useCallback(
    async (item: {
      text: string;
      kind: LearningItemKind;
      meaning?: string;
      context?: string;
      language?: string;
      sourceFeedbackId?: number;
    }) => {
      // Prefer the language the review was made in over the current setting.
      await saveLearningItem({ ...item, language: item.language || coachConfigRef.current.target_language });
    },
    []
  );

  const attachCoachFeedback = useCallback((feedback: CoachFeedback) => {
    const key = coachTextKey(feedback.user_text);
    if (!key) return;
    const committed = voiceChatMessagesRef.current.some(
      (msg) => msg.role === "user" && !msg.coach && coachTextKey(msg.content) === key
    );
    if (!committed) {
      const pending = coachFeedbackByTextRef.current;
      pending.delete(key);
      pending.set(key, { feedback, receivedAt: Date.now() });
      while (pending.size > 20) {
        const oldest = pending.keys().next().value;
        if (oldest === undefined) break;
        pending.delete(oldest);
      }
      return;
    }
    setVoiceChatMessages((prev) => {
      for (let i = prev.length - 1; i >= 0; i -= 1) {
        const msg = prev[i];
        if (msg.role !== "user" || msg.coach || coachTextKey(msg.content) !== key) continue;
        const next = [...prev];
        next[i] = { ...msg, coach: feedback };
        return next;
      }
      return prev;
    });
  }, []);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const muteGainRef = useRef<GainNode | null>(null);
  const assistantGainRef = useRef<GainNode | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const assistantAnalyserRef = useRef<AnalyserNode | null>(null);
  const playingSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const playingSourceGainsRef = useRef(new WeakMap<AudioBufferSourceNode, GainNode>());
  const assistantPlaybackGenerationRef = useRef(0);
  const nextPlaybackTimeRef = useRef(0);
  // Tail of the playback queue, so a chunk that arrives in time can cancel
  // its predecessor's de-click fade-out (see playAssistantAudio).
  const lastPlaybackChunkRef = useRef<{ gain: GainNode; endAt: number } | null>(null);
  const audioInputReadyRef = useRef(false);
  const voiceChatConnectedRef = useRef(false);
  const getScreenShareConnection = useCallback(() => voiceChatConnectedRef.current ? websocketRef.current : null, []);
  const voiceChatScreenShareSupported = supportsLiveScreenShare(voiceChatProvider, voiceChatModel);
  const voiceChatScreenShare = useLiveScreenShare({
    enabled: voiceChatConnected && voiceChatScreenShareSupported,
    getConnection: getScreenShareConnection,
    language,
  });
  const currentUserTurnRef = useRef("");
  // Captions may arrive before the previous assistant turn ends. Keep them out
  // of the canonical turn so interruption/terminal events cannot save them
  // alongside the previous answer.
  const userTranscriptPreviewRef = useRef<string | null>(null);
  const currentAssistantTurnRef = useRef("");
  const liveTranslateSourceStreamRef = useRef("");
  const liveTranslateTargetStreamRef = useRef("");
  const liveTranslatePreviewRef = useRef("");  // speculative text from stash — NOT in the confirmed stream
  const liveTranslateConsumedSourceLengthRef = useRef(0);
  const liveTranslateConsumedTargetLengthRef = useRef(0);
  // Provider input item that produced the current source snapshot. Providers
  // differ in transcript scope: Gemini Live Translate sends one growing
  // session-wide string, while Qwen LiveTranslate re-sends the current input
  // item only. Tracking the item id keeps a new utterance from being mistaken
  // for a session-cumulative snapshot just because it repeats earlier words.
  const liveTranslateSourceItemIdRef = useRef("");
  const liveTranslateBoundaryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveTranslateFinishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const liveTranslateLastSourceActivityAtRef = useRef(0);
  const liveTranslateLastTargetActivityAtRef = useRef(0);
  const liveTranslatePairStartedAtRef = useRef(0);
  const liveTranslateSpeechActiveRef = useRef(false);
  const currentMemoriesRetrievedRef = useRef(0);
  const currentMemorySavedRef = useRef(false);
  const currentMemoryRetrieveAttemptedRef = useRef(false);
  const currentLocalPendingCountRef = useRef(0);
  const currentCloudCountRef = useRef(0);
  const currentMemoryExplicitRef = useRef(false);
  const currentToolRecordsRef = useRef<VoiceAgentToolRecord[]>([]);
  const currentTurnIdRef = useRef("");
  const currentAssistantInterruptedRef = useRef(false);
  const pendingInterruptionRef = useRef<{ candidateId: string; receivedAt: number } | null>(null);
  const interruptionTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const handledInterruptionCandidatesRef = useRef<Set<string>>(new Set());
  const finalizedInterruptionCandidatesRef = useRef<Set<string>>(new Set());
  const finalizedInterruptedTurnsRef = useRef<Set<string>>(new Set());
  const lastPreferredProviderRef = useRef(preferredProvider);
  const lastPreferredModelRef = useRef(preferredModel);
  // Set once the user picks a provider/model in the voice picker itself
  // (VoiceCallSettingsPopover is the only caller of onProviderChange /
  // onModelChange). After that the call selection is the user's, and chat-side
  // provider churn must never overwrite it — see the sync effect below.
  const hasExplicitVoiceSelectionRef = useRef(false);
  const sessionEpochRef = useRef(0);
  const pendingInitialPromptRef = useRef<{ prompt: string; attachments?: ChatAttachment[] } | null>(null);
  const lastCommittedUserTextRef = useRef("");
  const lastCommittedTurnIdRef = useRef("");

  const voiceChatModelOptions = resolveRealtimeModelOptions(voiceChatProvider, providerModelCatalog);
  // Realtime-capable models for every configured provider, so pickers can offer
  // cross-provider switching without going through the text-chat model list.
  const voiceChatRealtimeChoicesByProvider = resolvedProviders
    .map((provider) => ({
      provider,
      models: resolveRealtimeModelOptions(provider, providerModelCatalog),
    }))
    .filter((group) => group.models.length > 0);
  const voiceChatLiveTranslate = isLiveTranslateModel(voiceChatProvider, voiceChatModel);
  const voiceChatCoachSupported = !voiceChatLiveTranslate && coachSupportedModel(voiceChatModel);
  const voiceChatVoiceOptions = useMemo(
    () => formatRealtimeVoiceOptions(voiceChatProvider, language, voiceChatModel),
    [language, voiceChatProvider, voiceChatModel]
  );
  // Voice list for an arbitrary (possibly uncommitted) provider/model so pickers
  // can preview voices before committing the selection.
  const voiceChatVoiceOptionsFor = useCallback(
    (provider: string, model: string) => formatRealtimeVoiceOptions(provider, language, model),
    [language]
  );
  const voiceChatTargetLanguageOptions = useMemo(
    () => formatLiveTranslateLanguageOptions(language),
    [language]
  );
  const voiceChatVoiceLabel = voiceChatVoiceOptions.find((item) => item.value === voiceChatVoice)?.label || voiceChatVoice;
  const voiceChatTargetLanguageLabel =
    voiceChatTargetLanguageOptions.find((item) => item.value === voiceChatTargetLanguageCode)?.label ||
    voiceChatTargetLanguageCode;

  useEffect(() => {
    // Mount is a suspect: a remount recomputes initialProvider from
    // preferredProvider, which would silently discard a committed selection.
    traceSelection("mount", `${initialProvider}/${initialModel}`);
  }, []);

  useEffect(() => {
    const preferredProviderChanged = lastPreferredProviderRef.current !== preferredProvider;
    lastPreferredProviderRef.current = preferredProvider;
    const preferredModelChanged = lastPreferredModelRef.current !== preferredModel;
    lastPreferredModelRef.current = preferredModel;
    if (!hasExplicitVoiceSelectionRef.current && preferredModel === "gemini-3.8-live-avatar") {
      // Recover persisted choices from the old fictitious AI Studio model.
      hasExplicitVoiceSelectionRef.current = true;
      setVoiceChatProvider(AGENT_PLATFORM_PROVIDER);
      setVoiceChatModel("gemini-live-1");
      setVoiceChatAvatarEnabled(true);
      return;
    }

    // Adopt the chat-side selection ONLY when it is itself a realtime voice
    // selection (realtime-capable provider + realtime model) AND the user has
    // not picked a call model in the voice picker themselves. Once they have,
    // chat-side churn — e.g. the settings page reloading and pushing a
    // different settingsProvider through useChat → preferredProvider — must
    // never clobber the call selection, or a "AgentPlatform live-translate"
    // pick silently reverts to DashScope/qwen-audio before connect.
    const preferredIsRealtimeSelection = Boolean(
      !hasExplicitVoiceSelectionRef.current &&
      preferredProvider &&
      preferredModel &&
      resolvedProviders.includes(preferredProvider) &&
      isRealtimeVoiceModel(preferredProvider, preferredModel)
    );
    if (preferredIsRealtimeSelection && (preferredProviderChanged || preferredModelChanged)) {
      if (preferredProvider !== voiceChatProvider) {
        traceSelection("adoptProvider", `${voiceChatProvider}->${preferredProvider}`);
        setVoiceChatProvider(preferredProvider!);
      }
      if (preferredModel !== voiceChatModel) {
        traceSelection("adoptModel", `${voiceChatModel}->${preferredModel}`);
        setVoiceChatModel(preferredModel!);
      }
      return;
    }

    const defaultModel = resolveDefaultModel(voiceChatProvider, providerModelCatalog);
    const availableModels = resolveRealtimeModelOptions(voiceChatProvider, providerModelCatalog);
    const currentModelValid =
      availableModels.length === 0 ||
      !voiceChatModel.trim() ||
      availableModels.includes(voiceChatModel.trim());
    if (!voiceChatModel.trim() || !currentModelValid) {
      traceSelection(
        "resetModel",
        `${voiceChatProvider}:${voiceChatModel || "<empty>"}->${defaultModel}` +
          ` opts=[${availableModels.join(",")}]`
      );
      setVoiceChatModel(defaultModel);
    }
  }, [
    preferredProvider,
    preferredModel,
    providerModelCatalog,
    resolvedProviders,
    voiceChatModel,
    voiceChatProvider,
  ]);

  useEffect(() => {
    if (voiceChatProvider === DASHSCOPE_PROVIDER) {
      const validVoices = isQwenAudio31Model(voiceChatModel)
        ? QWEN_AUDIO_31_VOICES
        : isQwenAudioModel(voiceChatModel)
          ? QWEN_AUDIO_VOICES
        : isLiveTranslateModel(voiceChatProvider, voiceChatModel)
          ? QWEN_LIVETRANSLATE_VOICES
          : voiceChatModel.toLowerCase().startsWith("qwen3.8-omni-")
            ? QWEN_OMNI_38_REALTIME_VOICES
            : QWEN_OMNI_REALTIME_VOICES;
      if (!validVoices.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice(isQwenAudio31Model(voiceChatModel) ? "longanqian_v3.1"
          : isQwenAudioModel(voiceChatModel) ? "longanqian" : "Tina");
      }
    } else if (voiceChatProvider === OPENAI_PROVIDER) {
      if (!OPENAI_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice("alloy");
      }
    } else if (voiceChatProvider === DOUBAO_PROVIDER) {
      if (!DOUBAO_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice("zh_female_vv_jupiter_bigtts");
      }
    } else if (voiceChatProvider === PERSONAPLEX_PROVIDER) {
      if (!PERSONAPLEX_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice(DEFAULT_PERSONAPLEX_VOICE);
      }
    } else if (voiceChatProvider === GOOGLE_PROVIDER || voiceChatProvider === AGENT_PLATFORM_PROVIDER) {
      if (!GOOGLE_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice("Puck");
      }
    } else if (voiceChatProvider === CARTESIA_PROVIDER) {
      if (!CARTESIA_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice("f786b574-daa5-4673-aa0c-cbe3e8534c02");
      }
    } else if (voiceChatProvider === GRADIUM_PROVIDER) {
      if (!GRADIUM_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice("YTpq7expH9539ERJ");
      }
    } else if (voiceChatProvider === MOSS_PROVIDER) {
      if (!MOSS_REALTIME_VOICES.some(v => v.value === voiceChatVoice)) {
        setVoiceChatVoice(DEFAULT_MOSS_VOICE);
      }
    }
    // voiceChatModel must be a dependency: switching between qwen-audio and other
    // DashScope models changes the valid voice set, so re-validate on model change.
  }, [voiceChatProvider, voiceChatModel, voiceChatVoice]);

  useEffect(() => {
    if (isLiveTranslateModel(voiceChatProvider, voiceChatModel)) {
      if (voiceChatTranslationMode !== "unidirectional") {
        setVoiceChatTranslationMode("unidirectional");
      }
    }
  }, [voiceChatProvider, voiceChatModel, voiceChatTranslationMode]);

  useEffect(() => {
    return () => {
      stopSessionResources();
    };
  }, []);

  function stopAssistantPlayback() {
    assistantPlaybackGenerationRef.current += 1;
    const context = audioContextRef.current;
    playingSourcesRef.current.forEach((source) => {
      try {
        // Cutting a chunk mid-waveform is an audible "bi" click on every
        // barge-in; ramp it out first.
        const gain = playingSourceGainsRef.current.get(source);
        if (context && gain) {
          const now = context.currentTime;
          gain.gain.cancelScheduledValues(now);
          gain.gain.setValueAtTime(gain.gain.value, now);
          gain.gain.linearRampToValueAtTime(0, now + PLAYBACK_STOP_FADE_SECONDS);
          source.stop(now + PLAYBACK_STOP_FADE_SECONDS);
        } else {
          source.stop();
        }
      } catch {
        // Ignore already-finished nodes.
      }
    });
    playingSourcesRef.current = [];
    lastPlaybackChunkRef.current = null;
    setVoiceChatAssistantSpeaking(false);
    if (audioContextRef.current) {
      nextPlaybackTimeRef.current = audioContextRef.current.currentTime;
    }
  }

  function setAssistantPlaybackGain(value: number) {
    const gainNode = assistantGainRef.current;
    const context = audioContextRef.current;
    if (!gainNode || !context) {
      return;
    }
    const safeValue = Math.max(0, Math.min(1, value));
    try {
      gainNode.gain.cancelScheduledValues(context.currentTime);
      gainNode.gain.setTargetAtTime(safeValue, context.currentTime, 0.015);
    } catch {
      gainNode.gain.value = safeValue;
    }
  }

  function clearInterruptionTimeout() {
    if (interruptionTimeoutRef.current !== null) {
      clearTimeout(interruptionTimeoutRef.current);
      interruptionTimeoutRef.current = null;
    }
  }

  function clearLiveTranslateBoundaryTimer() {
    if (liveTranslateBoundaryTimerRef.current !== null) {
      clearTimeout(liveTranslateBoundaryTimerRef.current);
      liveTranslateBoundaryTimerRef.current = null;
    }
  }

  function resetLiveTranslateStreamTracking() {
    clearLiveTranslateBoundaryTimer();
    liveTranslateSourceStreamRef.current = "";
    liveTranslateTargetStreamRef.current = "";
    liveTranslatePreviewRef.current = "";
    liveTranslateConsumedSourceLengthRef.current = 0;
    liveTranslateConsumedTargetLengthRef.current = 0;
    liveTranslateSourceItemIdRef.current = "";
    liveTranslateLastSourceActivityAtRef.current = 0;
    liveTranslateLastTargetActivityAtRef.current = 0;
    liveTranslatePairStartedAtRef.current = 0;
    liveTranslateSpeechActiveRef.current = false;
  }

  function stopSessionResources() {
    voiceChatScreenShare.stop();
    voiceChatVideoStream.dispatchEvent(new Event("reset"));
    clearUserTranscriptPreview();
    if (liveTranslateFinishTimerRef.current !== null) {
      clearTimeout(liveTranslateFinishTimerRef.current);
      liveTranslateFinishTimerRef.current = null;
    }
    const ws = websocketRef.current;
    websocketRef.current = null;
    sessionTutorKeyRef.current = null;
    // An unsent opening message only survives a coach reconnect; hang-up,
    // reset or switching sessions must not replay it into a later call.
    if (!pendingCoachRestartRef.current) pendingInitialPromptRef.current = null;
    audioInputReadyRef.current = false;
    if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) {
      try {
        sendPlaybackStats(ws, audioContextRef.current);
        ws.close();
      } catch {
        // Ignore close failures.
      }
    }

    processorRef.current?.disconnect();
    sourceRef.current?.disconnect();
    muteGainRef.current?.disconnect();
    assistantGainRef.current?.disconnect();
    micAnalyserRef.current?.disconnect();
    assistantAnalyserRef.current?.disconnect();
    processorRef.current = null;
    sourceRef.current = null;
    muteGainRef.current = null;
    assistantGainRef.current = null;
    micAnalyserRef.current = null;
    assistantAnalyserRef.current = null;
    setMicAnalyser(null);
    setAssistantAnalyser(null);

    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;

    stopAssistantPlayback();
    if (audioContextRef.current) {
      const context = audioContextRef.current;
      audioContextRef.current = null;
      void context.close().catch(() => { });
    }

    voiceChatConnectedRef.current = false;
    setVoiceChatConnected(false);
    setVoiceChatRecording(false);
    setVoiceChatBusy(false);
    setVoiceChatMuted(false);
    setVoiceChatAssistantSpeaking(false);
    isMutedRef.current = false;
    clearInterruptionTimeout();
    clearLiveTranslateBoundaryTimer();
    pendingInterruptionRef.current = null;
    setVoiceChatInterruptionState({ phase: "idle" });
    setVoiceChatAssistantInterrupted(false);
  }

  function markNewSessionEpoch(): number {
    sessionEpochRef.current += 1;
    return sessionEpochRef.current;
  }

  function appendCurrentToolRecord(record: VoiceAgentToolRecord) {
    currentToolRecordsRef.current = [...currentToolRecordsRef.current, record];
  }

  function cloneCurrentToolRecords(): VoiceAgentToolRecord[] {
    return currentToolRecordsRef.current.map((record) => ({
      ...record,
      sources: record.sources?.map((source) => ({ ...source })),
      artifact: record.artifact ? { ...record.artifact } : undefined,
    }));
  }

  function resetCurrentToolRecords() {
    currentToolRecordsRef.current = [];
  }

  function getPendingLiveTranslatePair(): { source: string; target: string } {
    const confirmedTarget = liveTranslateTargetStreamRef.current
      .slice(liveTranslateConsumedTargetLengthRef.current)
      .trim();
    // Include the speculative stash as a trailing overlay so the user sees
    // the full predicted translation, but do NOT merge it into the confirmed
    // stream — that would cause confirmed deltas to double-append later.
    // The stash may carry a leading space for Latin-script translations
    // (e.g. " world") — preserve it so the concatenation below produces
    // correct word boundaries ("Hello" + " world" = "Hello world").
    const preview = liveTranslatePreviewRef.current;
    return {
      source: liveTranslateSourceStreamRef.current
        .slice(liveTranslateConsumedSourceLengthRef.current)
        .trim(),
      target: confirmedTarget + (preview ? preview : ""),
    };
  }

  function syncPendingLiveTranslatePair() {
    const { source, target } = getPendingLiveTranslatePair();
    currentUserTurnRef.current = source;
    currentAssistantTurnRef.current = target;
    setVoiceChatTranscript(source);
    setVoiceChatReply(target);
  }

  function commitPendingLiveTranslatePair(): boolean {
    clearLiveTranslateBoundaryTimer();
    const { source, target } = getPendingLiveTranslatePair();
    if (!source || !target) {
      return false;
    }
    const turnId = currentTurnIdRef.current || undefined;
    setVoiceChatMessages((previous) => [
      ...previous,
      { role: "user", content: source, memorySaved: false, id: createMessageId(), ...(turnId ? { turnId } : {}) },
      {
        role: "assistant",
        content: target,
        memoriesUsed: undefined,
        memorySourceSummary: undefined,
        memoryRetrievalAttempted: false,
        id: createMessageId(),
        ...(turnId ? { turnId } : {}),
      },
    ]);
    if (liveTranslatePreviewRef.current) {
      liveTranslateTargetStreamRef.current = mergeAssistantText(
        liveTranslateTargetStreamRef.current,
        liveTranslatePreviewRef.current
      );
      liveTranslatePreviewRef.current = "";
    }
    liveTranslateConsumedSourceLengthRef.current = liveTranslateSourceStreamRef.current.length;
    liveTranslateConsumedTargetLengthRef.current = liveTranslateTargetStreamRef.current.length;
    liveTranslatePairStartedAtRef.current = 0;
    currentUserTurnRef.current = "";
    currentAssistantTurnRef.current = "";
    currentTurnIdRef.current = "";
    setVoiceChatTranscript("");
    setVoiceChatReply("");
    return true;
  }

  function scheduleLiveTranslateBoundary(delayMs = 120) {
    clearLiveTranslateBoundaryTimer();
    const { source, target } = getPendingLiveTranslatePair();
    if (!source || !target || liveTranslateSpeechActiveRef.current) {
      return;
    }
    const now = Date.now();
    if (!liveTranslatePairStartedAtRef.current) {
      liveTranslatePairStartedAtRef.current = now;
    }
    liveTranslateBoundaryTimerRef.current = setTimeout(() => {
      liveTranslateBoundaryTimerRef.current = null;
      if (liveTranslateSpeechActiveRef.current) {
        return;
      }
      const pending = getPendingLiveTranslatePair();
      if (!pending.source || !pending.target) {
        return;
      }
      const checkedAt = Date.now();
      const sourceStableMs = checkedAt - liveTranslateLastSourceActivityAtRef.current;
      const targetStableMs = checkedAt - liveTranslateLastTargetActivityAtRef.current;
      const pairAgeMs = checkedAt - liveTranslatePairStartedAtRef.current;
      const hasCompletePunctuation =
        endsWithSentencePunctuation(pending.source) &&
        endsWithSentencePunctuation(pending.target);
      const naturallySettled = hasCompletePunctuation && sourceStableMs >= 500 && targetStableMs >= 600;
      const fallbackSettled = pairAgeMs >= 4500 && sourceStableMs >= 1200 && targetStableMs >= 1200;
      if ((naturallySettled || fallbackSettled) && commitPendingLiveTranslatePair()) {
        setVoiceChatStatus(t("本句翻译已完成，继续说话即可", "Sentence translated; keep speaking"));
        return;
      }
      scheduleLiveTranslateBoundary(120);
    }, delayMs);
  }

  function markLiveTranslateSpeechStarted() {
    const pending = getPendingLiveTranslatePair();
    const targetStableMs = Date.now() - liveTranslateLastTargetActivityAtRef.current;
    if (
      pending.source &&
      pending.target &&
      endsWithSentencePunctuation(pending.source) &&
      endsWithSentencePunctuation(pending.target) &&
      targetStableMs >= 150
    ) {
      commitPendingLiveTranslatePair();
    }
    clearLiveTranslateBoundaryTimer();
    liveTranslateSpeechActiveRef.current = true;
  }

  function markLiveTranslateSpeechEnded() {
    liveTranslateSpeechActiveRef.current = false;
    if (!liveTranslatePairStartedAtRef.current) {
      liveTranslatePairStartedAtRef.current = Date.now();
    }
    scheduleLiveTranslateBoundary();
  }

  function commitCompletedTurn() {
    const userText = currentUserTurnRef.current.trim();
    const assistantText = currentAssistantTurnRef.current.trim();
    const toolCalls = cloneCurrentToolRecords();
    const memorySaved = currentMemorySavedRef.current;
    const memoriesUsed = currentMemoriesRetrievedRef.current;
    const turnId = currentTurnIdRef.current || undefined;
    const assistantInterrupted = currentAssistantInterruptedRef.current;
    const memorySourceSummary = buildMemorySourceSummary({
      attempted: currentMemoryRetrieveAttemptedRef.current,
      total: memoriesUsed,
      localPendingCount: currentLocalPendingCountRef.current,
      cloudCount: currentCloudCountRef.current,
      explicit: currentMemoryExplicitRef.current,
    });
    if (!userText && !assistantText && toolCalls.length === 0) {
      currentTurnIdRef.current = "";
      currentAssistantInterruptedRef.current = false;
      return;
    }
    const coach = userText ? takePendingCoachFeedback(userText) : undefined;
    setVoiceChatMessages((prev) => {
      const next = [...prev];
      if (userText) {
        next.push({ role: "user", content: userText, memorySaved, turnId, coach, id: createMessageId() });
      }
      if (assistantText || toolCalls.length > 0) {
        const fallbackToolMessage = toolCalls.at(-1)?.message || t("工具调用已记录", "Tool call recorded");
        next.push({
          role: "assistant",
          content: assistantText || fallbackToolMessage,
          memoriesUsed: memoriesUsed > 0 ? memoriesUsed : undefined,
          memorySourceSummary: memorySourceSummary || undefined,
          memoryRetrievalAttempted: currentMemoryRetrieveAttemptedRef.current,
          toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
          turnId,
          interrupted: assistantInterrupted || undefined,
          id: createMessageId(),
        });
      }
      return next;
    });
    if (userText) {
      lastCommittedUserTextRef.current = userText;
      lastCommittedTurnIdRef.current = turnId || "";
    }
    currentUserTurnRef.current = "";
    currentAssistantTurnRef.current = "";
    currentTurnIdRef.current = "";
    currentAssistantInterruptedRef.current = false;
    resetCurrentToolRecords();
    currentMemorySavedRef.current = false;
    currentMemoryRetrieveAttemptedRef.current = false;
    currentLocalPendingCountRef.current = 0;
    currentCloudCountRef.current = 0;
    currentMemoryExplicitRef.current = false;
    setVoiceChatTranscript(userTranscriptPreviewRef.current ?? "");
    setVoiceChatReply("");
  }

  function takePendingCoachFeedback(userText: string): CoachFeedback | undefined {
    const key = coachTextKey(userText);
    const entry = coachFeedbackByTextRef.current.get(key);
    if (!entry) return undefined;
    coachFeedbackByTextRef.current.delete(key);
    return Date.now() - entry.receivedAt <= COACH_PENDING_TTL_MS ? entry.feedback : undefined;
  }

  function clearUserTranscriptPreview() {
    if (userTranscriptPreviewRef.current !== null) {
      userTranscriptPreviewRef.current = null;
      setVoiceChatTranscriptIsInterim(false);
      setVoiceChatTranscript(currentUserTurnRef.current);
    }
  }

  function describeMemoryWriteResult(event: Extract<VoiceChatServerEvent, { type: "memory_write" }>): string {
    if (event.followup) {
      // The cloud outcome can land after the next turn has begun, so it does
      // not claim to describe "this turn".
      if (event.attempted_count === 0) {
        return "";
      }
      if (event.saved_count > 0 && event.failed_count === 0) {
        return t(
          `已同步 ${event.saved_count} 条记忆到 EverMind`,
          `Synced ${event.saved_count} memories to EverMind`
        );
      }
      if (event.saved_count > 0) {
        return t(
          `记忆部分同步到 EverMind（${event.saved_count}/${event.attempted_count}）`,
          `Partially synced memories to EverMind (${event.saved_count}/${event.attempted_count})`
        );
      }
      return t(
        "记忆云端同步失败，已保留在本地待同步缓存",
        "Memory cloud sync failed; kept in the local pending cache"
      );
    }
    if (event.reason === "saving" && event.attempted_count > 0) {
      return t(
        `正在保存本轮 ${event.attempted_count} 条记忆…`,
        `Saving ${event.attempted_count} memories from this turn…`
      );
    }
    if (event.saved_count > 0 && event.failed_count === 0) {
      if ((event.local_pending_count || 0) > 0) {
        return t(
          `本轮已提交 EverMind ${event.saved_count} 条记忆，并加入本地待同步缓存`,
          `Submitted ${event.saved_count} memories to EverMind this turn and added them to the local pending cache`
        );
      }
      return t(
        `本轮已提交 EverMind ${event.saved_count} 条记忆`,
        `Submitted ${event.saved_count} memories to EverMind this turn`
      );
    }
    if (event.saved_count > 0 && event.failed_count > 0) {
      return t(
        `本轮部分提交 EverMind（${event.saved_count}/${event.attempted_count}）`,
        `Partially submitted EverMind memories this turn (${event.saved_count}/${event.attempted_count})`
      );
    }
    if (event.attempted_count === 0 && event.reason === "no_candidate_memory") {
      return t(
        "本轮未提炼出可保存的长期记忆",
        "No long-term memories were extracted from this turn"
      );
    }
    if (event.attempted_count === 0) {
      return "";
    }
    if ((event.local_pending_count || 0) > 0) {
      return t(
        "云端写入 EverMind 失败，记忆已保留在本地待同步缓存",
        "Failed to write EverMind memories to the cloud; they are kept in the local pending cache"
      );
    }
    return t("本轮写入 EverMind 失败", "Failed to write EverMind memories for this turn");
  }

  function buildMemorySourceSummary(params: {
    attempted: boolean;
    total: number;
    localPendingCount: number;
    cloudCount: number;
    explicit?: boolean;
  }): string {
    const local = Math.max(0, params.localPendingCount);
    const cloud = Math.max(0, params.cloudCount);
    if (!params.attempted) {
      return "";
    }
    if (params.total > 0) {
      return t(
        `来源：本地待同步 ${local} 条，云端 ${cloud} 条`,
        `Source: local pending ${local}, cloud ${cloud}`
      );
    }
    // Zero-hit: stay silent unless this was an explicit recall.
    if (params.explicit) {
      return t("没有找到相关记忆", "No matching memories found");
    }
    return "";
  }

  function describeMemoryContext(event: Extract<VoiceChatServerEvent, { type: "memory_context" }>): string {
    const local = Math.max(0, event.local_pending_count || 0);
    const cloud = Math.max(0, event.cloud_count || 0);
    if (event.memories_retrieved > 0) {
      return t(
        `已回忆 ${event.memories_retrieved} 条长期记忆（本地待同步 ${local}，云端 ${cloud}）`,
        `Recalled ${event.memories_retrieved} long-term memories (local pending ${local}, cloud ${cloud})`
      );
    }
    if (event.attempted && event.explicit) {
      return t("没有找到相关记忆", "No matching memories found");
    }
    return "";
  }

  async function playAssistantAudio(base64Audio: string, sampleRate: number) {
    const context = audioContextRef.current;
    if (!context) {
      return;
    }
    const playbackGeneration = assistantPlaybackGenerationRef.current;
    if (context.state === "suspended") {
      await context.resume();
    }
    if (
      playbackGeneration !== assistantPlaybackGenerationRef.current
      || context !== audioContextRef.current
    ) {
      return;
    }
    // Providers stream speech in ~90-160 ms chunks that end mid-waveform. A
    // chunk arriving after the queue ran dry leaves a gap, and the jump from
    // the cut-off sample to silence is an audible click. Start each fresh
    // run of speech with more headroom, and fade the edges of any gap.
    const freshStart = nextPlaybackTimeRef.current < context.currentTime;
    if (freshStart) {
      nextPlaybackTimeRef.current = context.currentTime + PLAYBACK_START_LEAD_SECONDS;
    }

    try {
      const pcm = decodeBase64Pcm(base64Audio);
      if (!pcm.length) {
        return;
      }

      const buffer = context.createBuffer(1, pcm.length, sampleRate);
      const channel = buffer.getChannelData(0);
      for (let i = 0; i < pcm.length; i += 1) {
        channel[i] = pcm[i] / 32768;
      }

      const source = context.createBufferSource();
      source.buffer = buffer;
      const chunkGain = context.createGain();
      source.connect(chunkGain);
      chunkGain.connect(assistantGainRef.current || context.destination);
      const startAt = Math.max(context.currentTime + 0.04, nextPlaybackTimeRef.current);
      const endAt = startAt + buffer.duration;
      const previous = lastPlaybackChunkRef.current;
      const seamless = !freshStart && previous !== null && Math.abs(previous.endAt - startAt) < 0.001;
      if (seamless && previous) {
        // Continues the waveform exactly: undo the predecessor's fade-out.
        previous.gain.gain.cancelScheduledValues(previous.endAt - PLAYBACK_FADE_SECONDS);
        previous.gain.gain.setValueAtTime(1, previous.endAt - PLAYBACK_FADE_SECONDS);
      } else {
        chunkGain.gain.setValueAtTime(0, startAt);
        chunkGain.gain.linearRampToValueAtTime(1, startAt + PLAYBACK_FADE_SECONDS);
      }
      if (buffer.duration > PLAYBACK_FADE_SECONDS * 2) {
        // Fade out in case nothing follows; cancelled above if something does.
        chunkGain.gain.setValueAtTime(1, endAt - PLAYBACK_FADE_SECONDS);
        chunkGain.gain.linearRampToValueAtTime(0, endAt);
      }
      lastPlaybackChunkRef.current = { gain: chunkGain, endAt };
      source.start(startAt);
      nextPlaybackTimeRef.current = endAt;
      playingSourcesRef.current.push(source);
      playingSourceGainsRef.current.set(source, chunkGain);
      setVoiceChatAssistantSpeaking(true);
      source.addEventListener("ended", () => {
        playingSourcesRef.current = playingSourcesRef.current.filter((item) => item !== source);
        if (playingSourcesRef.current.length === 0) {
          setVoiceChatAssistantSpeaking(false);
        }
      });
    } catch (err) {
      // Log but do NOT propagate — a single corrupt chunk must not kill the
      // playback timeline for all subsequent chunks in this turn.
      console.warn("[VoiceChat] playAssistantAudio chunk error:", err);
    }
  }

  function recordInterruptionDecision(
    classification: "TRUE_BARGE_IN" | "BACKCHANNEL" | "NOISE_OR_SILENCE",
    stopLatencyMs: number | null
  ) {
    setVoiceChatMetrics((previous) => {
      const decisionCount = previous.decisionCount + 1;
      const trueBargeInCount = previous.trueBargeInCount + (classification === "TRUE_BARGE_IN" ? 1 : 0);
      const backchannelCount = previous.backchannelCount + (classification === "BACKCHANNEL" ? 1 : 0);
      const noiseCount = previous.noiseCount + (classification === "NOISE_OR_SILENCE" ? 1 : 0);
      return {
        ...previous,
        decisionCount,
        trueBargeInCount,
        backchannelCount,
        noiseCount,
        interruptionStopMs: stopLatencyMs ?? previous.interruptionStopMs,
        falseInterruptionRate: (backchannelCount + noiseCount) / decisionCount,
      };
    });
  }

  function handleRealtimeEvent(event: VoiceChatServerEvent) {
    switch (event.type) {
      case "input_rejected":
        if (event.input_type === "screen") voiceChatScreenShare.reject(event.message);
        else setVoiceChatError(event.message);
        return;
      case "assistant_video_frame":
        voiceChatVideoStream.dispatchEvent(new MessageEvent("frame", { data: { mimeType: event.mime_type, data: event.data } }));
        return;
      case "session_open": {
        voiceChatConnectedRef.current = true;
        setVoiceChatConnected(true);
        setVoiceChatRecording(true);
        setVoiceChatBusy(false);
        const currentEpoch = sessionEpochRef.current;
        const isTest = typeof (globalThis as any).process !== "undefined" && (globalThis as any).process.env?.VITEST === "true";
        if (isTest) {
          audioInputReadyRef.current = true;
        } else {
          setTimeout(() => {
            if (sessionEpochRef.current === currentEpoch) {
              audioInputReadyRef.current = true;
            }
          }, 400);
        }
        setVoiceChatInterruptionState({ phase: "idle" });
        setAssistantPlaybackGain(1);
        setVoiceChatStatus(t(`实时会话已连接：${event.model}`, `Realtime session connected: ${event.model}`));
        if (pendingInitialPromptRef.current) {
          const pending = pendingInitialPromptRef.current;
          setTimeout(() => {
            // Cleared only once sent: a session replaced in the meantime (e.g.
            // a coach-settings reconnect) leaves it for the next one.
            if (sessionEpochRef.current === currentEpoch && pendingInitialPromptRef.current === pending) {
              pendingInitialPromptRef.current = null;
              sendTextMessage(pending.prompt, pending.attachments);
            }
          }, 50);
        }
        return;
      }
      case "memory_config":
        setVoiceChatMemoryScope(event.enabled ? event.scope : "");
        {
          const nextGroupId = event.enabled
            ? persistEverMemConversationGroupId("voice_chat", event.group_id || "")
            : "";
          if (!event.enabled) {
            clearPersistedEverMemConversationGroupId("voice_chat");
          }
          setVoiceChatMemoryGroupId(nextGroupId);
        }
        return;
      case "user_transcript": {
        if (voiceChatLiveTranslate) {
          currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
          liveTranslateLastSourceActivityAtRef.current = Date.now();
          const incomingSource = event.text || event.tentative || "";

          const consumed = liveTranslateConsumedSourceLengthRef.current;
          const committedPrefix = liveTranslateSourceStreamRef.current.slice(0, consumed);
          const previousPendingSource = liveTranslateSourceStreamRef.current
            .slice(consumed)
            .trim();
          const pendingTarget = getPendingLiveTranslatePair().target;

          const trimmedCommitted = committedPrefix.trim();
          const trimmedIncoming = incomingSource.trim();
          // A snapshot carrying a different provider item id starts a new input
          // item (Qwen LiveTranslate), so its text can never be a session-wide
          // cumulative snapshot — even when it happens to repeat the committed
          // words. Without this, "你好" then "你好吗？" would slice away "你好"
          // and commit only "吗？".
          const incomingItemId = event.item_id || "";
          const startsNewSourceItem =
            Boolean(incomingItemId) && incomingItemId !== liveTranslateSourceItemIdRef.current;
          if (incomingItemId) {
            liveTranslateSourceItemIdRef.current = incomingItemId;
          }
          const isSessionCumulative =
            !startsNewSourceItem &&
            trimmedCommitted.length > 0 &&
            trimmedIncoming.startsWith(trimmedCommitted);

          const incomingUtterance = isSessionCumulative
            ? trimmedIncoming.slice(trimmedCommitted.length).trim()
            : trimmedIncoming;

          if (
            previousPendingSource &&
            incomingUtterance &&
            pendingTarget &&
            endsWithSentencePunctuation(pendingTarget) &&
            endsWithSentencePunctuation(previousPendingSource) &&
            !shouldCoalesceLiveTranslateSegment(previousPendingSource, incomingUtterance)
          ) {
            commitPendingLiveTranslatePair();
          }

          const activeConsumed = liveTranslateConsumedSourceLengthRef.current;
          const activePrefix = liveTranslateSourceStreamRef.current.slice(0, activeConsumed);
          const activePreviousPending = liveTranslateSourceStreamRef.current
            .slice(activeConsumed)
            .trim();

          if (isSessionCumulative) {
            liveTranslateSourceStreamRef.current = trimmedIncoming;
            liveTranslateConsumedSourceLengthRef.current = trimmedCommitted.length;
          } else {
            let newPendingSource = incomingUtterance;
            if (activePreviousPending && !event.final && !event.cumulative) {
              if (incomingUtterance.startsWith(activePreviousPending)) {
                newPendingSource = incomingUtterance;
              } else if (activePreviousPending.startsWith(incomingUtterance)) {
                newPendingSource = activePreviousPending;
              } else {
                newPendingSource = mergeAssistantText(activePreviousPending, incomingUtterance);
              }
            }

            if (activePrefix) {
              const needsSpace =
                newPendingSource.length > 0 &&
                !isCJKPredominant(activePrefix) &&
                !isCJKPredominant(newPendingSource);
              liveTranslateSourceStreamRef.current = `${activePrefix}${needsSpace ? " " : ""}${newPendingSource}`;
            } else {
              liveTranslateSourceStreamRef.current = newPendingSource;
              liveTranslateConsumedSourceLengthRef.current = 0;
            }
          }

          syncPendingLiveTranslatePair();
          scheduleLiveTranslateBoundary();
          setVoiceChatStatus(t("正在识别本句原文…", "Transcribing this sentence…"));
          return;
        }
        if (event.interim) {
          if (!event.text) {
            clearUserTranscriptPreview();
            return;
          }
          userTranscriptPreviewRef.current = event.text;
          setVoiceChatTranscriptIsInterim(true);
          setVoiceChatTranscript(event.text);
          setVoiceChatStatus(t("正在听你说话…", "Listening…"));
          return;
        }
        // Final text is authoritative, including corrections to the preview.
        // Continuation checks apply only to the previous confirmed utterance.
        const hadInterimPreview = userTranscriptPreviewRef.current !== null;
        clearUserTranscriptPreview();
        const trimmedIncoming = (event.text || "").trim();
        if (!trimmedIncoming) return;
        if (
          (event.turn_id
            ? event.turn_id === lastCommittedTurnIdRef.current
            : !hadInterimPreview && trimmedIncoming === lastCommittedUserTextRef.current.trim()) &&
          !currentUserTurnRef.current.trim()
        ) {
          return;
        }
        const sameConfirmedTurn = Boolean(event.turn_id && event.turn_id === currentTurnIdRef.current);
        const startsNewUserTurn = Boolean(
          (event.turn_id && currentTurnIdRef.current && event.turn_id !== currentTurnIdRef.current) ||
          (hadInterimPreview && !sameConfirmedTurn && (currentUserTurnRef.current.trim() || currentAssistantTurnRef.current.trim()))
        );
        if (
          !startsNewUserTurn && !hadInterimPreview &&
          event.turn_id &&
          currentUserTurnRef.current.trim() &&
          (currentUserTurnRef.current.trim().endsWith(trimmedIncoming) ||
            trimmedIncoming.endsWith(currentUserTurnRef.current.trim()))
        ) {
          currentTurnIdRef.current = event.turn_id;
          return;
        }
        if (
          currentUserTurnRef.current.trim() &&
          (startsNewUserTurn || (!sameConfirmedTurn && !isTranscriptContinuation(currentUserTurnRef.current, event.text)))
        ) {
          if (
            voiceChatLiveTranslate &&
            shouldCoalesceLiveTranslateSegment(currentUserTurnRef.current, event.text)
          ) {
            currentUserTurnRef.current = mergeAssistantText(currentUserTurnRef.current, event.text);
            setVoiceChatTranscript(currentUserTurnRef.current);
            setVoiceChatStatus(t("正在整理实时译文…", "Refining the live translation…"));
            return;
          }
          commitCompletedTurn();
        }
        setVoiceChatAgentToolStatus("");
        setVoiceChatAgentSources([]);
        setVoiceChatAgentRunMeta("");
        setVoiceChatInterruptionState({ phase: "idle" });
        setVoiceChatAssistantInterrupted(false);
        setAssistantPlaybackGain(1);
        currentAssistantInterruptedRef.current = false;
        currentUserTurnRef.current = event.text;
        currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
        currentMemorySavedRef.current = false;
        currentMemoryRetrieveAttemptedRef.current = false;
        currentLocalPendingCountRef.current = 0;
        currentCloudCountRef.current = 0;
        currentMemoryExplicitRef.current = false;
        setVoiceChatTranscript(event.text);
        currentMemoriesRetrievedRef.current = 0;
        setVoiceChatMemoriesRetrieved(0);
        setVoiceChatMemoryWriteStatus("");
        setVoiceChatMemorySourceStatus("");
        setVoiceChatStatus(t("正在听你说话…", "Listening…"));
        return;
      }
      case "translation_preview":
        if (voiceChatLiveTranslate) {
          currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
          liveTranslateLastTargetActivityAtRef.current = Date.now();
          // The stash from the translation model is a full speculative
          // suffix — it REPLACES the previous prediction, not extends it.
          // Always apply (even when empty) so the preview is cleared
          // when the model drops its speculative prediction without
          // changing the confirmed text.
          liveTranslatePreviewRef.current = event.tentative || "";
          syncPendingLiveTranslatePair();
          scheduleLiveTranslateBoundary();
          setVoiceChatStatus(t("正在生成本句译文…", "Translating this sentence…"));
        }
        return;
      case "memory_context": {
        const isExplicit = Boolean(event.explicit);
        currentMemoryRetrieveAttemptedRef.current = Boolean(event.attempted);
        currentMemoryExplicitRef.current = isExplicit;
        currentMemoriesRetrievedRef.current = event.memories_retrieved;
        currentLocalPendingCountRef.current = event.local_pending_count || 0;
        currentCloudCountRef.current = event.cloud_count || 0;
        setVoiceChatMemoriesRetrieved(event.memories_retrieved);
        setVoiceChatMemorySourceStatus(describeMemoryContext(event));
        if (event.memories_retrieved > 0) {
          // For a standalone recall command (query present, no reply being
          // generated yet), don't claim "preparing a reply" — nothing is.
          if (event.query) {
            setVoiceChatStatus(
              t(
                `已回忆 ${event.memories_retrieved} 条长期记忆`,
                `Recalled ${event.memories_retrieved} long-term memories`
              )
            );
          } else {
            setVoiceChatStatus(
              t(
                `已回忆 ${event.memories_retrieved} 条长期记忆，准备回答…`,
                `Recalled ${event.memories_retrieved} long-term memories, preparing a reply…`
              )
            );
          }
        } else if (isExplicit) {
          setVoiceChatStatus(t("没有找到相关记忆，继续回答…", "No matching memories found, continuing…"));
        }
        return;
      }
      case "memory_write":
        // A follow-up reports the cloud outcome of an earlier turn and may land
        // after that turn was committed, so it only updates the status line.
        // "saving" already counts as saved: the entries are retrievable from
        // the local pending cache before the cloud write returns.
        if (!event.followup) {
          currentMemorySavedRef.current =
            event.saved_count > 0 || (event.reason === "saving" && event.attempted_count > 0);
        }
        setVoiceChatMemoryWriteStatus(describeMemoryWriteResult(event));
        return;
      case "assistant_text":
        if (voiceChatLiveTranslate) {
          currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
          liveTranslateLastTargetActivityAtRef.current = Date.now();
          liveTranslateTargetStreamRef.current = event.cumulative
            ? mergeAssistantText(liveTranslateTargetStreamRef.current, event.text)
            : appendAssistantDelta(liveTranslateTargetStreamRef.current, event.text);
          // Clear the speculative preview — confirmed text has arrived and
          // the preview is incorporated into the confirmed stream above.
          liveTranslatePreviewRef.current = "";
          syncPendingLiveTranslatePair();
          scheduleLiveTranslateBoundary();
          setVoiceChatStatus(t("正在生成本句译文…", "Translating this sentence…"));
          return;
        }
        if (event.turn_id && finalizedInterruptedTurnsRef.current.has(event.turn_id)) {
          return;
        }
        if (event.turn_id && currentTurnIdRef.current && event.turn_id !== currentTurnIdRef.current) {
          commitCompletedTurn();
        }
        currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
        if (!currentAssistantTurnRef.current && !currentAssistantInterruptedRef.current) {
          setVoiceChatAssistantInterrupted(false);
          setAssistantPlaybackGain(1);
        }
        currentAssistantTurnRef.current = event.replace
          ? event.text
          : event.cumulative
            ? mergeAssistantText(currentAssistantTurnRef.current, event.text)
            : appendAssistantDelta(currentAssistantTurnRef.current, event.text);
        setVoiceChatReply(currentAssistantTurnRef.current);
        setVoiceChatStatus(t("助手正在说话…", "Assistant speaking…"));
        return;
      case "assistant_audio":
        if (liveTranslateFinishTimerRef.current !== null) {
          return;
        }
        if (voiceChatLiveTranslate) {
          liveTranslateLastTargetActivityAtRef.current = Date.now();
          scheduleLiveTranslateBoundary();
        }
        if (event.turn_id && finalizedInterruptedTurnsRef.current.has(event.turn_id)) {
          return;
        }
        if (event.turn_id && currentTurnIdRef.current && event.turn_id !== currentTurnIdRef.current) {
          commitCompletedTurn();
        }
        currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
        if (!currentAssistantTurnRef.current && !currentAssistantInterruptedRef.current) {
          setVoiceChatAssistantInterrupted(false);
          setAssistantPlaybackGain(1);
        }
        if (typeof event.first_audio_ms === "number") {
          setVoiceChatMetrics((previous) => ({ ...previous, firstAudioMs: event.first_audio_ms ?? null }));
        }
        playAssistantAudio(event.audio, event.sample_rate).catch((err) => {
          console.warn("[VoiceChat] assistant audio promise rejected:", err);
        });
        return;
      case "assistant_playback_stop":
        voiceChatVideoStream.dispatchEvent(new Event("interrupt"));
        stopAssistantPlayback();
        return;
      case "interruption_pending": {
        if (handledInterruptionCandidatesRef.current.has(event.candidate_id)) {
          return;
        }
        clearInterruptionTimeout();
        const receivedAt = performance.now();
        pendingInterruptionRef.current = {
          candidateId: event.candidate_id,
          receivedAt,
        };
        setAssistantPlaybackGain(0.18);
        setVoiceChatInterruptionState({ phase: "evaluating" });
        setVoiceChatStatus(t("检测到说话，正在判断是否打断…", "Speech detected, checking interruption intent…"));
        interruptionTimeoutRef.current = setTimeout(() => {
          interruptionTimeoutRef.current = null;
          const pending = pendingInterruptionRef.current;
          if (!pending || pending.candidateId !== event.candidate_id) {
            return;
          }
          const socket = websocketRef.current;
          if (socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({
              type: "interruption_timeout",
              candidate_id: event.candidate_id,
            }));
          }
          setAssistantPlaybackGain(1);
          setVoiceChatInterruptionState({ phase: "idle" });
          setVoiceChatStatus(t("中断判断超时，已恢复助手播放", "Interruption check timed out; playback resumed"));
        }, 2500);
        return;
      }
      case "interruption_decision": {
        if (handledInterruptionCandidatesRef.current.has(event.candidate_id)) {
          return;
        }
        const pending = pendingInterruptionRef.current;
        const matchesPending = !pending || pending.candidateId === event.candidate_id;
        if (!matchesPending) {
          return;
        }
        handledInterruptionCandidatesRef.current.add(event.candidate_id);
        clearInterruptionTimeout();
        pendingInterruptionRef.current = null;
        let stopLatencyMs: number | null = null;
        if (event.classification === "TRUE_BARGE_IN") {
          stopAssistantPlayback();
          setAssistantPlaybackGain(1);
          stopLatencyMs = pending
            ? Math.max(0, Math.round(performance.now() - pending.receivedAt))
            : null;
          const socket = websocketRef.current;
          if (stopLatencyMs !== null && socket?.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify({
              type: "interruption_client_stopped",
              candidate_id: event.candidate_id,
              turn_id: event.interrupted_turn_id || currentTurnIdRef.current,
              stop_latency_ms: stopLatencyMs,
            }));
          }
        }
        recordInterruptionDecision(event.classification, stopLatencyMs);
        setVoiceChatInterruptionState({
          phase: event.classification === "TRUE_BARGE_IN" ? "interrupted" : "idle",
          classification: event.classification,
          rule: event.rule,
        });
        if (event.classification === "TRUE_BARGE_IN") {
          currentAssistantInterruptedRef.current = true;
          setVoiceChatAssistantInterrupted(true);
          return;
        }
        clearUserTranscriptPreview();
        setAssistantPlaybackGain(1);
        setVoiceChatStatus(
          event.classification === "BACKCHANNEL"
            ? t("已识别为回应语，助手继续说话", "Backchannel detected; assistant continues")
            : t("已忽略噪声，助手继续说话", "Noise ignored; assistant continues")
        );
        return;
      }
      case "interrupted":
        voiceChatVideoStream.dispatchEvent(new Event("interrupt"));
        if (event.candidate_id && finalizedInterruptionCandidatesRef.current.has(event.candidate_id)) {
          return;
        }
        if (event.turn_id && finalizedInterruptedTurnsRef.current.has(event.turn_id)) {
          return;
        }
        if (event.turn_id && currentTurnIdRef.current && event.turn_id !== currentTurnIdRef.current) {
          return;
        }
        clearInterruptionTimeout();
        if (pendingInterruptionRef.current) {
          handledInterruptionCandidatesRef.current.add(pendingInterruptionRef.current.candidateId);
          pendingInterruptionRef.current = null;
        }
        setVoiceChatInterruptionState({ phase: "interrupted", classification: "TRUE_BARGE_IN" });
        stopAssistantPlayback();
        setAssistantPlaybackGain(1);
        currentAssistantInterruptedRef.current = true;
        currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
        setVoiceChatAssistantInterrupted(true);
        if (event.candidate_id) {
          finalizedInterruptionCandidatesRef.current.add(event.candidate_id);
        }
        if (event.turn_id) {
          finalizedInterruptedTurnsRef.current.add(event.turn_id);
        }
        commitCompletedTurn();
        setVoiceChatAgentToolStatus("");
        setVoiceChatAgentSources([]);
        setVoiceChatAgentRunMeta("");
        setVoiceChatStatus(t("已打断助手，继续说话中…", "Assistant interrupted, continue speaking…"));
        return;
      case "tool_call_started":
        appendCurrentToolRecord({
          status: "started",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          message: event.message,
        });
        setVoiceChatAgentSources([]);
        setVoiceChatAgentToolStatus(event.message || t("正在调用工具…", "Calling a tool…"));
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
        }));
        setVoiceChatStatus(event.message || t("正在调用工具…", "Calling a tool…"));
        return;
      case "agent_progress":
        appendCurrentToolRecord({
          status: "progress",
          stage: event.stage,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          message: event.message,
          elapsed_ms: event.elapsed_ms,
        });
        setVoiceChatAgentToolStatus(event.message);
        setVoiceChatAgentRunMeta(buildToolMeta({
          turnId: event.turn_id,
          elapsedMs: event.elapsed_ms,
        }));
        setVoiceChatStatus(event.message);
        return;
      case "tool_call_completed":
        appendCurrentToolRecord({
          status: "completed",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          source_count: event.source_count,
          elapsed_ms: event.elapsed_ms,
          sources: event.sources || [],
        });
        setVoiceChatAgentToolStatus(
          t(
            `工具调用完成，已整理 ${event.source_count || 0} 个来源`,
            `Tool completed, organized ${event.source_count || 0} sources`
          )
        );
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
          sourceCount: event.source_count || 0,
          elapsedMs: event.elapsed_ms,
        }));
        return;
      case "tool_call_failed":
        appendCurrentToolRecord({
          status: "failed",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          message: event.message,
          elapsed_ms: event.elapsed_ms,
        });
        setVoiceChatAgentToolStatus(
          event.message || t("工具调用失败", "Tool call failed")
        );
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
          elapsedMs: event.elapsed_ms,
        }));
        return;
      case "tool_call_cancelled":
        appendCurrentToolRecord({
          status: "cancelled",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          reason: event.reason,
          elapsed_ms: event.elapsed_ms,
        });
        setVoiceChatAgentToolStatus(t("工具调用已取消", "Tool call cancelled"));
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
          elapsedMs: event.elapsed_ms,
          reason: event.reason,
        }));
        return;
      case "tool_context_injected":
        appendCurrentToolRecord({
          status: "context_injected",
          provider: event.provider,
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          query: event.query,
          source_count: event.source_count,
          elapsed_ms: event.elapsed_ms,
          sources: event.sources || [],
        });
        setVoiceChatAgentToolStatus(
          t(
            `已将搜索结果交给 ${event.provider} 生成语音回答`,
            `Passed search results to ${event.provider} for a voice answer`
          )
        );
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
          sourceCount: event.source_count,
          elapsedMs: event.elapsed_ms,
        }));
        setVoiceChatStatus(t("正在基于搜索结果语音回答…", "Answering from search results…"));
        return;
      case "tool_result_delivered":
        appendCurrentToolRecord({
          status: "result_delivered",
          provider: event.provider,
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          source_count: event.source_count,
          elapsed_ms: event.elapsed_ms,
          sources: event.sources || [],
        });
        setVoiceChatAgentToolStatus(
          event.status === "failed"
            ? t("工具失败信息已交给模型", "Tool failure was delivered to the model")
            : t("工具结果已交给模型，正在生成回答…", "Tool result delivered; generating the answer…")
        );
        setVoiceChatStatus(t("正在基于工具结果回答…", "Answering from the tool result…"));
        return;
      case "tool_result_delivery_failed":
        appendCurrentToolRecord({
          status: "delivery_failed",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          message: event.message,
        });
        setVoiceChatAgentToolStatus(event.message || t("工具结果提交失败", "Failed to deliver tool result"));
        setVoiceChatStatus(t("工具结果提交失败", "Tool result delivery failed"));
        return;
      case "response_gated":
        stopAssistantPlayback();
        appendCurrentToolRecord({
          status: "response_gated",
          provider: event.provider,
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          query: event.query,
          message: event.message,
        });
        setVoiceChatAgentToolStatus(
          event.message || t("已暂停直接回答，等待工具结果", "Direct answer paused while waiting for tool results")
        );
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
        }));
        setVoiceChatStatus(t("正在等待搜索工具结果…", "Waiting for search tool results…"));
        return;
      case "agent_result":
        appendCurrentToolRecord({
          status: "result",
          tool_name: event.tool_name,
          turn_id: event.turn_id,
          tool_call_id: event.tool_call_id,
          provider_call_id: event.provider_call_id,
          route: event.route,
          query: event.query,
          answer: event.answer,
          source_count: event.source_count,
          elapsed_ms: event.elapsed_ms,
          artifact: event.artifact,
          sources: event.sources || [],
        });
        setVoiceChatAgentSources(event.sources || []);
        if (
          event.artifact?.type === "canvas" ||
          event.artifact?.artifact_type === "canvas" ||
          event.tool_name === "render_canvas" ||
          Boolean(event.artifact?.code)
        ) {
          setVoiceChatCanvas({
            code: event.artifact?.code || "",
            mode: (event.artifact?.mode as "react" | "html") || "react",
            title: event.artifact?.title || event.query || "Canvas Component",
          });
        }
        setVoiceChatAgentRunMeta(buildToolMeta({
          toolName: event.tool_name,
          turnId: event.turn_id,
          sourceCount: event.source_count ?? event.sources.length,
          elapsedMs: event.elapsed_ms,
        }));
        setVoiceChatAgentToolStatus(
          event.tool_name === "render_canvas"
            ? t(`已在侧边画布上实时渲染「${event.artifact?.title || event.query || "组件"}」`, `Rendered "${event.artifact?.title || event.query || "component"}" on canvas`)
            : t(
                `已基于 ${event.sources.length} 个来源生成搜索摘要`,
                `Generated a search summary from ${event.sources.length} sources`
              )
        );
        setVoiceChatStatus(t("工具已完成，等待模型回答…", "Tool finished; waiting for the model…"));
        return;
      case "turn_complete":
        {
          if (event.turn_id && finalizedInterruptedTurnsRef.current.has(event.turn_id)) {
            return;
          }
          if (event.turn_id && currentTurnIdRef.current && event.turn_id !== currentTurnIdRef.current) {
            return;
          }
          currentTurnIdRef.current = event.turn_id || currentTurnIdRef.current;
          if (event.interrupted) {
            currentAssistantInterruptedRef.current = true;
            setVoiceChatAssistantInterrupted(true);
          }
          const retrievedCount = currentMemoriesRetrievedRef.current;
          const retrieveAttempted = currentMemoryRetrieveAttemptedRef.current;
          if (voiceChatLiveTranslate) {
            const hasCommitted = commitPendingLiveTranslatePair();
            if (!hasCommitted) {
              // Boundary timer may have already committed; falling through
              // to commitCompletedTurn() would re-commit currentUserTurnRef /
              // currentAssistantTurnRef from the last syncPendingLiveTranslatePair
              // call, producing exact duplicate messages.
              currentUserTurnRef.current = "";
              currentAssistantTurnRef.current = "";
              setVoiceChatTranscript("");
              setVoiceChatReply("");
            }
            const now = Date.now();
            const speechInFlight =
              liveTranslateSpeechActiveRef.current ||
              now - liveTranslateLastSourceActivityAtRef.current < 1200 ||
              now - liveTranslateLastTargetActivityAtRef.current < 1200;
            if (!speechInFlight) {
              resetLiveTranslateStreamTracking();
            }
          } else {
            commitCompletedTurn();
          }
          setVoiceChatAgentToolStatus("");
          setVoiceChatAgentSources([]);
          setVoiceChatAgentRunMeta("");
          setVoiceChatStatus(
            retrievedCount > 0
              ? t(
                `本轮已完成，回忆了 ${retrievedCount} 条长期记忆`,
                `Turn completed, recalled ${retrievedCount} long-term memories`
              )
              : retrieveAttempted
                ? t("本轮已完成，已尝试回忆但未命中", "Turn completed, recall attempted with no match")
                : t("本轮已完成，继续说话即可", "Turn completed, keep speaking when ready")
          );
          return;
        }
      case "error": {
        if (event.provider === "MOSS" && event.code === "upstream_disconnected" &&
            voiceChatConnectedRef.current && canRetryDropRef.current) {
          canRetryDropRef.current = false;
          pendingDropRestartRef.current = true;
          restartMutedRef.current = isMutedRef.current;
          commitCompletedTurn();
          markNewSessionEpoch();
          stopSessionResources();
          setVoiceChatStatus(t("MOSS-Live 连接中断，正在重新连接…", "MOSS-Live disconnected. Reconnecting…"));
          return;
        }
        let message = event.message;
        if (event.provider === "MOSS") {
          if (event.code === "payment_required") {
            message = t("MOSS-Live 要求付款（HTTP 402）。请检查 MOSS 账户的余额和计费状态。",
              "MOSS-Live requires payment (HTTP 402). Check your MOSS account balance and billing status.");
          } else if (event.code === "upstream_disconnected" || event.code === "upstream_closed") {
            message = t("MOSS-Live 连接中断，请重新开始通话。", "MOSS-Live disconnected. Start the call again.");
          }
        }
        setVoiceChatError(
          message ||
          (IS_HOSTED_BUILD
            ? t(
                "通话出了点问题，请重新开始通话；一直这样的话，换一个模型试试。",
                "Something went wrong with the call. Start it again, or try another model."
              )
            : t(
                `实时语音后端返回错误。建议先选择 DashScope / ${DEFAULT_DASHSCOPE_MODEL} 重试。`,
                `The realtime voice backend returned an error. Try DashScope / ${DEFAULT_DASHSCOPE_MODEL} first.`
              ))
        );
        setVoiceChatStatus(t("实时语音会话出错", "Realtime voice session failed"));
        stopSessionResources();
        return;
      }
      case "session_finished":
        commitPendingLiveTranslatePair();
        markNewSessionEpoch();
        stopSessionResources();
        setVoiceChatStatus(t("实时语音会话已结束", "Realtime voice session ended"));
        return;
      case "coach_feedback": {
        if (!coachCardsActive(coachConfigRef.current)) return;
        const { type: _type, ...feedback } = event;
        void _type;
        attachCoachFeedback(feedback);
        return;
      }
      case "billing":
        publishHostedBalance(event.remaining_seconds);
        return;
      case "billing_warning":
        publishHostedBalance(event.remaining_seconds);
        setVoiceChatStatus(event.message);
        return;
      case "billing_end":
        // The server hangs up right after this; show why instead of the
        // generic "connection closed" message.
        setVoiceChatError(event.message);
        setVoiceChatStatus(event.message);
        return;
      case "coach_config":
      case "pong":
      default:
        return;
    }
  }

  async function startSession({ muted = false, retry = false }: { muted?: boolean; retry?: boolean } = {}) {
    if (voiceChatBusy || voiceChatConnected || voiceChatRecording) {
      return;
    }
    canRetryDropRef.current = !retry;
    pendingCoachRestartRef.current = false;
    setVoiceChatBusy(true);
    setVoiceChatError("");
    const AudioContextCtor = getAudioContextCtor();
    if (
      !navigator.mediaDevices?.getUserMedia ||
      typeof WebSocket === "undefined" ||
      !AudioContextCtor
    ) {
      setVoiceChatSupported(false);
      setVoiceChatBusy(false);
      setVoiceChatError(
        t("当前环境不支持实时语音聊天。", "Realtime voice chat is not supported in this environment.")
      );
      return;
    }

    const effectiveModel = (
      voiceChatModel && isRealtimeVoiceModel(voiceChatProvider, voiceChatModel)
        ? voiceChatModel
        : resolveDefaultModel(voiceChatProvider, providerModelCatalog)
    ).trim();

    if (!effectiveModel || !isRealtimeVoiceModel(voiceChatProvider, effectiveModel)) {
      setVoiceChatBusy(false);
      setVoiceChatError(
        t(
          "当前选择的服务商或模型不支持实时语音通话，请选择实时语音模型后重试。",
          "The selected provider or model does not support realtime voice calls. Please select a realtime voice model and try again."
        )
      );
      return;
    }

    if (voiceChatLiveAvatar && !voiceChatAvatarName.trim()) {
      setVoiceChatBusy(false);
      setVoiceChatError(t("请填写 Google Cloud 中的预置分身名称。", "Enter a prebuilt avatar name from Google Cloud Studio."));
      return;
    }
    try {
      voiceChatVideoStream.dispatchEvent(new Event("reset"));
      const sessionEpoch = markNewSessionEpoch();
      setVoiceChatStatus(t("正在连接实时语音会话…", "Connecting to the realtime voice session…"));
      let memoryGroupId = "";
      try {
        memoryGroupId = await ensureEverMemConversationGroupId("voice_chat", voiceChatMemoryGroupId);
      } catch {
        memoryGroupId = "";
      }
      if (sessionEpochRef.current !== sessionEpoch) {
        // A newer session took over while the EverMem round-trip was in
        // flight — do not clobber its shared refs/state.
        return;
      }
      memoryGroupId = persistEverMemConversationGroupId("voice_chat", memoryGroupId);
      currentUserTurnRef.current = "";
      currentAssistantTurnRef.current = "";
      resetLiveTranslateStreamTracking();
      currentTurnIdRef.current = "";
      currentAssistantInterruptedRef.current = false;
      pendingInterruptionRef.current = null;
      handledInterruptionCandidatesRef.current.clear();
      finalizedInterruptionCandidatesRef.current.clear();
      finalizedInterruptedTurnsRef.current.clear();
      currentMemoriesRetrievedRef.current = 0;
      currentMemorySavedRef.current = false;
      currentMemoryRetrieveAttemptedRef.current = false;
      currentLocalPendingCountRef.current = 0;
      currentCloudCountRef.current = 0;
      setVoiceChatTranscript("");
      setVoiceChatReply("");
      setVoiceChatMemoriesRetrieved(0);
      setVoiceChatMemoryWriteStatus("");
      setVoiceChatMemorySourceStatus("");
      setVoiceChatAgentToolStatus("");
      setVoiceChatAgentSources([]);
      setVoiceChatAgentRunMeta("");
      setVoiceChatAssistantInterrupted(false);
      setVoiceChatInterruptionState({ phase: "idle" });
      setVoiceChatMetrics(EMPTY_VOICE_CHAT_METRICS);
      setVoiceChatMemoryScope("");
      setVoiceChatMemoryGroupId(memoryGroupId);

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      if (sessionEpochRef.current !== sessionEpoch) {
        // Superseded during the mic-permission prompt — release the mic we
        // just opened instead of leaking live tracks.
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      mediaStreamRef.current = stream;
      if (muted) {
        isMutedRef.current = true;
        setVoiceChatMuted(true);
        stream.getTracks().forEach((track) => {
          track.enabled = false;
        });
      }

      // The default "interactive" output buffer (~10 ms) underruns on any CPU
      // hiccup, and the device then repeats its last 128-frame block — an
      // audible 375 Hz buzz. "playback" only buys 20 ms in Chromium 152.
      const audioContext = new AudioContextCtor({ latencyHint: PLAYBACK_OUTPUT_LATENCY_SECONDS });
      audioContextRef.current = audioContext;
      await audioContext.resume();
      if (sessionEpochRef.current !== sessionEpoch) {
        // Superseded while resuming the audio context — tear down only the
        // objects this invocation owns.
        void audioContext.close().catch(() => { });
        return;
      }
      const assistantGain = audioContext.createGain();
      assistantGain.gain.value = 1;
      assistantGain.connect(audioContext.destination);
      assistantGainRef.current = assistantGain;

      const micAnalyser = audioContext.createAnalyser();
      micAnalyser.fftSize = 64;
      micAnalyserRef.current = micAnalyser;
      setMicAnalyser(micAnalyser);

      const assistantAnalyser = audioContext.createAnalyser();
      assistantAnalyser.fftSize = 64;
      assistantGain.connect(assistantAnalyser);
      assistantAnalyserRef.current = assistantAnalyser;
      setAssistantAnalyser(assistantAnalyser);

      traceSelection("connect", `${voiceChatProvider}/${effectiveModel}/${voiceChatVoice}`);
      const coachAllowed = !voiceChatLiveTranslate && coachSupportedModel(effectiveModel);
      const wsUrl = buildVoiceChatWebSocketUrl({
        provider: voiceChatProvider,
        model: effectiveModel || undefined,
        voice: voiceChatVoice,
        avatarName: voiceChatLiveAvatar ? voiceChatAvatarName : undefined,
        accent: supportsRealtimeAccent(voiceChatProvider, effectiveModel) ? voiceChatAccent : undefined,
        translationMode: voiceChatLiveTranslate ? voiceChatTranslationMode : undefined,
        sourceLanguageCode: voiceChatLiveTranslate ? voiceChatSourceLanguageCode : undefined,
        targetLanguageCode: voiceChatLiveTranslate ? voiceChatTargetLanguageCode : undefined,
        echoTargetLanguage: voiceChatLiveTranslate ? voiceChatEchoTargetLanguage : undefined,
        enableVoiceClone: (voiceChatProvider === DASHSCOPE_PROVIDER && voiceChatLiveTranslate) ? voiceChatEnableVoiceClone : undefined,
        voiceCloneFrequency: (voiceChatProvider === DASHSCOPE_PROVIDER && voiceChatLiveTranslate) ? voiceChatVoiceCloneFrequency : undefined,
        clientTrace: serializeSelectionTrace(),
        tutor:
          coachConfigRef.current.tutor && coachAllowed
            ? {
                targetLanguage: coachConfigRef.current.target_language,
                nativeLanguage: coachConfigRef.current.native_language,
                level: coachConfigRef.current.level,
                scenario: coachConfigRef.current.scenario,
                feedbackMode: coachConfigRef.current.feedback_mode,
                learner: coachConfigRef.current.learner,
              }
            : undefined,
      });
      const ws = new WebSocket(wsUrl);
      const memoryConfig = buildVoiceChatSessionConfig(memoryGroupId || undefined);
      ws.binaryType = "arraybuffer";
      websocketRef.current = ws;
      // Live translate / transcription never carry the coach, so their prompt cannot go stale.
      sessionTutorKeyRef.current = coachAllowed ? tutorPromptKey(coachConfigRef.current) : null;
      audioInputReadyRef.current = false;
      nextPlaybackTimeRef.current = audioContext.currentTime + 0.12;

      ws.onmessage = (message) => {
        if (sessionEpochRef.current !== sessionEpoch) {
          return;
        }
        if (typeof message.data !== "string") {
          return;
        }
        try {
          handleRealtimeEvent(JSON.parse(message.data) as VoiceChatServerEvent);
        } catch {
          setVoiceChatError(t("实时语音消息解析失败。", "Failed to parse a realtime voice message."));
        }
      };

      ws.onerror = () => {
        if (sessionEpochRef.current !== sessionEpoch) {
          return;
        }
        // Do not overwrite a specific error already reported by the backend server event
        setVoiceChatError((prev) =>
          prev ||
          t(
            `实时语音连接失败。请确认后端正在运行，并且模型支持实时语音：${voiceChatProvider} / ${voiceChatModel || "默认模型"}。`,
            `Realtime voice connection failed. Confirm the backend is running and the model supports realtime voice: ${voiceChatProvider} / ${voiceChatModel || "default model"}.`
          )
        );
        setVoiceChatStatus(t("实时语音连接失败", "Realtime voice connection failed"));
      };

      ws.onclose = (event) => {
        if (sessionEpochRef.current !== sessionEpoch) {
          return;
        }
        stopSessionResources();
        if (event.code !== 1000) {
          const authMsg = event.code === 1008
            ? IS_HOSTED_BUILD
              ? t("登录已失效，请退出后重新登录。", "Your login expired. Log out and log in again.")
              : t("实时语音认证失败：请在右上角登录账号或配置访问 Token 后重试。", "Realtime voice authentication failed: please login or provide an access token.")
            : "";
          // Neighbours need to know what to do, not the socket close code.
          const hostedDropMsg = IS_HOSTED_BUILD
            ? t(
                "通话连接中断了，多半是网络不稳。请检查网络后重新开始通话。",
                "The call dropped, most likely a network hiccup. Check your connection and start it again."
              )
            : "";
          setVoiceChatError((prev) => prev || authMsg || hostedDropMsg || t(
            `实时语音连接已关闭（code=${event.code}${event.reason ? `, reason=${event.reason}` : ""}）。建议先选择 DashScope / ${DEFAULT_DASHSCOPE_MODEL} 重试。`,
            `Realtime voice connection closed (code=${event.code}${event.reason ? `, reason=${event.reason}` : ""}). Try DashScope / ${DEFAULT_DASHSCOPE_MODEL} first.`
          ));
        }
        setVoiceChatStatus((prev) => (
          prev.includes(t("出错", "failed"))
            ? prev
            : t("实时语音会话已结束", "Realtime voice session ended")
        ));
      };

      ws.onopen = () => {
        if (sessionEpochRef.current !== sessionEpoch || websocketRef.current !== ws) {
          return;
        }
        if (memoryConfig) {
          ws.send(JSON.stringify({ type: "config", memory: memoryConfig }));
        }
        if (coachCardsActive(coachConfigRef.current) && coachAllowed) {
          sendCoachConfig(ws, coachConfigRef.current);
        }
        const source = audioContext.createMediaStreamSource(stream);
        if (micAnalyserRef.current) {
          source.connect(micAnalyserRef.current);
        }
        const processor = audioContext.createScriptProcessor(4096, 1, 1);
        const muteGain = audioContext.createGain();
        muteGain.gain.value = 0;
        let localSpeechActive = false;
        let localSpeechFrames = 0;
        let localSilenceFrames = 0;
        const echoGatePreroll: ArrayBuffer[] = [];

        processor.onaudioprocess = (audioEvent) => {
          if (sessionEpochRef.current !== sessionEpoch || ws.readyState !== WebSocket.OPEN || isMutedRef.current) {
            return;
          }
          if (!audioInputReadyRef.current) {
            return;
          }
          const input = audioEvent.inputBuffer.getChannelData(0);
          let gateEcho = false;
          if ((voiceChatProvider === GOOGLE_PROVIDER || voiceChatProvider === AGENT_PLATFORM_PROVIDER || voiceChatProvider === VERCEL_PROVIDER || voiceChatLiveTranslate) && input.length > 0) {
            let energy = 0;
            for (let index = 0; index < input.length; index += 1) {
              energy += input[index] * input[index];
            }
            const rms = Math.sqrt(energy / input.length);
            const isAssistantActive =
              !voiceChatLiveTranslate && (
                playingSourcesRef.current.length > 0 ||
                (audioContextRef.current && nextPlaybackTimeRef.current > audioContextRef.current.currentTime)
              );
            gateEcho = voiceChatProvider === VERCEL_PROVIDER && Boolean(isAssistantActive);
            const speechRmsThreshold = isAssistantActive ? 0.055 : 0.025;
            const requiredSpeechFrames = isAssistantActive ? 5 : 2;
            if (rms >= speechRmsThreshold) {
              localSpeechFrames += 1;
              localSilenceFrames = 0;
              if (!localSpeechActive && localSpeechFrames >= requiredSpeechFrames) {
                localSpeechActive = true;
                if (voiceChatLiveTranslate) {
                  markLiveTranslateSpeechStarted();
                } else {
                  ws.send(JSON.stringify({ type: "speech_activity_started" }));
                }
              }
            } else {
              localSpeechFrames = 0;
              if (localSpeechActive) {
                localSilenceFrames += 1;
                if (localSilenceFrames >= 5) {
                  localSpeechActive = false;
                  localSilenceFrames = 0;
                  if (voiceChatLiveTranslate) {
                    markLiveTranslateSpeechEnded();
                  }
                }
              }
            }
          }
          const pcm = encodePcm16k(input, audioContext.sampleRate);
          if (pcm.byteLength === 0) {
            return;
          }
          if (gateEcho && !localSpeechActive) {
            echoGatePreroll.push(pcm);
            if (echoGatePreroll.length > VERCEL_ECHO_GATE_PREROLL_FRAMES) {
              echoGatePreroll.shift();
            }
            return;
          }
          if (localSpeechActive) {
            echoGatePreroll.forEach((frame) => ws.send(frame));
          }
          echoGatePreroll.length = 0;
          ws.send(pcm);
        };

        source.connect(processor);
        processor.connect(muteGain);
        muteGain.connect(audioContext.destination);

        sourceRef.current = source;
        processorRef.current = processor;
        muteGainRef.current = muteGain;
      };
    } catch (err) {
      stopSessionResources();
      setVoiceChatError(
        normalizeVoiceCaptureError(
          err,
          formatErrorMessage(err, t("启动实时语音聊天失败。", "Failed to start realtime voice chat.")),
          t
        )
      );
      setVoiceChatStatus(t("实时语音不可用", "Realtime voice chat is unavailable"));
    }
  }

  function stopSession() {
    const ws = websocketRef.current;
    if (ws?.readyState === WebSocket.OPEN && voiceChatProvider === DASHSCOPE_PROVIDER &&
        voiceChatModel.trim().toLowerCase() === "qwen3.8-livetranslate-flash-realtime") {
      // Stop capture/playback immediately but retain the socket and event epoch
      // until the server flushes the final translation segment.
      audioInputReadyRef.current = false;
      processorRef.current?.disconnect();
      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      stopAssistantPlayback();
      setVoiceChatBusy(true);
      setVoiceChatRecording(false);
      setVoiceChatStatus(t("正在完成最后一句翻译…", "Finishing the final translation…"));
      liveTranslateFinishTimerRef.current = setTimeout(() => {
        commitPendingLiveTranslatePair();
        markNewSessionEpoch();
        stopSessionResources();
        setVoiceChatStatus(t("实时语音会话已结束", "Realtime voice session ended"));
      }, 16000);
      ws.send(JSON.stringify({ type: "stop" }));
      return;
    }
    markNewSessionEpoch();
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "stop" }));
    }
    if (voiceChatLiveTranslate) {
      if (!commitPendingLiveTranslatePair()) {
        commitCompletedTurn();
      }
      resetLiveTranslateStreamTracking();
    } else {
      commitCompletedTurn();
    }
    stopSessionResources();
    setVoiceChatStatus(t("实时语音会话已结束", "Realtime voice session ended"));
  }

  async function onToggleRecording() {
    if (voiceChatBusy) {
      return;
    }
    if (voiceChatConnected || voiceChatRecording) {
      stopSession();
      return;
    }
    await startSession();
  }

  stopSessionRef.current = stopSession;

  // Second half of a coach-settings reconnect: start again once the old
  // session has fully torn down.
  useEffect(() => {
    if ((!pendingCoachRestartRef.current && !pendingDropRestartRef.current) || voiceChatConnected || voiceChatBusy || voiceChatRecording) return;
    pendingCoachRestartRef.current = false;
    const muted = restartMutedRef.current;
    restartMutedRef.current = false;
    const retry = pendingDropRestartRef.current;
    pendingDropRestartRef.current = false;
    void startSessionRef.current({ muted, retry });
  }, [voiceChatConnected, voiceChatBusy, voiceChatRecording]);

  useEffect(() => () => {
    if (coachRestartTimerRef.current !== null) clearTimeout(coachRestartTimerRef.current);
  }, []);

  const onToggleMute = useCallback(() => {
    setVoiceChatMuted((prev) => {
      const next = !prev;
      isMutedRef.current = next;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach((track) => {
          track.enabled = !next;
        });
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!voiceChatConnected) {
      setVoiceChatDuration(0);
      return;
    }
    const timer = setInterval(() => {
      setVoiceChatDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [voiceChatConnected]);

  async function onLoadVoiceAgentHistory(limit = 20) {
    setVoiceAgentHistoryBusy(true);
    setVoiceAgentHistoryError("");
    try {
      const [response, metrics] = await Promise.all([
        listVoiceAgentSessions(limit),
        fetchVoiceAgentMetricsSummary(200),
      ]);
      setVoiceAgentHistorySessions(Array.isArray(response.sessions) ? response.sessions : []);
      setVoiceAgentMetricsSummary(metrics);
    } catch (err) {
      setVoiceAgentHistoryError(
        formatErrorMessage(
          err,
          t("加载历史语音 Agent 会话失败。", "Failed to load voice agent session history.")
        )
      );
    } finally {
      setVoiceAgentHistoryBusy(false);
    }
  }

  async function onOpenVoiceAgentSession(sessionId: string) {
    const cleanSessionId = String(sessionId || "").trim();
    if (!cleanSessionId) {
      return;
    }
    setVoiceAgentHistoryBusy(true);
    setVoiceAgentHistoryError("");
    setVoiceAgentHistoryDetail(null);
    setVoiceAgentHistoryExportText("");
    try {
      const detail = await fetchVoiceAgentSession(cleanSessionId);
      setVoiceAgentHistoryDetail(detail);
    } catch (err) {
      setVoiceAgentHistoryError(
        formatErrorMessage(
          err,
          t("加载历史语音 Agent 会话详情失败。", "Failed to load voice agent session detail.")
        )
      );
    } finally {
      setVoiceAgentHistoryBusy(false);
    }
  }

  function onExportVoiceAgentSession(): string {
    if (!voiceAgentHistoryDetail) {
      setVoiceAgentHistoryError(
        t("请先打开一个历史语音 Agent 会话。", "Open a voice agent session before exporting.")
      );
      return "";
    }
    const exported = JSON.stringify(
      {
        exported_at: new Date().toISOString(),
        session: voiceAgentHistoryDetail,
      },
      null,
      2
    );
    setVoiceAgentHistoryExportText(exported);
    const clipboard = typeof navigator !== "undefined" ? navigator.clipboard : undefined;
    if (clipboard?.writeText) {
      void clipboard.writeText(exported).catch(() => undefined);
    }
    return exported;
  }

  const sessionSummary = useMemo(() => voiceChatMessages, [voiceChatMessages]);
  const voiceChatArchiveMessages = useMemo(() => {
    const currentUser = currentUserTurnRef.current.trim();
    const currentAssistant = voiceChatReply.trim();
    if (!currentUser && !currentAssistant) {
      return voiceChatMessages;
    }
    const next = [...voiceChatMessages];
    if (currentUser) {
      next.push({
        role: "user" as const,
        content: currentUser,
        memorySaved: currentMemorySavedRef.current,
        turnId: currentTurnIdRef.current || undefined,
      });
    }
    if (currentAssistant) {
      next.push({
        role: "assistant" as const,
        content: currentAssistant,
        memoriesUsed: currentMemoriesRetrievedRef.current > 0 ? currentMemoriesRetrievedRef.current : undefined,
        memorySourceSummary: buildMemorySourceSummary({
          attempted: currentMemoryRetrieveAttemptedRef.current,
          total: currentMemoriesRetrievedRef.current,
          localPendingCount: currentLocalPendingCountRef.current,
          cloudCount: currentCloudCountRef.current,
          explicit: currentMemoryExplicitRef.current,
        }) || undefined,
        memoryRetrievalAttempted: currentMemoryRetrieveAttemptedRef.current,
        turnId: currentTurnIdRef.current || undefined,
        interrupted: currentAssistantInterruptedRef.current || undefined,
      });
    }
    return next;
  }, [voiceChatMessages, voiceChatTranscript, voiceChatTranscriptIsInterim, voiceChatReply]);

  const duplexInputError = t(
    "Gemini Live Duplex 1 不支持文字或附件，请使用麦克风通话。草稿已保留。",
    "Gemini Live Duplex 1 does not accept typed messages or attachments. Use the microphone to talk. Your draft stays in the composer.",
  );

  const sendTextMessage = useCallback((text: string, attachments: ChatAttachment[] = []): boolean => {
    if (isGoogleDuplexModel(voiceChatModel)) {
      setVoiceChatError(duplexInputError);
      return false;
    }
    const ws = websocketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const cleanText = text.trim();
    if (!cleanText && attachments.length === 0) {
      return false;
    }

    // Format attachments
    let formattedText = cleanText;
    const textAttachments = attachments.filter((att) => att.type !== "image" && !att.dataUrl?.startsWith("data:image/"));
    const imageAttachments = attachments.filter((att) => att.type === "image" || att.dataUrl?.startsWith("data:image/"));

    if (textAttachments.length > 0) {
      const formatted = textAttachments
        .map((att) => `[Attachment: ${att.name}]\n---\n${att.content || ""}\n---`)
        .join("\n\n");
      formattedText = formattedText ? `${formatted}\n\n${formattedText}` : formatted;
    }

    if (imageAttachments.length > 0) {
      const firstImage = imageAttachments[0];
      ws.send(
        JSON.stringify({
          type: "media_input",
          media_type: "image",
          mime_type: firstImage.mimeType || "image/jpeg",
          data: firstImage.dataUrl || firstImage.content,
          text: formattedText,
        })
      );
    } else {
      ws.send(
        JSON.stringify({
          type: "text_input",
          text: formattedText,
        })
      );
    }

    const userMsg: ChatMessage = {
      role: "user",
      content: cleanText || (imageAttachments.length > 0 ? t("[发送图片]", "[Sent image]") : t("[发送附件]", "[Sent attachment]")),
      attachments: attachments.map((att) => ({ ...att })),
      id: createMessageId(),
    };
    setVoiceChatMessages((prev) => [...prev, userMsg]);
    setVoiceChatReply("");
    setVoiceChatStatus(t("已发送输入，等待回复…", "Message sent, waiting for reply…"));
    return true;
  }, [t, voiceChatModel, duplexInputError]);

  // Keep the stable composer callback, but start with the latest model, face,
  // voice and accent instead of the values captured on the first render.
  const startSessionRef = useRef(startSession);
  startSessionRef.current = startSession;
  const startRecordingWithInitialPrompt = useCallback(async (prompt: string, attachments: ChatAttachment[] = []) => {
    if (isGoogleDuplexModel(voiceChatModel)) {
      setVoiceChatError(duplexInputError);
      return;
    }
    pendingInitialPromptRef.current = { prompt, attachments };
    await startSessionRef.current();
  }, [voiceChatModel, duplexInputError]);

  const recallMemory = useCallback((query: string): boolean => {
    const ws = websocketRef.current;
    if (!ws || ws.readyState !== WebSocket.OPEN) {
      return false;
    }
    const cleanQuery = (query || "").trim();
    if (!cleanQuery) {
      return false;
    }
    ws.send(JSON.stringify({ type: "recall", query: cleanQuery }));
    return true;
  }, []);

  function replaceSession(messages: ChatMessage[], memoryGroupId = "") {
    const normalizedGroupId = (memoryGroupId || "").trim();
    markNewSessionEpoch();
    stopSessionResources();
    currentUserTurnRef.current = "";
    currentAssistantTurnRef.current = "";
    resetLiveTranslateStreamTracking();
    currentTurnIdRef.current = "";
    currentAssistantInterruptedRef.current = false;
    pendingInterruptionRef.current = null;
    handledInterruptionCandidatesRef.current.clear();
    finalizedInterruptionCandidatesRef.current.clear();
    finalizedInterruptedTurnsRef.current.clear();
    currentMemoriesRetrievedRef.current = 0;
    currentMemorySavedRef.current = false;
    currentMemoryRetrieveAttemptedRef.current = false;
    currentLocalPendingCountRef.current = 0;
    currentCloudCountRef.current = 0;
    resetCurrentToolRecords();
    setVoiceChatMessages(Array.isArray(messages) ? ensureMessageIds(messages) : []);
    setVoiceChatTranscript("");
    setVoiceChatReply("");
    setVoiceChatMemoriesRetrieved(0);
    setVoiceChatError("");
    setVoiceChatMemoryWriteStatus("");
    setVoiceChatMemorySourceStatus("");
    setVoiceChatAgentToolStatus("");
    setVoiceChatAgentSources([]);
    setVoiceChatAgentRunMeta("");
    setVoiceChatAssistantInterrupted(false);
    setVoiceChatInterruptionState({ phase: "idle" });
    setVoiceChatMetrics(EMPTY_VOICE_CHAT_METRICS);
    setVoiceChatStatus(
      messages.length
        ? t("已恢复历史实时语音会话", "Restored a previous realtime voice session")
        : t("点击开始实时语音聊天", "Click to start realtime voice chat")
    );
    if (normalizedGroupId) {
      setVoiceChatMemoryGroupId(persistEverMemConversationGroupId("voice_chat", normalizedGroupId));
    } else {
      clearPersistedEverMemConversationGroupId("voice_chat");
      setVoiceChatMemoryGroupId("");
    }
  }

  return {
    voiceChatAvatarSupported,
    voiceChatScreenShareSupported,
    voiceChatScreenShare,
    voiceChatLiveAvatar,
    voiceChatAvatarName,
    voiceChatAccent,
    onAccentChange: (accent: string) => setVoiceChatAccent(
      GEMINI_LIVE_ACCENTS.some((item) => item.value === accent) ? accent : ""
    ),
    voiceChatVideoStream,
    onAvatarEnabledChange: setVoiceChatAvatarEnabled,
    onAvatarNameChange: handleAvatarNameChange,
    voiceChatProvider,
    voiceChatProviderOptions: resolvedProviders,
    voiceChatModel,
    voiceChatModelOptions,
    voiceChatRealtimeChoicesByProvider,
    voiceChatVoice,
    voiceChatVoiceLabel,
    voiceChatVoiceOptions,
    voiceChatVoiceOptionsFor,
    voiceChatLiveTranslate,
    voiceChatCoachConfig,
    voiceChatCoachSupported,
    onCoachConfigChange: updateVoiceChatCoachConfig,
    onDismissCoachFeedback: dismissCoachFeedback,
    onSaveCoachItem: saveCoachItem,
    voiceChatTranslationMode,
    voiceChatSourceLanguageCode,
    voiceChatTargetLanguageCode,
    voiceChatTargetLanguageLabel,
    voiceChatTargetLanguageOptions,
    voiceChatEchoTargetLanguage,
    voiceChatEnableVoiceClone,
    voiceChatVoiceCloneFrequency,
    voiceChatBusy,
    voiceChatRecording,
    voiceChatConnected,
    voiceChatSupported,
    voiceChatStatus,
    voiceChatError,
    voiceChatTranscript,
    voiceChatTranscriptIsInterim,
    voiceChatReply,
    voiceChatMemoriesRetrieved,
    voiceChatMessages,
    voiceChatArchiveMessages,
    voiceChatInterruptionState,
    voiceChatAssistantInterrupted,
    voiceChatMetrics,
    sessionSummary,
    onToggleRecording,
    onProviderChange: (provider: string) => {
      traceSelection("providerChange", `${voiceChatProvider}->${provider}`);
      hasExplicitVoiceSelectionRef.current = true;
      setVoiceChatProvider(provider);
      setVoiceChatModel(resolveDefaultModel(provider, providerModelCatalog));
    },
    onModelChange: (model: string) => {
      traceSelection("modelChange", `${voiceChatModel}->${model}`);
      hasExplicitVoiceSelectionRef.current = true;
      setVoiceChatModel(model);
    },
    onVoiceChange: setVoiceChatVoice,
    onTranslationModeChange: setVoiceChatTranslationMode,
    onSourceLanguageCodeChange: setVoiceChatSourceLanguageCode,
    onTargetLanguageCodeChange: setVoiceChatTargetLanguageCode,
    onEchoTargetLanguageChange: setVoiceChatEchoTargetLanguage,
    onVoiceCloneToggle: setVoiceChatEnableVoiceClone,
    onVoiceCloneFrequencyChange: setVoiceChatVoiceCloneFrequency,
    onSwapLanguages: () => {
      const nextSource = voiceChatTargetLanguageCode;
      const nextTarget = voiceChatSourceLanguageCode;
      setVoiceChatSourceLanguageCode(nextSource);
      setVoiceChatTargetLanguageCode(nextTarget);
    },
    onPresetLanguagePairSelect: (source: string, target: string) => {
      setVoiceChatSourceLanguageCode(source);
      setVoiceChatTargetLanguageCode(target);
    },
    onResetSession: () => {
      markNewSessionEpoch();
      stopSessionResources();
      currentUserTurnRef.current = "";
      currentAssistantTurnRef.current = "";
      resetLiveTranslateStreamTracking();
      currentTurnIdRef.current = "";
      currentAssistantInterruptedRef.current = false;
      pendingInterruptionRef.current = null;
      handledInterruptionCandidatesRef.current.clear();
      finalizedInterruptionCandidatesRef.current.clear();
      finalizedInterruptedTurnsRef.current.clear();
      currentMemoriesRetrievedRef.current = 0;
      currentMemoryRetrieveAttemptedRef.current = false;
      currentLocalPendingCountRef.current = 0;
      currentCloudCountRef.current = 0;
      currentMemoryExplicitRef.current = false;
      resetCurrentToolRecords();
      setVoiceChatTranscript("");
      setVoiceChatReply("");
      setVoiceChatMemoriesRetrieved(0);
      setVoiceChatMessages([]);
      coachFeedbackByTextRef.current.clear();
      setVoiceChatError("");
      setVoiceChatStatus(t("点击开始实时语音聊天", "Click to start realtime voice chat"));
      setVoiceChatMemoryWriteStatus("");
      setVoiceChatMemorySourceStatus("");
      setVoiceChatMemoryScope("");
      setVoiceChatAgentToolStatus("");
      setVoiceChatAgentSources([]);
      setVoiceChatAgentRunMeta("");
      setVoiceChatAssistantInterrupted(false);
      setVoiceChatInterruptionState({ phase: "idle" });
      setVoiceChatMetrics(EMPTY_VOICE_CHAT_METRICS);
      setVoiceChatMuted(false);
      setVoiceChatDuration(0);
      setVoiceChatAssistantSpeaking(false);
      isMutedRef.current = false;
      clearPersistedEverMemConversationGroupId("voice_chat");
      setVoiceChatMemoryGroupId("");
    },
    voiceChatMuted,
    voiceChatDuration,
    voiceChatAssistantSpeaking,
    onToggleMute,
    voiceChatMemoryWriteStatus,
    voiceChatMemorySourceStatus,
    voiceChatMemoryScope,
    voiceChatAgentToolStatus,
    voiceChatAgentSources,
    voiceChatAgentRunMeta,
    voiceChatMemoryGroupId,
    voiceAgentHistorySessions,
    voiceAgentHistoryDetail,
    voiceAgentHistoryBusy,
    voiceAgentHistoryError,
    voiceAgentHistoryExportText,
    voiceAgentMetricsSummary,
    onLoadVoiceAgentHistory,
    onOpenVoiceAgentSession,
    onExportVoiceAgentSession,
    replaceSession,
    sendTextMessage,
    recallMemory,
    startRecordingWithInitialPrompt,
    micAnalyser,
    assistantAnalyser,
    voiceChatCanvas,
    setVoiceChatCanvas,
  };
}

export type UseVoiceChatResult = ReturnType<typeof useVoiceChat>;
