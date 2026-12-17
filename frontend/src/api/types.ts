export type VoiceInfo = {
  name: string;
  short_name: string;
  locale: string;
  gender: string;
};

export type VoicesResponse = {
  count: number;
  voices: VoiceInfo[];
};

export type TtsAudioResponse = {
  blob: Blob;
  memorySaved: boolean;
  voice?: string;
  engine?: string;
};

export type TtsEngine = "edge" | "qwen_flash" | "minimax" | "xiaomi" | "openai" | "elevenlabs" | "chattts" | "gpt_sovits" | "doubao" | "cartesia" | "soniox" | "gemini" | "vercel_gemini";

export type ChatAttachment = {
  name: string;
  content: string;
  type?: "text" | "image" | "pdf" | "audio" | "file";
  mimeType?: string;
  dataUrl?: string;
  url?: string;
  size?: number;
};

export type VoiceAgentSource = {
  title: string;
  uri: string;
  snippet: string;
  source_type: string;
  score?: number;
};

export type VoiceAgentArtifact = {
  type: string;
  artifact_type?: string;
  code?: string;
  mode?: string;
  title?: string;
  run_id?: number;
  agent_run_id?: string;
  status?: string;
  topic?: string;
  current_step?: string;
  source_text?: string;
  target_language?: string;
  translated_text?: string;
  transcript_excerpt?: string;
  summary?: string;
  text?: string;
  audio_path?: string;
  voice?: string;
  engine?: string;
  rate?: string;
  cache_hit?: boolean;
  provider?: string;
  model?: string;
};

export type VoiceAgentToolRecord = {
  status:
    | "started"
    | "progress"
    | "completed"
    | "failed"
    | "cancelled"
    | "context_injected"
    | "result_delivered"
    | "delivery_failed"
    | "response_gated"
    | "result";
  tool_name?: string;
  turn_id?: string;
  tool_call_id?: string;
  provider_call_id?: string;
  route?: "native" | "compatibility";
  query?: string;
  message?: string;
  answer?: string;
  source_count?: number;
  elapsed_ms?: number;
  reason?: string;
  provider?: string;
  stage?: string;
  sources?: VoiceAgentSource[];
  artifact?: VoiceAgentArtifact;
};

export type VoiceAgentSessionHistory = {
  id: string;
  provider: string;
  model: string;
  voice: string;
  status: string;
  started_at: string;
  ended_at?: string;
  meta?: Record<string, unknown>;
};

export type VoiceAgentTurnHistory = {
  id: number;
  session_id: string;
  turn_id: string;
  user_text: string;
  assistant_text: string;
  memory_payload?: Record<string, unknown>;
  completed: boolean;
  interrupted?: boolean;
  completion_status?: "pending" | "in_progress" | "completed" | "interrupted" | string;
  started_at: string;
  completed_at?: string;
};

export type VoiceAgentToolEventHistory = {
  id: number;
  session_id: string;
  turn_id: string;
  event_type: string;
  tool_name: string;
  query: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export type VoiceAgentTimelineEventHistory = {
  id: string;
  event_type: string;
  source: string;
  turn_id: string;
  tool_name: string;
  query: string;
  text: string;
  timestamp: string;
  payload: Record<string, unknown>;
  elapsed_ms?: number;
  provider?: string;
  transport?: string;
  stage?: string;
  sequence_no?: number;
};

export type VoiceAgentSessionHistoryListResponse = {
  count: number;
  sessions: VoiceAgentSessionHistory[];
};

export type AgentRunSummary = {
  id: string;
  run_type: string;
  source_kind: string;
  source_run_id: string;
  title: string;
  status: string;
  current_step: string;
  provider: string;
  model: string;
  input_payload?: Record<string, unknown>;
  result_payload?: Record<string, unknown>;
  created_at: string;
  updated_at: string;
  completed_at?: string;
};

export type VoiceAgentRunLink = {
  id: number;
  agent_run_id: string;
  voice_session_id: string;
  voice_turn_id: string;
  relation_type: string;
  meta?: Record<string, unknown>;
  created_at: string;
  run: AgentRunSummary;
};

export type MetricDistribution = {
  count: number;
  avg: number | null;
  p50: number | null;
  p95: number | null;
  min: number | null;
  max: number | null;
};

export type VoiceAgentMetricBreakdown = {
  provider: string;
  session_count: number;
  turn_count: number;
  completed_turn_count: number;
  interrupted_turn_count: number;
  decision_count: number;
  classifications: Record<string, number>;
  false_interruption_rate: number | null;
  first_audio_ms: MetricDistribution;
  interruption_decision_ms: MetricDistribution;
  interruption_stop_ms: MetricDistribution;
  turn_completion_ms: MetricDistribution;
};

export type VoiceAgentMetricsSummary = VoiceAgentMetricBreakdown & {
  providers: VoiceAgentMetricBreakdown[];
};

export type VoiceAgentSessionHistoryDetailResponse = VoiceAgentSessionHistory & {
  turns: VoiceAgentTurnHistory[];
  tool_events: VoiceAgentToolEventHistory[];
  timeline: VoiceAgentTimelineEventHistory[];
  agent_run_links?: VoiceAgentRunLink[];
};

export type VoiceAgentTrajectoryDay = {
  date: string;
  duration_seconds: number;
  turn_count: number;
  session_count: number;
  user_words: number;
  assistant_words: number;
  level: number;
};

export type VoiceAgentTrajectoryPeakDay = {
  date: string;
  duration_seconds: number;
  turn_count: number;
};

export type VoiceAgentTrajectoryResponse = {
  current_streak: number;
  longest_streak: number;
  total_seconds: number;
  total_turns: number;
  total_sessions: number;
  active_days: number;
  peak_day: VoiceAgentTrajectoryPeakDay | null;
  daily_activity: Record<string, VoiceAgentTrajectoryDay>;
};

export type ChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
  reasoningContent?: string;
  attachments?: ChatAttachment[];
  memoriesUsed?: number;
  memorySaved?: boolean;
  memorySourceSummary?: string;
  memoryRetrievalAttempted?: boolean;
  toolCalls?: VoiceAgentToolRecord[];
  turnId?: string;
  interrupted?: boolean;
  /** Speaking-coach review of a user utterance (realtime voice only). */
  coach?: CoachFeedback;
  /** Stable client-side identity used for React keys and per-message UI state. */
  id?: string;
};

export type CoachLevel = "beginner" | "intermediate" | "advanced" | "ielts";

export type TutorScenario = "free_talk" | "daily_life" | "workplace" | "travel" | "job_interview" | "ielts";

export type CoachConfig = {
  /** Written feedback cards from a separate text model; only used while the coach (tutor) is on. */
  enabled: boolean;
  target_language: string;
  native_language: string;
  level: CoachLevel;
  /** Speaking coach: the realtime voice model itself coaches the learner live (system prompt). */
  tutor: boolean;
  scenario: TutorScenario;
  /** When the voice tutor offers spoken feedback. Absent = natural conversation. */
  feedback_mode?: "conversation" | "on_request";
  /** Who is learning: a child gets a gentler, playful coach. Absent = adult. */
  learner?: "child" | "adult";
};

export type CoachIssue = {
  type: "grammar" | "word_choice" | "naturalness" | "pronunciation" | "fluency";
  original: string;
  suggestion: string;
  explanation: string;
};

export type CoachFeedback = {
  id: number;
  verdict: "good" | "improve";
  user_text: string;
  corrected: string;
  issues: CoachIssue[];
  vocabulary: { term: string; meaning: string }[];
  tip: string;
  /** Text model that wrote the review (not the realtime voice model). */
  reviewer?: string;
  /** Practice language the review was made for. */
  target_language?: string;
  turn_id?: string;
  created_at?: string;
};

export type LearningItemKind = "phrase" | "sentence";

export type LearningItem = {
  id: number;
  language: string;
  kind: LearningItemKind;
  text: string;
  meaning: string;
  context: string;
  source_feedback_id: number | null;
  review_step: number;
  review_count: number;
  lapse_count: number;
  due_at: string;
  last_reviewed_at: string;
  created_at: string;
};

export type LearningStats = {
  total_items: number;
  due_now: number;
  learned_items: number;
  reviewed_today: number;
  recalled_today: number;
};

export type CoachSummary = {
  reviewed_turns: number;
  good_turns: number;
  improve_turns: number;
  good_ratio: number | null;
  issue_counts: Record<string, number>;
};

export type ChatRequest = {
  provider: string;
  model?: string;
  messages: ChatMessage[];
  temperature?: number;
  max_tokens?: number;
  use_memory?: boolean;
  deep_thinking?: boolean;
};

export type ChatResponse = {
  provider: string;
  model: string;
  reply: string;
  raw: Record<string, unknown>;
};

export type EverMemConversationMetaResponse = {
  group_id: string;
  user_id?: string;
};

export type StreamEventHandlers = {
  onDelta: (chunk: string) => void;
  onReasoning?: (chunk: string) => void;
  onDone?: (meta?: { memoriesRetrieved: number; memorySaved: boolean }) => void;
};

export type TranslateRequest = {
  text: string;
  target_language: string;
  source_language?: string;
  provider?: string;
  model?: string;
};

export type TranslateResponse = {
  provider: string;
  model: string;
  translated_text: string;
};

export type VoiceType = "voice_design" | "voice_clone";

export type CustomVoice = {
  voice: string;
  type: VoiceType;
  target_model: string;
  provider?: string;
  language?: string;
  name?: string;
  gender?: string;
};

export type CustomVoiceListResponse = {
  voice_type: VoiceType;
  count: number;
  voices: CustomVoice[];
};

export type VoiceDesignRequest = {
  voice_prompt: string;
  preview_text: string;
  preferred_name: string;
  language?: string;
  provider?: string;
};

export type VoiceCreateResponse = {
  voice?: string;
  type: VoiceType;
  target_model?: string;
  preferred_name?: string;
  language?: string;
  preview_audio_data?: string;
  provider?: string;
};

export type SettingsModelValue =
  | string
  | {
    default?: string;
    available?: string[];
    enabled?: string[];
  };

export type AppSettings = {
  api_keys: Record<string, string>;
  api_urls: Record<string, string>;
  realtime_api_urls?: Record<string, string>;
  default_models: Record<string, SettingsModelValue>;
  general_settings: Record<string, unknown>;
  memory_settings: Record<string, unknown>;
  output_directory: string;
  tts_settings: Record<string, unknown>;
  qwen_tts_settings: Record<string, unknown>;
  transcription_settings: Record<string, unknown>;
  minimax: Record<string, unknown>;
  xiaomi: Record<string, unknown>;
  tavus_settings?: Record<string, unknown>;
  ui_settings: Record<string, unknown>;
  shortcuts: Record<string, unknown>;
  custom_providers?: any[];
};

export type SettingsResponse = {
  config_path: string;
  providers: string[];
  settings: AppSettings;
};

// ── Subtitle translation engine picker (live backend catalog) ───────────────

export type TranslationProviderOption = {
  id: string;
  label: string;
  note: string;
  model: string;
  models?: string[];
  has_api_key: boolean;
  custom: boolean;
};

export type TranslationProvidersResponse = {
  providers: TranslationProviderOption[];
  recommended: string;
};

export type DesktopStatusResponse = {
  runtime_dir: string;
  diagnostics_dir: string;
  preflight: {
    available: boolean;
    ok: boolean | null;
    timestamp: string;
    failed_checks: Array<{ name: string; detail: string }>;
    failed_count: number;
  };
  latest_error: {
    available: boolean;
    timestamp: string;
    error_type: string;
    message: string;
    recovery_hints: string[];
  };
};

// ── Local realtime voice runtimes (GLM-4-Voice / PersonaPlex) ───────────────

export type LocalVoiceProviderStatus = {
  provider: string;
  server_running: boolean;
  installed: boolean;
  models_downloaded: boolean;
  requirements: {
    min_vram_gb: number;
    approx_download_gb: number;
  };
  gpu: {
    available: boolean;
    name?: string;
    vram_gb?: number;
  };
  disk_free_gb: number;
};

export type LocalVoiceStatusResponse = {
  providers: LocalVoiceProviderStatus[];
};

export type LocalVoiceSetupJob = {
  job_id: string;
  provider?: string;
  status: "running" | "done" | "error" | "cancelled";
  percent?: number;
  step?: string;
  message?: string;
  error?: string | null;
};

export type AudioOverviewScriptLine = {
  role: string;
  text: string;
};

export type AudioOverviewPodcast = {
  id: number;
  topic: string;
  language: string;
  audio_path: string | null;
  created_at: string;
  updated_at: string;
  script_lines: AudioOverviewScriptLine[];
};

export type AudioOverviewPodcastListResponse = {
  count: number;
  podcasts: AudioOverviewPodcast[];
};

export type AudioOverviewScriptGenerateRequest = {
  topic: string;
  language?: string;
  turn_count?: number;
  provider?: string;
  model?: string;
};

export type AudioOverviewScriptGenerateResponse = {
  topic: string;
  language: string;
  turn_count: number;
  provider: string;
  model: string;
  script_lines: AudioOverviewScriptLine[];
  memories_retrieved?: number;
  memory_saved?: boolean;
};

export type AudioOverviewSynthesizeRequest = {
  voice_a?: string;
  voice_b?: string;
  rate?: string;
  language?: string;
  gap_ms?: number;
  merge_strategy?: "auto" | "pydub" | "ffmpeg" | "concat";
  intro_music?: boolean;
  intro_music_style?: "warm" | "bright" | "calm";
  intro_music_duration_ms?: number;
};

export type AudioOverviewSynthesizeResponse = {
  podcast_id: number;
  audio_path: string;
  audio_download_url: string;
  line_count: number;
  voice_a: string;
  voice_b: string;
  rate: string;
  cache_hits: number;
  gap_ms: number;
  gap_ms_applied: number;
  merge_strategy: string;
  intro_music: boolean;
  intro_music_style: string;
  intro_music_duration_ms: number;
};

export type AudioAgentStep = {
  id: number;
  run_id: number;
  step_name: string;
  status: string;
  attempt_index: number;
  started_at: string;
  finished_at: string;
  meta: Record<string, unknown>;
  error_code: string;
  error_message: string;
};

export type AudioAgentSource = {
  id: number;
  run_id: number;
  source_type: string;
  title: string;
  uri: string;
  snippet: string;
  content: string;
  score: number;
  meta: Record<string, unknown>;
  created_at: string;
};

export type AudioAgentEvent = {
  id: number;
  run_id: number;
  event_type: string;
  payload: Record<string, unknown>;
  created_at: string;
};

export type AudioAgentRun = {
  id: number;
  podcast_id: number | null;
  topic: string;
  language: string;
  status: string;
  current_step: string;
  provider: string;
  model: string;
  use_memory: boolean;
  input_payload: Record<string, unknown>;
  result_payload: Record<string, unknown>;
  error_code: string;
  error_message: string;
  created_at: string;
  updated_at: string;
  completed_at: string;
};

export type AudioAgentRunDetail = AudioAgentRun & {
  steps: AudioAgentStep[];
  sources: AudioAgentSource[];
};

export type AudioAgentRunListResponse = {
  count: number;
  runs: AudioAgentRun[];
};

export type AudioAgentEventListResponse = {
  count: number;
  events: AudioAgentEvent[];
};

export type AudioAgentCreateRunRequest = {
  topic: string;
  language?: string;
  provider?: string;
  model?: string;
  use_memory?: boolean;
  source_urls?: string[];
  source_text?: string;
  generation_constraints?: string;
  turn_count?: number;
  auto_execute?: boolean;
};

export type AudioAgentSynthesizeRequest = {
  voice_a?: string;
  voice_b?: string;
  rate?: string;
  language?: string;
  gap_ms?: number;
  merge_strategy?: "auto" | "pydub" | "ffmpeg" | "concat";
  intro_music?: boolean;
  intro_music_style?: "warm" | "bright" | "calm";
  intro_music_duration_ms?: number;
};

export type ApiRuntimeInfo = {
  name?: string;
  version?: string;
  status?: string;
  phase?: string;
  auth_enabled?: boolean;
  auth_mode?: string;
  raw?: Record<string, unknown>;
};

export type AuthUser = {
  id: string;
  email: string;
  is_admin: boolean;
  is_active: boolean;
  created_at: string;
};

export type AuthSessionResponse = {
  access_token: string;
  token_type: string;
  user: AuthUser;
};

export type AuthSessionInfo = {
  client_id: string;
  created_at: string;
  expires_at: string;
  is_current: boolean;
};

export type ApiErrorDetail = {
  code?: string;
  message?: string;
  meta?: Record<string, unknown>;
};

export type WordTimestamp = {
  text: string;
  start: number;
  end: number;
};

export type SubtitleCueItem = {
  start: number;
  end: number;
  text: string;
  translation?: string;
  speaker?: string;
};

export type TranslateJobResponse = {
  job_id: string;
  target_language: string;
  cues: SubtitleCueItem[];
};

export type BurnVideoResponse = {
  job_id: string;
  download_url: string;
  message: string;
};

export type TranscriptionResponse = {
  transcript: string;
  job_id?: string;
  source_url?: string | null;
  memory_saved?: boolean;
  duration_seconds?: number | null;
  words?: WordTimestamp[] | null;
  provider?: string | null;
};

export type TranscriptionJobResponse = {
  job_id: string;
  remote_job_id?: string | null;
  mode: string;
  status: string;
  file_name: string;
  created_at?: string | null;
  updated_at?: string | null;
  transcript?: string | null;
  has_transcript?: boolean;
  transcript_download_url?: string | null;
  source_url?: string | null;
  error?: string | null;
  memory_saved?: boolean;
  provider?: string | null;
  /** Progress line for local chunked jobs, e.g. "正在转写第 3/12 段…". */
  progress?: string | null;
  /** Audio duration in seconds, persisted when the job completes. */
  duration_seconds?: number | null;
  /** Where the recording came from: "upload" | "url" | "realtime". */
  origin?: string | null;
  /** Short head of the transcript for library previews. */
  transcript_preview?: string | null;
};

export type TranscriptionJobListResponse = {
  count: number;
  jobs: TranscriptionJobResponse[];
};

export type TranscriptionBatchDeleteResponse = {
  deleted: string[];
  failed: string[];
  deleted_count: number;
  failed_count: number;
};

export type VoiceChatServerEvent =
  | {
      type: "session_open";
      provider: string;
      model: string;
      voice: string;
      session_id?: string;
      mode?: "realtime_chat" | "live_translate" | "live_avatar";
      avatar_name?: string;
      target_language_code?: string;
      echo_target_language?: boolean;
    }
  | { type: "memory_config"; enabled: boolean; scope: string; group_id?: string }
  | { type: "coach_config"; enabled: boolean; coach: CoachConfig | null }
  | ({ type: "coach_feedback" } & CoachFeedback)
  | {
      type: "memory_context";
      memories_retrieved: number;
      local_pending_count?: number;
      cloud_count?: number;
      attempted?: boolean;
      explicit?: boolean;
      query?: string;
    }
  | {
      type: "memory_write";
      attempted_count: number;
      saved_count: number;
      failed_count: number;
      local_pending_count?: number;
      reason?: string;
      /** Cloud outcome of a write first reported with reason "saving". */
      followup?: boolean;
    }
  | { type: "user_transcript"; text: string; turn_id?: string; tentative?: string; final?: boolean; interim?: boolean; cumulative?: boolean; item_id?: string }
  | { type: "translation_preview"; text?: string; tentative?: string; turn_id?: string }
  // `cumulative` marks a whole-transcript snapshot (or a final canonical
  // correction) that replaces what was streamed so far. Without it, `text` is a
  // verbatim delta and must be appended exactly as received — see
  // appendAssistantDelta in hooks/useVoiceChatHelpers.ts.
  | { type: "assistant_text"; text: string; turn_id?: string; cumulative?: boolean; replace?: boolean }
  | {
      type: "assistant_audio";
      audio: string;
      encoding: string;
      sample_rate: number;
      turn_id?: string;
      first_audio_ms?: number;
    }
  | { type: "assistant_playback_stop" }
  | { type: "assistant_video_frame"; mime_type: string; data: string }
  | { type: "input_rejected"; input_type: "screen" | "image" | "text"; message: string }
  | {
      type: "interruption_pending";
      candidate_id: string;
      provider: string;
      interrupted_turn_id?: string;
      provider_event_type?: string;
    }
  | {
      type: "interruption_decision";
      candidate_id: string;
      classification: "TRUE_BARGE_IN" | "BACKCHANNEL" | "NOISE_OR_SILENCE";
      rule: string;
      decision: "cancel" | "resume" | "ignore";
      transcript: string;
      provider: string;
      interrupted_turn_id?: string;
      provider_event_type?: string;
      elapsed_ms: number;
      decision_latency_ms?: number;
      stop_latency_ms?: number;
      assistant_interrupted?: boolean;
      provider_cancel_requested?: boolean;
      tool_cancelled?: boolean;
    }
  | {
      type: "interrupted";
      candidate_id?: string;
      turn_id?: string;
      interrupted?: boolean;
      stop_latency_ms?: number;
    }
  | {
      type: "tool_call_started";
      tool_name: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
      query?: string;
      message?: string;
    }
  | {
      type: "agent_progress";
      stage: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
      message: string;
      elapsed_ms?: number;
    }
  | {
      type: "tool_call_completed";
      tool_name: string;
      turn_id?: string;
      query?: string;
      source_count?: number;
      sources?: VoiceAgentSource[];
      elapsed_ms?: number;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
    }
  | {
      type: "tool_call_failed";
      tool_name: string;
      turn_id?: string;
      query?: string;
      message: string;
      elapsed_ms?: number;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
    }
  | {
      type: "tool_call_cancelled";
      tool_name: string;
      turn_id?: string;
      query?: string;
      reason?: string;
      elapsed_ms?: number;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
    }
  | {
      type: "tool_context_injected";
      provider: string;
      tool_name: string;
      turn_id?: string;
      query?: string;
      source_count?: number;
      sources?: VoiceAgentSource[];
      elapsed_ms?: number;
    }
  | {
      type: "tool_result_delivered";
      provider: string;
      tool_name: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id: string;
      route: "native";
      query?: string;
      source_count?: number;
      sources?: VoiceAgentSource[];
      elapsed_ms?: number;
      status: "completed" | "failed";
    }
  | {
      type: "tool_result_delivery_failed";
      tool_name: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id?: string;
      query?: string;
      message: string;
      route?: "native" | "compatibility";
    }
  | {
      type: "response_gated";
      provider: string;
      tool_name: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id?: string;
      query?: string;
      message?: string;
    }
  | {
      type: "agent_result";
      tool_name?: string;
      query: string;
      turn_id?: string;
      tool_call_id?: string;
      provider_call_id?: string;
      route?: "native" | "compatibility";
      answer: string;
      source_count?: number;
      elapsed_ms?: number;
      artifact?: VoiceAgentArtifact;
      sources: VoiceAgentSource[];
    }
  | { type: "turn_complete"; turn_id?: string; interrupted?: boolean }
  | { type: "pong" }
  | { type: "session_finished" }
  | { type: "error"; message: string; provider?: string; code?: string }
  // Hosted (paid) server only: minutes balance during a call.
  | { type: "billing"; remaining_seconds: number }
  | { type: "billing_warning"; remaining_seconds: number; message: string }
  | { type: "billing_end"; reason: "balance_exhausted" | "idle" | "max_session"; message: string };


export type TavusPalSummary = {
  pal_id: string;
  pal_name: string;
  default_face_id?: string | null;
};

export type TavusPalListResponse = {
  pals: TavusPalSummary[];
};

export type TavusFaceSummary = {
  face_id: string;
  face_name: string;
  // Phoenix model the face was trained on, e.g. "phoenix-4.5".
  model_name?: string | null;
  status?: string | null;
  // Still portrait supplied by Tavus for the face picker.
  thumbnail_image_url?: string | null;
  // Short looping preview clip hosted by Tavus, shown in the face picker.
  thumbnail_video_url?: string | null;
};

export type TavusFaceListResponse = {
  faces: TavusFaceSummary[];
};

export type TavusConversationResponse = {
  conversation_id: string;
  conversation_url: string;
  status?: string | null;
  // Only present when the conversation was created with require_auth.
  meeting_token?: string | null;
};
