import type { UiLanguage } from "../i18n";
import { IS_HOSTED_BUILD } from "../hosted";
import type { FormatErrorMessage } from "../utils/errorFormatting";

export type ProviderModelCatalog = Record<
  string,
  {
    defaultModel: string;
    availableModels: string[];
    enabledModels?: string[];
    ttsDefaultModel?: string;
    ttsAvailableModels?: string[];
    ttsEnabledModels?: string[];
  }
>;

export type Options = {
  formatErrorMessage: FormatErrorMessage;
  providerOptions?: string[];
  providerModelCatalog?: ProviderModelCatalog;
  preferredProvider?: string;
  preferredModel?: string;
  language?: UiLanguage;
};

export type VoiceChatInterruptionState = {
  phase: "idle" | "evaluating" | "interrupted";
  classification?: "TRUE_BARGE_IN" | "BACKCHANNEL" | "NOISE_OR_SILENCE";
  rule?: string;
};

export type VoiceChatMetrics = {
  firstAudioMs: number | null;
  interruptionStopMs: number | null;
  decisionCount: number;
  trueBargeInCount: number;
  backchannelCount: number;
  noiseCount: number;
  falseInterruptionRate: number | null;
};

export const EMPTY_VOICE_CHAT_METRICS: VoiceChatMetrics = {
  firstAudioMs: null,
  interruptionStopMs: null,
  decisionCount: 0,
  trueBargeInCount: 0,
  backchannelCount: 0,
  noiseCount: 0,
  falseInterruptionRate: null,
};

type AudioContextWindow = Window & {
  webkitAudioContext?: typeof AudioContext;
};

export const GOOGLE_PROVIDER = "Google";
// Google 已将 Vertex AI 更名为 Google Agent Platform；canonical provider key
// 为 "AgentPlatform"（后端仍兼容旧 key "VertexAI"）。
export const AGENT_PLATFORM_PROVIDER = "AgentPlatform";
export const DASHSCOPE_PROVIDER = "DashScope";
export const OPENAI_PROVIDER = "OpenAI";
export const DOUBAO_PROVIDER = "Doubao";
export const PERSONAPLEX_PROVIDER = "PersonaPlex";
export const GLM4VOICE_PROVIDER = "GLM4Voice";
export const CARTESIA_PROVIDER = "Cartesia";
export const GRADIUM_PROVIDER = "Gradium";
export const MOSS_PROVIDER = "MOSS";
export const STEPFUN_PROVIDER = "StepFun";
export const VERCEL_PROVIDER = "Vercel";
export const TAVUS_PROVIDER = "Tavus";
export const GOOGLE_LIVE_1_MODEL = "gemini-live-1";
export const GOOGLE_LIVE_DUPLEX_1_MODEL = "gemini-live-duplex-1";
export const GOOGLE_4_LIVE_MODEL = "gemini-4-live";
export const GOOGLE_3_8_LIVE_MODEL = "gemini-3.8-live";
export const GOOGLE_3_8_LIVE_THINKING_MODEL = "gemini-3.8-live-extended-thinking";
// Legacy UI alias; never send this as a Google model ID.
export const GOOGLE_3_8_LIVE_AVATAR_MODEL = "gemini-3.8-live-avatar";
export function isGoogleDuplexModel(model?: string): boolean {
  const leaf = (model || "").trim().toLowerCase().split("/").pop() ?? "";
  return leaf === GOOGLE_LIVE_DUPLEX_1_MODEL || leaf.includes("live-duplex");
}
export function supportsLiveAvatar(provider: string, model: string): boolean {
  const leaf = model.split("/").pop();
  return ["agentplatform", "vertexai"].includes(provider.toLowerCase()) &&
    !isGoogleDuplexModel(model) &&
    (leaf === GOOGLE_LIVE_1_MODEL || leaf === GOOGLE_4_LIVE_MODEL || leaf === GOOGLE_3_8_LIVE_MODEL);
}
export const VERCEL_GEMINI_LIVE_1 = "google/gemini-live-1";
export const VERCEL_GEMINI_LIVE_DUPLEX_1 = "google/gemini-live-duplex-1";
export const VERCEL_GEMINI_3_8_LIVE = "google/gemini-3.8-live";
export const VERCEL_GEMINI_3_8_LIVE_THINKING = "google/gemini-3.8-live-extended-thinking";
export const GOOGLE_FLASH_LIVE_MODEL = "gemini-2.5-flash-native-audio-preview-12-2025";
export const GOOGLE_LIVE_TRANSLATE_MODEL = "gemini-4-live-translate";
export const GOOGLE_TRANSCRIBE_LIVE_1_MODEL = "gemini-transcribe-live-1";
export const AGENT_PLATFORM_FLASH_LIVE_MODEL = "gemini-live-2.5-flash-native-audio";
export const DEFAULT_GOOGLE_MODEL = GOOGLE_LIVE_1_MODEL;
export const DEFAULT_AGENT_PLATFORM_MODEL = GOOGLE_LIVE_1_MODEL;

// 旧 provider key → canonical key（后端同样接受旧 key，前端边界处归一化）。
const LEGACY_PROVIDER_ALIASES: Record<string, string> = {
  VertexAI: AGENT_PLATFORM_PROVIDER,
};

export function normalizeProviderKey(provider: string): string {
  const trimmed = (provider || "").trim();
  return LEGACY_PROVIDER_ALIASES[trimmed] ?? trimmed;
}
// Shipped DashScope realtime default. Mirrors DEFAULT_DASHSCOPE_REALTIME_MODEL
// in backend/services/realtime_constants.py: 3.8 omni was verified live on
// 2026-09-26 (docs/Qwen_3_8_Omni_Realtime.md); 3.5 stays in the picker as a
// fallback for workspaces without 3.8 access.
export const DEFAULT_DASHSCOPE_MODEL = "qwen3.8-omni-flash-realtime";
export const DEFAULT_OPENAI_MODEL = "gpt-realtime-2";
export const DEFAULT_STEPFUN_MODEL = "stepaudio-3-realtime-preview";
export const DEFAULT_DOUBAO_MODEL = "doubao-realtime";
export const DEFAULT_PERSONAPLEX_MODEL = "personaplex-7b-v1-bnb-4bit";
export const DEFAULT_GLM4VOICE_MODEL = "glm-4-voice-9b";
export const DEFAULT_CARTESIA_MODEL = "cartesia-realtime";
export const DEFAULT_GRADIUM_MODEL = "gradium-realtime";
export const DEFAULT_MOSS_MODEL = "moss-live-1.0";
// Mirrors DEFAULT_MOSS_REALTIME_VOICE in the backend.
export const DEFAULT_MOSS_VOICE = "5e36ed14-b48a-5cb9-8c81-f61b00bab50e";
export const MOSS_REALTIME_VOICES = [
  { value: DEFAULT_MOSS_VOICE, label: "Donald Trump", description: "推荐 · Recommended" },
  { value: "default", label: "Default · 默认音色", description: "MOSS-Live 原生默认音色" },
  { value: "6c3152b1-1d4f-4e49-ade3-09f447712fec", label: "Nuannuan (Female)", description: "暖暖 · 温柔女声" },
  { value: "6cc93520-3207-4f7a-bca9-2d560b9c306b", label: "Mumu (Male)", description: "沐沐 · 自然男声" },
];
export const DEFAULT_VERCEL_MODEL = "openai/gpt-realtime-2";
export const DEFAULT_TAVUS_MODEL = "tavus-video-pal";
export const SUPPORTED_GOOGLE_REALTIME_MODEL_PATTERNS = [
  "native-audio",
  "live",
  "realtime",
  "flash-exp",
  "avatar",
];

export function isAvatarModel(provider?: string, model?: string): boolean {
  const normProv = (provider || "").trim().toLowerCase();
  const normModel = (model || "").trim().toLowerCase();
  if (normProv === "tavus" || normModel.includes("tavus")) {
    return true;
  }
  return (
    (normProv === "agentplatform" || normProv === "vertexai") &&
    (normModel.includes("avatar") || normModel === GOOGLE_3_8_LIVE_AVATAR_MODEL)
  );
}




// Prebuilt voices supported by Google Gemini Multimodal Live API (30 prebuilt voices).
export const GOOGLE_REALTIME_VOICES = [
  { value: "Puck", label: "Puck · 活泼灵动 (Male)", description: "活泼热烈的男声 (Upbeat)" },
  { value: "Aoede", label: "Aoede · 轻松明快 (Female)", description: "轻松自然的女声 (Breezy)" },
  { value: "Charon", label: "Charon · 知性沉稳 (Male)", description: "沉稳知性的男声 (Informative)" },
  { value: "Kore", label: "Kore · 亲切坚定 (Female)", description: "亲切坚定的女声 (Firm)" },
  { value: "Fenrir", label: "Fenrir · 热情洋溢 (Male)", description: "热情激昂的男声 (Excitable)" },
  { value: "Zephyr", label: "Zephyr · 明亮清晰 (Female)", description: "明朗清晰的女声 (Bright)" },
  { value: "Leda", label: "Leda · 青春灵动 (Female)", description: "青春活力的女声 (Youthful)" },
  { value: "Orus", label: "Orus · 沉稳厚重 (Male)", description: "坚定厚重的男声 (Firm)" },
  { value: "Autonoe", label: "Autonoe · 温和亲切 (Female)", description: "温和亲切的女声 (Warm)" },
  { value: "Despina", label: "Despina · 柔和自然 (Female)", description: "柔和自然的女声 (Smooth)" },
  { value: "Achernar", label: "Achernar · 清澈自然 (Female)", description: "清澈自然的女声 (Clear)" },
  { value: "Achird", label: "Achird · 温暖从容 (Male)", description: "温暖亲切的男声 (Warm)" },
  { value: "Algenib", label: "Algenib · 沉着权威 (Male)", description: "沉着权威的男声 (Authoritative)" },
  { value: "Algieba", label: "Algieba · 动感活力 (Male)", description: "动感活力的男声 (Dynamic)" },
  { value: "Alnilam", label: "Alnilam · 低沉磁性 (Male)", description: "低沉磁性的男声 (Deep)" },
  { value: "Callirrhoe", label: "Callirrhoe · 活泼生动 (Female)", description: "活泼生动的女声 (Vibrant)" },
  { value: "Enceladus", label: "Enceladus · 浑厚共鸣 (Male)", description: "浑厚共鸣的男声 (Resonant)" },
  { value: "Erinome", label: "Erinome · 温柔甜美 (Female)", description: "温柔甜美的女声 (Gentle)" },
  { value: "Gacrux", label: "Gacrux · 清爽利落 (Female)", description: "清爽利落的女声 (Crisp)" },
  { value: "Iapetus", label: "Iapetus · 稳重大气 (Male)", description: "稳重大气的男声 (Steady)" },
  { value: "Laomedeia", label: "Laomedeia · 生动表现 (Female)", description: "富有表现力的女声 (Expressive)" },
  { value: "Pulcherrima", label: "Pulcherrima · 优雅知性 (Female)", description: "优雅知性的女声 (Elegant)" },
  { value: "Rasalgethi", label: "Rasalgethi · 清朗阳光 (Male)", description: "清朗阳光的男声 (Clear)" },
  { value: "Sadachbia", label: "Sadachbia · 随和舒适 (Male)", description: "随和舒适的男声 (Relaxed)" },
  { value: "Sadaltager", label: "Sadaltager · 自信从容 (Male)", description: "自信从容的男声 (Confident)" },
  { value: "Schedar", label: "Schedar · 细腻醇厚 (Male)", description: "丰富细腻的男声 (Rich)" },
  { value: "Sulafat", label: "Sulafat · 平和宁静 (Female)", description: "平和宁静的女声 (Calm)" },
  { value: "Umbriel", label: "Umbriel · 温文尔雅 (Male)", description: "温文尔雅的男声 (Gentle)" },
  { value: "Vindemiatrix", label: "Vindemiatrix · 醇和温柔 (Female)", description: "醇和温柔的女声 (Mellow)" },
  { value: "Zubenelgenubi", label: "Zubenelgenubi · 沉稳有力 (Male)", description: "沉稳有力的男声 (Vigorous)" },
];

export type TranslationMode = "bidirectional" | "unidirectional";

export const LIVE_TRANSLATE_LANGUAGE_PRIORITY = [
  "zh-Hans",
  "zh-Hant",
  "en",
  "ja",
  "ko",
  "fr",
  "de",
  "es",
  "pt-BR",
  "ru",
  "it",
  "ar",
  "th",
  "vi",
  "id",
];

export const LIVE_TRANSLATE_TARGET_LANGUAGES = [
  { value: "af", label: "Afrikaans" },
  { value: "ak", label: "Akan" },
  { value: "sq", label: "Albanian" },
  { value: "am", label: "Amharic" },
  { value: "ar", label: "Arabic" },
  { value: "hy", label: "Armenian" },
  { value: "az", label: "Azerbaijani" },
  { value: "eu", label: "Basque" },
  { value: "be", label: "Belarusian" },
  { value: "bn", label: "Bengali" },
  { value: "bg", label: "Bulgarian" },
  { value: "my", label: "Burmese (Myanmar)" },
  { value: "ca", label: "Catalan" },
  { value: "zh-Hans", label: "Chinese (Simplified)" },
  { value: "zh-Hant", label: "Chinese (Traditional)" },
  { value: "hr", label: "Croatian" },
  { value: "cs", label: "Czech" },
  { value: "da", label: "Danish" },
  { value: "nl", label: "Dutch" },
  { value: "en", label: "English" },
  { value: "et", label: "Estonian" },
  { value: "fil", label: "Filipino" },
  { value: "fi", label: "Finnish" },
  { value: "fr", label: "French" },
  { value: "gl", label: "Galician" },
  { value: "ka", label: "Georgian" },
  { value: "de", label: "German" },
  { value: "el", label: "Greek" },
  { value: "gu", label: "Gujarati" },
  { value: "ha", label: "Hausa" },
  { value: "he", label: "Hebrew" },
  { value: "hi", label: "Hindi" },
  { value: "hu", label: "Hungarian" },
  { value: "is", label: "Icelandic" },
  { value: "id", label: "Indonesian" },
  { value: "it", label: "Italian" },
  { value: "ja", label: "Japanese" },
  { value: "jv", label: "Javanese" },
  { value: "kn", label: "Kannada" },
  { value: "kk", label: "Kazakh" },
  { value: "km", label: "Khmer" },
  { value: "rw", label: "Kinyarwanda" },
  { value: "ko", label: "Korean" },
  { value: "lo", label: "Lao" },
  { value: "lv", label: "Latvian" },
  { value: "lt", label: "Lithuanian" },
  { value: "mk", label: "Macedonian" },
  { value: "ms", label: "Malay" },
  { value: "ml", label: "Malayalam" },
  { value: "mr", label: "Marathi" },
  { value: "mn", label: "Mongolian" },
  { value: "ne", label: "Nepali" },
  { value: "no", label: "Norwegian" },
  { value: "nb", label: "Norwegian Bokmal" },
  { value: "fa", label: "Persian" },
  { value: "pl", label: "Polish" },
  { value: "pt-BR", label: "Portuguese (Brazil)" },
  { value: "pt-PT", label: "Portuguese (Portugal)" },
  { value: "pa", label: "Punjabi" },
  { value: "ro", label: "Romanian" },
  { value: "ru", label: "Russian" },
  { value: "sr", label: "Serbian" },
  { value: "sd", label: "Sindhi" },
  { value: "si", label: "Sinhala" },
  { value: "sk", label: "Slovak" },
  { value: "sl", label: "Slovenian" },
  { value: "es", label: "Spanish" },
  { value: "su", label: "Sundanese" },
  { value: "sw", label: "Swahili" },
  { value: "sv", label: "Swedish" },
  { value: "ta", label: "Tamil" },
  { value: "te", label: "Telugu" },
  { value: "th", label: "Thai" },
  { value: "tr", label: "Turkish" },
  { value: "uk", label: "Ukrainian" },
  { value: "ur", label: "Urdu" },
  { value: "uz", label: "Uzbek" },
  { value: "vi", label: "Vietnamese" },
  { value: "zu", label: "Zulu" },
];

export function getLanguageShortLabel(code: string, fallback: string = ""): string {
  const item = LIVE_TRANSLATE_TARGET_LANGUAGES.find((lang) => lang.value === code);
  if (item) {
    if (code === "zh-Hans") return "中文";
    if (code === "zh-Hant") return "繁体";
    if (code === "en") return "English";
    if (code === "ja") return "日本語";
    if (code === "ko") return "한국어";
    if (code === "fr") return "Français";
    if (code === "de") return "Deutsch";
    if (code === "es") return "Español";
    return item.label;
  }
  return fallback || code;
}

export function formatTranslationSummary(
  mode: TranslationMode,
  sourceCode: string,
  targetCode: string
): string {
  const tgt = getLanguageShortLabel(targetCode);
  if (mode === "bidirectional") {
    const src = getLanguageShortLabel(sourceCode);
    return `双向互翻 (${src} ⇄ ${tgt})`;
  }
  // Unidirectional live-translate auto-detects the source language, so the
  // summary shows only the target (e.g. "单向翻译 (→ English)"). Rendering a
  // source→target pair would imply a fixed direction the user never chose.
  return `单向翻译 (→ ${tgt})`;
}

/**
 * The secondary label shown next to the model name (settings pill + live-call badge).
 * Voice Clone takes precedence; live-translate models show the target language
 * instead of a (meaningless) TTS voice label.
 * Both DashScope and Google live-translate are unidirectional (single
 * target_language, source auto-detected), so the label is always rendered as
 * 单向翻译 (→ target) and never a source→target pair.
 */
export function formatVoiceChatSecondaryLabel(params: {
  liveTranslate: boolean;
  voiceCloneEnabled: boolean;
  translationMode: TranslationMode;
  sourceLanguageCode: string;
  targetLanguageCode: string;
  voiceLabel: string;
  provider?: string;
  model?: string;
  t: (zh: string, en: string) => string;
}): string {
  const {
    liveTranslate,
    voiceCloneEnabled,
    translationMode,
    sourceLanguageCode,
    targetLanguageCode,
    voiceLabel,
    provider = "",
    model = "",
    t,
  } = params;
  if (liveTranslate) {
    if (voiceCloneEnabled) {
      return t("声音复刻 (本人)", "Voice Clone");
    }
    const effectiveMode: TranslationMode = isLiveTranslateModel(provider, model)
      ? "unidirectional"
      : translationMode;
    return formatTranslationSummary(effectiveMode, sourceLanguageCode, targetLanguageCode);
  }
  return voiceCloneEnabled
    ? t("声音复刻 (本人音色)", "Voice Clone (Your Voice)")
    : voiceLabel;
}

export const OPENAI_REALTIME_VOICES = [
  { value: "alloy", label: "Alloy (Neutral)" },
  { value: "ash", label: "Ash (Male)" },
  { value: "ballad", label: "Ballad (Male)" },
  { value: "coral", label: "Coral (Female)" },
  { value: "echo", label: "Echo (Male)" },
  { value: "sage", label: "Sage (Male)" },
  { value: "shimmer", label: "Shimmer (Female)" },
  { value: "verse", label: "Verse (Male)" },
];

// Vercel AI Gateway realtime proxies OpenAI-style realtime models, so the
// voice set matches OPENAI_REALTIME_VOICES (kept in sync with the backend's
// VERCEL_REALTIME_VOICES in realtime_constants.py).
export const VERCEL_REALTIME_VOICES = OPENAI_REALTIME_VOICES;

// Voices for the Doubao OpenSpeech end-to-end realtime dialogue API
// (volc.speech.dialog, O2.0 model 1.2.1.1), per the official RealtimeAPI docs
// (docs/豆包时时语音.txt).
export const DOUBAO_REALTIME_VOICES = [
  { value: "zh_female_vv_jupiter_bigtts", label: "vv · 活泼灵动 (Female)", description: "活泼灵动的女声，有很强的分享欲" },
  { value: "zh_female_xiaohe_jupiter_bigtts", label: "xiaohe · 甜美台腔 (Female)", description: "甜美活泼的女声，有明显的台湾口音" },
  { value: "zh_male_yunzhou_jupiter_bigtts", label: "yunzhou · 清爽沉稳 (Male)", description: "清爽沉稳的男声" },
  { value: "zh_male_xiaotian_jupiter_bigtts", label: "xiaotian · 清爽磁性 (Male)", description: "清爽磁性的男声" },
  { value: "en_male_tim_uranus_bigtts", label: "Tim · American English (Male)", description: "美式英语男声（仅 O2.0）" },
  { value: "en_female_dacey_uranus_bigtts", label: "Dacey · American English (Female)", description: "美式英语女声（仅 O2.0）" },
  { value: "en_female_stokie_uranus_bigtts", label: "Stokie · American English (Female)", description: "美式英语女声（仅 O2.0）" },
];

// Convenient Qwen3.5 Omni Realtime voices (default: Tina).
export const QWEN_OMNI_REALTIME_VOICES = [
  { value: "Tina", label: "Tina · 甜甜 (Female)", description: "像温热的奶茶，甜甜的暖暖的" },
  { value: "Ethan", label: "Ethan · 晨煦 (Male)", description: "标准普通话，阳光温暖有活力" },
  { value: "Serena", label: "Serena · 苏瑶 (Female)", description: "温柔小姐姐" },
  { value: "Maia", label: "Maia · 四月 (Female)", description: "知性与温柔的碰撞" },
  { value: "Momo", label: "Momo · 茉兔 (Female)", description: "撒娇搞怪，逗你开心" },
  { value: "Ryan", label: "Ryan · 甜茶 (Male)", description: "节奏拉满，戏感炸裂" },
  { value: "Jennifer", label: "Jennifer · 詹妮弗 (Female)", description: "品牌级电影质感美语女声" },
  { value: "Katerina", label: "Katerina · 卡捷琳娜 (Female)", description: "御姐音色，韵律回味十足" },
  { value: "Aiden", label: "Aiden · 艾登 (Male)", description: "精通厨艺的美语大男孩" },
  { value: "Dylan", label: "Dylan · 北京-晓东 (Male)", description: "北京胡同里长大的少年" },
  { value: "Sunny", label: "Sunny · 四川-晴儿 (Female)", description: "甜到你心里的川妹子" },
  { value: "Peter", label: "Peter · 天津-李彼得 (Male)", description: "天津相声，专业捧哏" },
];

// Qwen3.8 has a different official voice set: Ethan is 3.5-only, while
// Zane, Cici, and longanlingxin are new choices for the shipped default.
export const QWEN_OMNI_38_REALTIME_VOICES = [
  ...QWEN_OMNI_REALTIME_VOICES.filter((voice) => voice.value !== "Ethan"),
  { value: "Zane", label: "Zane (Male)", description: "磁性温暖的男声" },
  { value: "Cici", label: "Cici (Female)", description: "活泼甜美的女声" },
  { value: "longanlingxin", label: "longanlingxin · 龙安灵心 (Female)", description: "温暖共情的女声" },
];

export const QWEN_AUDIO_VOICES = [
  { value: "longanqian", label: "longanqian · 龙千倩 (Female)", description: "qwen-audio 女声" },
  { value: "longanlingxin", label: "longanlingxin · 龙灵馨 (Female)", description: "qwen-audio 女声" },
  { value: "longanlingxi", label: "longanlingxi · 龙灵犀 (Female)", description: "qwen-audio 女声" },
  { value: "longanxiaoxin", label: "longanxiaoxin · 龙小新 (Female)", description: "qwen-audio 女声" },
  { value: "longanlufeng", label: "longanlufeng · 龙陆风 (Male)", description: "qwen-audio 男声" },
];

// qwen-audio-3.1-realtime-plus takes the five 3.0 voices plus eight new ones,
// and its own default is longanqian_v3.1 (mirrors
// QWEN_AUDIO_31_REALTIME_VOICES in backend/services/realtime_constants.py).
// Names/genders/accents per the official Qwen-Audio voice list
// (help.aliyun.com/zh/model-studio/qwen-audio-tts-voice-list): the four
// longan/xunan voices are the multi-language & dialect set, the three
// b*-v3.1 voices are American-English female. longanqian_v3.1 has no
// published Chinese name, so it stays labelled by id.
export const QWEN_AUDIO_31_VOICES = [
  { value: "longanqian_v3.1", label: "longanqian_v3.1 · 3.1 默认 (Female)", description: "3.1 Plus 默认音色" },
  ...QWEN_AUDIO_VOICES,
  { value: "longanhuan_v3.1", label: "longanhuan_v3.1 · 龙安欢 (Female)", description: "多语种方言女声（重庆话/宁波话/韩语/印尼语等）" },
  { value: "longanlingxin_v3.1", label: "longanlingxin_v3.1 · 龙安灵心 (Female)", description: "多语种方言女声（上海话/陕西话/法语/意大利语等）" },
  { value: "longanfengyue_v3.1", label: "longanfengyue_v3.1 · 龙安风悦 (Female)", description: "多语种方言女声（东北话/日语/越南语等）" },
  { value: "xunanchuan_v3.1", label: "xunanchuan_v3.1 · 许南川 (Male)", description: "多语种方言男声（甘肃话/东北话/葡萄牙语等）" },
  { value: "beth_v3.1", label: "beth_v3.1 · Beth (Female)", description: "美式英语女声" },
  { value: "betty_v3.1", label: "betty_v3.1 · Betty (Female)", description: "美式英语女声" },
  { value: "cally_v3.1", label: "cally_v3.1 · Cally (Female)", description: "美式英语女声" },
];

// Voices for qwen3.5-livetranslate-*-realtime (default: Tina), per the official
// LiveTranslate voice list (音色列表.txt). A small convenient subset — all are
// valid for the translation model. NOTE: the dialect voices offered for omni
// (Dylan/Sunny/Peter/...) are NOT supported by livetranslate and are deliberately
// excluded so picking one can never silently break the session.
export const QWEN_LIVETRANSLATE_VOICES = [
  { value: "Tina", label: "Tina · 甜甜 (Female)", description: "像温热的奶茶，甜甜的暖暖的" },
  { value: "Cindy", label: "Cindy · 林欣宜 (Female)", description: "台湾说话嗲嗲的小姐姐" },
  { value: "Liora Mira", label: "Liora Mira · 清欢 (Female)", description: "用声音织就烟火人间的温柔" },
  { value: "Sunnybobi", label: "Sunnybobi · 知芝 (Female)", description: "大大咧咧的社恐邻家姑娘" },
  { value: "Raymond", label: "Raymond · 林川野 (Male)", description: "声音清亮，爱吃外卖的宅男" },
  { value: "Ethan", label: "Ethan · 晨煦 (Male)", description: "标准普通话，阳光温暖有活力" },
  { value: "Theo Calm", label: "Theo Calm · 予安 (Male)", description: "在静默处传递理解，在言语间疗愈人心" },
  { value: "Serena", label: "Serena · 苏瑶 (Female)", description: "温柔小姐姐" },
  { value: "Harvey", label: "Harvey · 厚 (Male)", description: "低沉温和，带有咖啡与旧书的气息" },
  { value: "Maia", label: "Maia · 四月 (Female)", description: "知性与温柔的碰撞" },
  { value: "Evan", label: "Evan · 江晨 (Male)", description: "男大学生，年下奶狗" },
  { value: "Qiao", label: "Qiao · 小乔妹 (Female)", description: "表面甜妹，个性十足" },
  { value: "Momo", label: "Momo · 茉兔 (Female)", description: "撒娇搞怪，逗你开心" },
  { value: "Wil", label: "Wil · 伟伦 (Male)", description: "在深圳长大的港台腔小哥哥" },
  { value: "Angel", label: "Angel · 安琪 (Female)", description: "略带台式口音，超甜女声" },
  { value: "Li Cassian", label: "Li Cassian · 李公公 (Male)", description: "话中三分留白、七分察言观色" },
  { value: "Mia", label: "Mia · 舒然 (Female)", description: "传递慢生活美学与日常治愈力量" },
  { value: "Joyner", label: "Joyner · 阿逗 (Male)", description: "搞笑、夸张、接地气" },
  { value: "Gold", label: "Gold · 金爷 (Male)", description: "西海岸黑人 Rapper" },
  { value: "Katerina", label: "Katerina · 卡捷琳娜 (Female)", description: "御姐音色，韵律回味十足" },
  { value: "Ryan", label: "Ryan · 甜茶 (Male)", description: "节奏拉满，戏感炸裂" },
  { value: "Jennifer", label: "Jennifer · 詹妮弗 (Female)", description: "品牌级电影质感美语女声" },
  { value: "Aiden", label: "Aiden · 艾登 (Male)", description: "精通厨艺的美语大男孩" },
  { value: "Mione", label: "Mione · 敏儿 (Female)", description: "成熟知性英国邻家妹妹" },
  { value: "Sohee", label: "Sohee · 素熙 (Female)", description: "温柔开朗情绪丰富的韩国欧尼" },
  { value: "Lenn", label: "Lenn · 莱恩 (Male)", description: "理性是底色，穿西装听后朋克的德国青年" },
  { value: "Ono Anna", label: "Ono Anna · 小野杏 (Female)", description: "鬼灵精怪的青梅竹马" },
  { value: "Sonrisa", label: "Sonrisa · 索尼莎 (Female)", description: "热情开朗的拉美大姐" },
  { value: "Bodega", label: "Bodega · 博德加 (Male)", description: "热情的西班牙大叔" },
  { value: "Emilien", label: "Emilien · 埃米尔安 (Male)", description: "浪漫的法国大哥哥" },
  { value: "Andre", label: "Andre · 安德雷 (Male)", description: "磁性自然舒服沉稳男生" },
];

export function isQwenAudioModel(model: string | undefined): boolean {
  return !!(model && model.toLowerCase().includes("qwen-audio"));
}

// Mirrors DASHSCOPE_AUDIO_31_REALTIME_PATTERN in the backend: only 3.1 uses the
// 3.1 voice table and the longanqian_v3.1 default.
export function isQwenAudio31Model(model: string | undefined): boolean {
  return /^qwen-audio-3\.1-realtime(?:-(?:plus|flash))?$/.test((model || "").trim().toLowerCase());
}

// Voice prompts shipped in the PersonaPlex voices.tgz bundle. NAT* are
// natural-sounding reads, VAR* are more expressive. The model is English-only,
// so these are all English voices and the labels stay untranslated.
export const PERSONAPLEX_REALTIME_VOICES = [
  { value: "NATF2.pt", label: "NATF2 · Natural (Female)", description: "自然平实的女声，默认口语陪练音色" },
  { value: "NATF0.pt", label: "NATF0 · Natural (Female)", description: "自然平实的女声" },
  { value: "NATF1.pt", label: "NATF1 · Natural (Female)", description: "自然平实的女声" },
  { value: "NATF3.pt", label: "NATF3 · Natural (Female)", description: "自然平实的女声" },
  { value: "NATM0.pt", label: "NATM0 · Natural (Male)", description: "自然平实的男声" },
  { value: "NATM1.pt", label: "NATM1 · Natural (Male)", description: "自然平实的男声" },
  { value: "NATM2.pt", label: "NATM2 · Natural (Male)", description: "自然平实的男声" },
  { value: "NATM3.pt", label: "NATM3 · Natural (Male)", description: "自然平实的男声" },
  { value: "VARF0.pt", label: "VARF0 · Expressive (Female)", description: "表现力更强的女声" },
  { value: "VARF1.pt", label: "VARF1 · Expressive (Female)", description: "表现力更强的女声" },
  { value: "VARF2.pt", label: "VARF2 · Expressive (Female)", description: "表现力更强的女声" },
  { value: "VARF3.pt", label: "VARF3 · Expressive (Female)", description: "表现力更强的女声" },
  { value: "VARF4.pt", label: "VARF4 · Expressive (Female)", description: "表现力更强的女声" },
  { value: "VARM0.pt", label: "VARM0 · Expressive (Male)", description: "表现力更强的男声" },
  { value: "VARM1.pt", label: "VARM1 · Expressive (Male)", description: "表现力更强的男声" },
  { value: "VARM2.pt", label: "VARM2 · Expressive (Male)", description: "表现力更强的男声" },
  { value: "VARM3.pt", label: "VARM3 · Expressive (Male)", description: "表现力更强的男声" },
  { value: "VARM4.pt", label: "VARM4 · Expressive (Male)", description: "表现力更强的男声" },
];

export const CARTESIA_REALTIME_VOICES = [
  { value: "f786b574-daa5-4673-aa0c-cbe3e8534c02", label: "Katie (Female, en-US)", description: "Cartesia Sonic 默认女声" },
  { value: "db6b0ed5-d5d3-463d-ae85-518a07d3c2b4", label: "Skylar (Female, en-US)", description: "Cartesia Sonic 女声" },
  { value: "a5136bf9-224c-4d76-b823-52bd5efcffcc", label: "Jameson (Male, en-US)", description: "Cartesia Sonic 男声" },
  { value: "62ae83ad-4f6a-430b-af41-a9bede9286ca", label: "Gemma (Female, en-GB)", description: "Cartesia Sonic 英式女声" },
  { value: "ef191366-f52f-447a-a398-ed8c0f2943a1", label: "Archie (Male, en-GB)", description: "Cartesia Sonic 英式男声" },
];

export const GRADIUM_REALTIME_VOICES = [
  { value: "YTpq7expH9539ERJ", label: "Emma (Female, en-US)", description: "Gradium 标准温和女声" },
  { value: "3jUdJyOi9pgbxBTK", label: "Arthur (Male, en-US)", description: "Gradium 磁性成熟男声" },
  { value: "2H4HY2CBNyJHBCrP", label: "Christina (Female, en-US)", description: "Gradium 表现力充沛女声" },
  { value: "KWJiFWu2O9nMPYcR", label: "John (Male, en-US)", description: "Gradium 沉稳专业男声" },
  { value: "LFZvm12tW_z0xfGo", label: "Kent (Male, en-US)", description: "Gradium 青年活力男声" },
  { value: "jtEKaLYNn6iif5PR", label: "Sydney (Female, en-US)", description: "Gradium 清澈亲切女声" },
  { value: "Eu9iL_CYe8N-Gkx_", label: "Tiffany (Female, en-US)", description: "Gradium 热情灵动女声" },
  { value: "NbpkqMVS3CJeq2j8", label: "Zoey (Female, en-US)", description: "Gradium 活泼自信女声 (Gen Z)" },
  { value: "YVzbrdWnnu9FgRn5", label: "Sunnie (Female, en-US)", description: "Gradium 阳光明亮女声" },
  { value: "Bla6SbVMczYnOhfK", label: "Marlowe (Female, en-US)", description: "Gradium 热情爱笑女声" },
  { value: "4SZHfMpw-p46Ywgs", label: "Harper (Female, en-US)", description: "Gradium 现代干练女声" },
  { value: "D6COLz20Hw7uh3UK", label: "Brooklyn (Female, en-US)", description: "Gradium 开朗亲和女声" },
  { value: "6MFfc37kq0sBjBjy", label: "Sterling (Male, en-US)", description: "Gradium 戏剧感男声" },
  { value: "_6Aslh2DxfmnRLmP", label: "Russell (Male, en-US)", description: "Gradium 高能量说服力男声" },
  { value: "r2sIQdqqoqgRJuXw", label: "Marcus (Male, en-US)", description: "Gradium 高能量共鸣男声" },
];

export const STEPFUN_REALTIME_VOICES = [
  { value: "cixingnansheng", label: "磁性男声 (Male)", description: "磁性沉稳，适合多场景" },
  { value: "qingchunshaonv", label: "青春少女 (Female)", description: "活泼灵动，元气亲切" },
  { value: "yuanqishaonv", label: "元气少女 (Female)", description: "青春阳光，活力充沛" },
  { value: "tianmeinvsheng", label: "甜美女声 (Female)", description: "温柔甜美，富有亲和力" },
  { value: "wenrounansheng", label: "温柔男声 (Male)", description: "舒缓温润，自然舒适" },
  { value: "wenrougongzi", label: "温柔公子 (Male)", description: "儒雅风度，温和细腻" },
  { value: "boyinnansheng", label: "播音男声 (Male)", description: "专业播音，吐字清晰" },
  { value: "yuanqinansheng", label: "元气男声 (Male)", description: "朝气蓬勃，充满活力" },
  { value: "qingniandaxuesheng", label: "青年大学生 (Male)", description: "真实自然，学生气息" },
];

// Must stay in sync with DEFAULT_STEPFUN_REALTIME_VOICE in backend
export const DEFAULT_STEPFUN_VOICE = "cixingnansheng";

// Must stay in sync with DEFAULT_PERSONAPLEX_REALTIME_VOICE in the backend's
// realtime_constants.py — the backend falls back to it for unknown voices.
export const DEFAULT_PERSONAPLEX_VOICE = "NATF2.pt";

export function formatVoiceOptionLabel(label: string, language: UiLanguage): string {
  if (language === "en-US") {
    return label;
  }
  return label
    .replace(" (Female)", " · 女声")
    .replace(" (Male)", " · 男声");
}

export function formatRealtimeVoiceOptions(
  provider: string,
  language: UiLanguage,
  model?: string,
): Array<{ value: string; label: string; description?: string }> {
  let options: Array<{ value: string; label: string; description?: string }>;
  if (provider === DOUBAO_PROVIDER) {
    options = DOUBAO_REALTIME_VOICES;
  } else if (provider === PERSONAPLEX_PROVIDER) {
    options = PERSONAPLEX_REALTIME_VOICES;
  } else if (provider === GLM4VOICE_PROVIDER) {
    options = [{ value: "default", label: "Default · 默认音色", description: "原生默认音色" }];
  } else if (provider === CARTESIA_PROVIDER) {
    options = CARTESIA_REALTIME_VOICES;
  } else if (provider === GRADIUM_PROVIDER) {
    options = GRADIUM_REALTIME_VOICES;
  } else if (provider === MOSS_PROVIDER) {
    options = MOSS_REALTIME_VOICES;
  } else if (provider === TAVUS_PROVIDER) {
    options = [{ value: "default", label: "Tavus Avatar · 默认分身", description: "CVI 实时视频分身" }];
  } else if (provider === DASHSCOPE_PROVIDER) {
    if (isQwenAudio31Model(model)) {
      options = QWEN_AUDIO_31_VOICES;
    } else if (isQwenAudioModel(model)) {
      options = QWEN_AUDIO_VOICES;
    } else if (isLiveTranslateModel(provider, model ?? "")) {
      options = QWEN_LIVETRANSLATE_VOICES;
    } else {
      options = (model || "").toLowerCase().startsWith("qwen3.8-omni-")
        ? QWEN_OMNI_38_REALTIME_VOICES
        : QWEN_OMNI_REALTIME_VOICES;
    }
  } else if (provider === OPENAI_PROVIDER) {
    options = OPENAI_REALTIME_VOICES;
  } else if (provider === VERCEL_PROVIDER) {
    if (model && (model.startsWith("google/") || model.includes("gemini"))) {
      options = GOOGLE_REALTIME_VOICES;
    } else {
      options = VERCEL_REALTIME_VOICES;
    }
  } else {
    options = GOOGLE_REALTIME_VOICES;
  }
  return options.map((item) => ({
    value: item.value,
    label: formatVoiceOptionLabel(item.label, language),
    // Voice descriptions are display-only metadata for richer pickers; they
    // must never be appended to the label itself.
    ...(item.description ? { description: item.description } : {}),
  }));
}

export function getDisplayLanguageName(code: string, fallback: string, language: UiLanguage): string {
  try {
    const displayNames = new Intl.DisplayNames([language], { type: "language" });
    const name = displayNames.of(code);
    if (name) {
      return name;
    }
  } catch {
    // Intl.DisplayNames is not available in every embedded WebView/test runtime.
  }
  return fallback;
}

export function formatLiveTranslateLanguageOptions(language: UiLanguage): Array<{ value: string; label: string }> {
  const priority = new Map(LIVE_TRANSLATE_LANGUAGE_PRIORITY.map((code, index) => [code, index]));
  return [...LIVE_TRANSLATE_TARGET_LANGUAGES]
    .sort((left, right) => {
      const leftRank = priority.get(left.value) ?? Number.MAX_SAFE_INTEGER;
      const rightRank = priority.get(right.value) ?? Number.MAX_SAFE_INTEGER;
      if (leftRank !== rightRank) {
        return leftRank - rightRank;
      }
      return left.label.localeCompare(right.label);
    })
    .map((item) => {
      if (language === "en-US") {
        return { ...item, label: `${item.label} (${item.value})` };
      }
      const zhName = getDisplayLanguageName(item.value, item.label, "zh-CN");
      return {
        ...item,
        label: `${zhName} / ${item.label} (${item.value})`,
      };
    });
}

export const CANONICAL_PROVIDER_ORDER = [
  "DashScope",
  "Google",
  "AgentPlatform",
  "Tavus",
  "Doubao",
  "Cartesia",
  "Gradium",
  "MOSS",
  "Vercel",
  "DeepSeek",
  "Xiaomi",
  "OpenRouter",
  "SiliconFlow",
  "Groq",
  "OpenAI",
  "PersonaPlex",
  "GLM4Voice",
  "Ollama",
  "ElevenLabs",
  "Deepgram",
  "AssemblyAI",
  "GPT-SoVITS",
];

export function getProviderSortOrder(provider: string): number {
  const idx = CANONICAL_PROVIDER_ORDER.indexOf(provider);
  return idx !== -1 ? idx : 999;
}

export type ProviderBadge = {
  label: string;
  type: "realtime" | "video" | "local" | "text";
};

export function getProviderBadge(
  provider: string,
  t: (zh: string, en: string) => string
): ProviderBadge | null {
  const norm = (provider || "").trim().toLowerCase();
  if (norm === "tavus") {
    return { label: t("视频分身", "Video PAL"), type: "video" };
  }
  if (norm === "personaplex" || norm === "glm4voice") {
    return { label: t("本地实时", "Local Realtime"), type: "local" };
  }
  if (norm === "ollama") {
    return { label: t("本地文本", "Local Text"), type: "local" };
  }
  if (
    norm === "dashscope" ||
    norm === "google" ||
    norm === "vertexai" ||
    norm === "agentplatform" ||
    norm === "doubao" ||
    norm === "cartesia" ||
    norm === "gradium" ||
    norm === "moss" ||
    norm === "vercel" ||
    norm === "openai"
  ) {
    return { label: t("实时语音", "Realtime"), type: "realtime" };
  }
  if (
    norm === "deepseek" ||
    norm === "xiaomi" ||
    norm === "openrouter" ||
    norm === "siliconflow" ||
    norm === "groq"
  ) {
    return { label: t("文本", "Text"), type: "text" };
  }
  return null;
}

export function getProviderDisplayName(
  provider: string,
  variant: "short" | "full" = "short",
  t?: (zh: string, en: string) => string
): string {
  const norm = (provider || "").trim().toLowerCase();
  if (norm === "vertexai" || norm === "agentplatform") {
    if (variant === "full") {
      return t
        ? t("Google Agent Platform", "Google Agent Platform")
        : "Google Agent Platform";
    }
    return t ? t("Agent Platform", "Agent Platform") : "Agent Platform";
  }
  if (norm === "google") {
    return variant === "full" && t ? t("Google AI Studio", "Google AI Studio") : "Google";
  }
  if (norm === "dashscope") {
    return variant === "full" && t ? t("阿里云 DashScope", "Alibaba DashScope") : "DashScope";
  }
  if (norm === "doubao") {
    return variant === "full" && t ? t("火山方舟 (豆包)", "ByteDance Doubao") : "Doubao";
  }
  return provider;
}

export function resolveRealtimeProvider(preferredProvider: string | undefined, providerOptions: string[]): string {
  const realtimeProviders = [
    DASHSCOPE_PROVIDER,
    GOOGLE_PROVIDER,
    AGENT_PLATFORM_PROVIDER,
    TAVUS_PROVIDER,
    DOUBAO_PROVIDER,
    CARTESIA_PROVIDER,
    GRADIUM_PROVIDER,
    MOSS_PROVIDER,
    VERCEL_PROVIDER,
    OPENAI_PROVIDER,
    PERSONAPLEX_PROVIDER,
    GLM4VOICE_PROVIDER,
  ];
  // Legacy keys (e.g. "VertexAI" persisted by an older build) resolve to their
  // canonical provider before matching against the realtime allow-list.
  const preferred = preferredProvider ? normalizeProviderKey(preferredProvider) : preferredProvider;
  if (preferred && realtimeProviders.includes(preferred) && providerOptions.includes(preferred)) {
    return preferred;
  }
  // A hosted server lists what it sells in priority order (Gemini first).
  if (IS_HOSTED_BUILD && providerOptions.length > 0) {
    return providerOptions[0];
  }
  if (providerOptions.includes(DASHSCOPE_PROVIDER)) {
    return DASHSCOPE_PROVIDER;
  }
  if (providerOptions.includes(GOOGLE_PROVIDER)) {
    return GOOGLE_PROVIDER;
  }
  if (providerOptions.includes(AGENT_PLATFORM_PROVIDER)) {
    return AGENT_PLATFORM_PROVIDER;
  }
  if (providerOptions.includes(TAVUS_PROVIDER)) {
    return TAVUS_PROVIDER;
  }
  if (providerOptions.includes(DOUBAO_PROVIDER)) {
    return DOUBAO_PROVIDER;
  }
  if (providerOptions.includes(CARTESIA_PROVIDER)) {
    return CARTESIA_PROVIDER;
  }
  if (providerOptions.includes(GRADIUM_PROVIDER)) {
    return GRADIUM_PROVIDER;
  }
  if (providerOptions.includes(MOSS_PROVIDER)) {
    return MOSS_PROVIDER;
  }
  if (providerOptions.includes(VERCEL_PROVIDER)) {
    return VERCEL_PROVIDER;
  }
  if (providerOptions.includes(OPENAI_PROVIDER)) {
    return OPENAI_PROVIDER;
  }
  if (providerOptions.includes(PERSONAPLEX_PROVIDER)) {
    return PERSONAPLEX_PROVIDER;
  }
  if (providerOptions.includes(GLM4VOICE_PROVIDER)) {
    return GLM4VOICE_PROVIDER;
  }
  return providerOptions[0] || DASHSCOPE_PROVIDER;
}

export function resolveDefaultModel(provider: string, providerModelCatalog: ProviderModelCatalog): string {
  return resolveRealtimeModelOptions(provider, providerModelCatalog)[0] || "";
}

export function isRealtimeVoiceModel(provider: string, model: string): boolean {
  const normalizedProvider = (provider || "").trim().toLowerCase();
  const normalizedModel = (model || "").trim().toLowerCase();
  if (!normalizedModel) {
    return false;
  }
  if (normalizedProvider === DOUBAO_PROVIDER.toLowerCase() ||
      normalizedProvider === TAVUS_PROVIDER.toLowerCase()) {
    return true;
  }
  if (normalizedProvider === PERSONAPLEX_PROVIDER.toLowerCase() ||
      normalizedProvider === GLM4VOICE_PROVIDER.toLowerCase()) {
    // Local speech-to-speech providers only ship realtime models.
    return true;
  }
  if (normalizedProvider === CARTESIA_PROVIDER.toLowerCase()) {
    return normalizedModel.includes("cartesia");
  }
  if (normalizedProvider === GRADIUM_PROVIDER.toLowerCase()) {
    return normalizedModel.includes("gradium");
  }
  if (normalizedProvider === MOSS_PROVIDER.toLowerCase()) {
    return normalizedModel.startsWith("moss-live");
  }
  if (normalizedProvider === VERCEL_PROVIDER.toLowerCase()) {
    // Gateway model ids are creator/model-name; realtime ones carry a
    // realtime/voice/live token in the model-name half.
    return normalizedModel.includes("/") &&
      (normalizedModel.includes("realtime") || normalizedModel.includes("voice") || normalizedModel.includes("live"));
  }
  if (normalizedProvider === DASHSCOPE_PROVIDER.toLowerCase()) {
    // Mirrors DASHSCOPE_OMNI_REALTIME_PATTERN in the backend: 3.5 and 3.8.
    return /^qwen3\.(?:5|8)-omni-(plus|flash)-realtime(?:-\d{4}-\d{2}-\d{2})?$/.test(normalizedModel) ||
           // Mirrors DASHSCOPE_AUDIO_REALTIME_PATTERN in the backend (3.0 and 3.1).
           /^qwen-audio-3\.(?:0|1)-realtime(?:-(?:plus|flash))?$/.test(normalizedModel) ||
           /^(?:qwen3\.8-livetranslate-flash-realtime|qwen3\.5-livetranslate-(flash|plus)-realtime(?:-\d{4}-\d{2}-\d{2})?)$/.test(normalizedModel);
  }
  if (normalizedProvider === GOOGLE_PROVIDER.toLowerCase() ||
      normalizedProvider === AGENT_PLATFORM_PROVIDER.toLowerCase() ||
      normalizedProvider === "vertexai") {
    if (isGoogleDuplexModel(normalizedModel)) return normalizedProvider === "google";
    return (
      SUPPORTED_GOOGLE_REALTIME_MODEL_PATTERNS.some((item) => normalizedModel.includes(item)) ||
      normalizedModel.startsWith("projects/") ||
      normalizedModel.startsWith("endpoints/") ||
      /^\d{10,24}$/.test(normalizedModel)
    );
  }
  if (normalizedProvider === OPENAI_PROVIDER.toLowerCase()) {
    return normalizedModel.includes("realtime") || normalizedModel.includes("gpt-realtime");
  }
  return normalizedModel.includes("realtime");
}

export function isLiveTranslateModel(provider: string, model: string): boolean {
  const normalizedProvider = provider.trim().toLowerCase();
  const normalizedModel = model.trim().toLowerCase();
  if (normalizedProvider === GOOGLE_PROVIDER.toLowerCase() ||
      normalizedProvider === AGENT_PLATFORM_PROVIDER.toLowerCase() ||
      normalizedProvider === "vertexai") {
    return normalizedModel.includes("live-translate");
  }
  if (normalizedProvider === DASHSCOPE_PROVIDER.toLowerCase()) {
    // Support 3.8 and saved 3.5 selections; legacy qwen3 remains removed.
    // (mirror the backend _is_dashscope_live_translate_model regex exactly)
    return /^(?:qwen3\.8-livetranslate-flash-realtime|qwen3\.5-livetranslate-(flash|plus)-realtime(?:-\d{4}-\d{2}-\d{2})?)$/.test(
      normalizedModel
    );
  }
  return false;
}

export function resolveRealtimeFallbackModel(provider: string): string {
  const normalized = normalizeProviderKey(provider);
  if (normalized === DASHSCOPE_PROVIDER) {
    return DEFAULT_DASHSCOPE_MODEL;
  }
  if (normalized === GOOGLE_PROVIDER) {
    return DEFAULT_GOOGLE_MODEL;
  }
  if (normalized === AGENT_PLATFORM_PROVIDER) {
    return DEFAULT_AGENT_PLATFORM_MODEL;
  }
  if (normalized === OPENAI_PROVIDER) {
    return DEFAULT_OPENAI_MODEL;
  }
  if (normalized === DOUBAO_PROVIDER) {
    return DEFAULT_DOUBAO_MODEL;
  }
  if (normalized === PERSONAPLEX_PROVIDER) {
    return DEFAULT_PERSONAPLEX_MODEL;
  }
  if (normalized === GLM4VOICE_PROVIDER) {
    return DEFAULT_GLM4VOICE_MODEL;
  }
  if (normalized === CARTESIA_PROVIDER) {
    return DEFAULT_CARTESIA_MODEL;
  }
  if (normalized === GRADIUM_PROVIDER) {
    return DEFAULT_GRADIUM_MODEL;
  }
  if (normalized === MOSS_PROVIDER) {
    return DEFAULT_MOSS_MODEL;
  }
  if (normalized === TAVUS_PROVIDER) {
    return DEFAULT_TAVUS_MODEL;
  }
  if (normalized === VERCEL_PROVIDER) {
    return DEFAULT_VERCEL_MODEL;
  }
  return "";
}

export function resolveRealtimeModelOptions(
  provider: string,
  providerModelCatalog: ProviderModelCatalog
): string[] {
  // Canonicalize legacy keys so catalog lookups and built-ins keep working.
  provider = normalizeProviderKey(provider);
  // Tavus selects the rendering model through a Face on the Video PAL page.
  // Old catalog entries are navigation aliases, not callable voice models.
  if (provider === TAVUS_PROVIDER) return [DEFAULT_TAVUS_MODEL];
  const providerMeta = providerModelCatalog[provider];
  const enabledModels = Array.isArray(providerMeta?.enabledModels)
    ? providerMeta.enabledModels.map((item) => item.trim()).filter(Boolean)
    : [];
  const rawAvailable = Array.isArray(providerMeta?.availableModels)
    ? providerMeta.availableModels.map((item) => item.trim()).filter(Boolean)
    : [];

  const configuredModels = enabledModels.length > 0 ? enabledModels : rawAvailable;
  const realtimeModels = configuredModels.filter((item) => item !== GOOGLE_3_8_LIVE_AVATAR_MODEL && isRealtimeVoiceModel(provider, item));
  const preferredDefault = (providerMeta?.defaultModel || "").trim();
  const isPreferredValid = preferredDefault !== GOOGLE_3_8_LIVE_AVATAR_MODEL && (enabledModels.length === 0 || enabledModels.includes(preferredDefault));

  const fallbackModel = (isPreferredValid && isRealtimeVoiceModel(provider, preferredDefault))
    ? preferredDefault
    : resolveRealtimeFallbackModel(provider);
  const googleBuiltIns = provider === GOOGLE_PROVIDER
    ? [
        GOOGLE_LIVE_1_MODEL,
        GOOGLE_LIVE_DUPLEX_1_MODEL,
        GOOGLE_4_LIVE_MODEL,
        GOOGLE_LIVE_TRANSLATE_MODEL,
        GOOGLE_TRANSCRIBE_LIVE_1_MODEL,
      ]
    : [];
  const agentPlatformBuiltIns = provider === AGENT_PLATFORM_PROVIDER
    ? [
        GOOGLE_LIVE_1_MODEL,
        GOOGLE_3_8_LIVE_MODEL,
        GOOGLE_4_LIVE_MODEL,
        GOOGLE_LIVE_TRANSLATE_MODEL,
        "gemini-3.5-transcribe-live",
      ]
    : [];
  const openaiBuiltIns = provider === OPENAI_PROVIDER
    ? [DEFAULT_OPENAI_MODEL]
    : [];
  // Only the current live-translate generation is offered; the superseded
  // qwen3.5-livetranslate alias stays accepted by isRealtimeVoiceModel /
  // isLiveTranslateModel so an existing selection keeps working until the
  // user picks a model from the list.
  const dashscopeBuiltIns = provider === DASHSCOPE_PROVIDER
    ? [
        DEFAULT_DASHSCOPE_MODEL,
        // Kept as a fallback: some workspaces still lack 3.8 omni access.
        "qwen3.5-omni-plus-realtime",
        "qwen3.8-livetranslate-flash-realtime",
        // Qwen-Audio realtime: 3.1 replaces 3.0 (which the backend retires from
        // the picker; a saved 3.0 selection still runs).
        "qwen-audio-3.1-realtime-plus",
      ]
    : [];
  const doubaoBuiltIns = provider === DOUBAO_PROVIDER
    ? [DEFAULT_DOUBAO_MODEL]
    : [];
  const personaplexBuiltIns = provider === PERSONAPLEX_PROVIDER
    ? [DEFAULT_PERSONAPLEX_MODEL]
    : [];
  const glm4voiceBuiltIns = provider === GLM4VOICE_PROVIDER
    ? [DEFAULT_GLM4VOICE_MODEL]
    : [];
  const cartesiaBuiltIns = provider === CARTESIA_PROVIDER
    ? [DEFAULT_CARTESIA_MODEL]
    : [];
  const gradiumBuiltIns = provider === GRADIUM_PROVIDER
    ? [DEFAULT_GRADIUM_MODEL]
    : [];
  const mossBuiltIns = provider === MOSS_PROVIDER
    ? [DEFAULT_MOSS_MODEL]
    : [];
  const vercelBuiltIns = provider === VERCEL_PROVIDER
    ? [
        VERCEL_GEMINI_LIVE_1,
        VERCEL_GEMINI_LIVE_DUPLEX_1,
        "google/gemini-3.8-live",
        "google/gemini-3.8-live-extended-thinking",
        DEFAULT_VERCEL_MODEL,
        "openai/gpt-realtime-2.1",
        "openai/gpt-realtime-1.5",
        "openai/gpt-realtime-mini",
        "spacexai/grok-voice-think-fast-1.0",
        "spacexai/grok-voice-think-fast-2.0",
      ]
    : [];
  const allBuiltIns = [
    ...googleBuiltIns,
    ...agentPlatformBuiltIns,
    ...openaiBuiltIns,
    ...dashscopeBuiltIns,
    ...doubaoBuiltIns,
    ...personaplexBuiltIns,
    ...glm4voiceBuiltIns,
    ...cartesiaBuiltIns,
    ...gradiumBuiltIns,
    ...mossBuiltIns,
    ...vercelBuiltIns,
  ];
  const ordered = fallbackModel ? [fallbackModel, ...allBuiltIns, ...realtimeModels] : [...allBuiltIns, ...realtimeModels];
  return [...new Set(ordered.filter(Boolean))];
}

export function getAudioContextCtor(): typeof AudioContext | undefined {
  if (typeof window === "undefined") {
    return undefined;
  }
  const audioWindow = window as AudioContextWindow;
  return window.AudioContext || audioWindow.webkitAudioContext;
}

export function encodePcm16k(input: Float32Array, inputRate: number): ArrayBuffer {
  if (!input.length) {
    return new ArrayBuffer(0);
  }
  const targetRate = 16000;
  if (inputRate === targetRate) {
    const direct = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      const clamped = Math.max(-1, Math.min(1, input[i]));
      direct[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    }
    return direct.buffer;
  }

  const ratio = inputRate / targetRate;
  const targetLength = Math.max(1, Math.round(input.length / ratio));
  const output = new Int16Array(targetLength);
  let sourceIndex = 0;

  for (let i = 0; i < targetLength; i += 1) {
    const nextSourceIndex = Math.min(input.length, Math.round((i + 1) * ratio));
    let total = 0;
    let count = 0;
    while (sourceIndex < nextSourceIndex) {
      total += input[sourceIndex];
      count += 1;
      sourceIndex += 1;
    }
    const sample = count > 0 ? total / count : input[Math.min(sourceIndex, input.length - 1)] || 0;
    const clamped = Math.max(-1, Math.min(1, sample));
    output[i] = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
  }

  return output.buffer;
}

export function decodeBase64Pcm(base64Audio: string): Int16Array {
  const binary = atob(base64Audio);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  // Ensure an even byte count — an odd-length chunk (e.g. from a network
  // boundary split) would cause `new Int16Array` to throw RangeError.
  const usableLength = bytes.byteLength & ~1;
  if (usableLength < bytes.byteLength) {
    return new Int16Array(bytes.buffer.slice(0, usableLength));
  }
  return new Int16Array(bytes.buffer);
}

/**
 * Append one streaming text delta to the accumulated assistant reply.
 *
 * Realtime providers stream sub-word (BPE) token deltas whose whitespace is
 * authoritative: a new word arrives carrying its own leading space (" world"),
 * while a continuation of the current word arrives without one ("ful"). The
 * backend already treats a delta stream as a verbatim concatenation — see
 * `"".join(assistant_parts)` in realtime_cartesia_provider.py and
 * `ai_acc + content` in realtime_doubao_provider.py — so the on-screen text
 * must be built the same way to stay in sync with the spoken audio and the
 * persisted transcript.
 *
 * Never trim a delta and never invent a separator. Trimming destroys the
 * provider's own word-boundary signal, and re-inserting a space by script
 * heuristic splits words that were streamed as several tokens
 * ("wonder" + "ful" -> "wonder ful"). For the same reason there is no
 * duplicate/overlap suppression here: an ordered WebSocket never re-delivers a
 * delta, whereas natural language genuinely repeats fragments ("ha" + "ha").
 *
 * Cumulative snapshots (a provider re-sending the whole transcript so far, or
 * a final canonical correction) are NOT deltas — route those through
 * {@link mergeAssistantText} instead.
 */
export function appendAssistantDelta(previous: string, delta: string): string {
  if (!delta) {
    return previous;
  }
  if (!previous) {
    // Only the very first fragment of a turn may carry a stray leading space.
    return delta.replace(/^\s+/, "");
  }
  return `${previous}${delta}`;
}

export function mergeAssistantText(previous: string, incoming: string): string {
  const next = incoming.trim();
  if (!next) {
    return previous;
  }
  if (!previous) {
    return next;
  }
  const prevTrimmed = previous.trim();

  // If incoming is an exact cumulative replacement (starts with previous),
  // adopt it — the provider sent cumulative text, not a delta.
  if (next.startsWith(prevTrimmed)) {
    return next;
  }

  // Exact duplicate of the last chunk — safe to ignore.
  if (prevTrimmed === next) {
    return previous;
  }

  // True tail duplicate: previous already ends with the exact incoming
  // text.  This catches the case where the same delta is re-delivered.
  if (prevTrimmed.endsWith(next)) {
    return previous;
  }

  // Find longest suffix-prefix overlap to merge without gaps or duplication.
  // This handles cumulative transcripts where the incoming text overlaps
  // with the end of the previous text and extends it.
  let maxOverlap = 0;
  const maxSearchLen = Math.min(prevTrimmed.length, next.length);
  for (let len = maxSearchLen; len >= 1; len--) {
    if (prevTrimmed.endsWith(next.slice(0, len))) {
      maxOverlap = len;
      break;
    }
  }

  if (maxOverlap > 0) {
    const novel = next.slice(maxOverlap);
    return appendStreamingText(previous, novel);
  }

  return appendStreamingText(previous, next);
}

export function containsLatinText(value: string): boolean {
  return /[A-Za-z]/.test(value);
}

/** Return true when CJK ideographs / kana / hangul occupy >30 % of *s*.
 *  Used by {@link appendStreamingText} to avoid inserting word-boundary
 *  spaces inside sentences whose primary script is Chinese / Japanese /
 *  Korean. */
export function isCJKPredominant(value: string): boolean {
  if (!value) {
    return false;
  }
  let cjk = 0;
  for (const c of value) {
    const cp = c.codePointAt(0)!;
    if (
      (cp >= 0x4e00 && cp <= 0x9fff) || // CJK Unified Ideographs
      (cp >= 0x3400 && cp <= 0x4dbf) || // CJK Extension A
      (cp >= 0xf900 && cp <= 0xfaff) || // CJK Compatibility Ideographs
      (cp >= 0x3040 && cp <= 0x309f) || // Hiragana
      (cp >= 0x30a0 && cp <= 0x30ff) || // Katakana
      (cp >= 0xac00 && cp <= 0xd7af) || // Hangul Syllables
      (cp >= 0x1100 && cp <= 0x11ff)    // Hangul Jamo
    ) {
      cjk += 1;
    }
  }
  return cjk > value.length * 0.3;
}

export function appendStreamingText(previous: string, incoming: string): string {
  const before = previous.trim();
  const next = incoming.trim();
  if (!before) {
    return next;
  }
  if (!next) {
    return before;
  }
  // Only insert a word-boundary space when the surrounding text is
  // primarily Latin-script.  For CJK-heavy sentences an embedded Latin
  // token (e.g. "Dota") is a proper noun, not a separate English word.
  if (
    (containsLatinText(before) || containsLatinText(next)) &&
    !isCJKPredominant(before) &&
    !isCJKPredominant(next)
  ) {
    return `${before} ${next}`.replace(/\s+([,.!?;:])/g, "$1");
  }
  return `${before}${next}`;
}

export function endsWithSentencePunctuation(value: string): boolean {
  return /[.!?。！？]\s*$/.test(value.trim());
}

export function countLatinWords(value: string): number {
  return (value.match(/[A-Za-z0-9]+(?:['-][A-Za-z0-9]+)?/g) || []).length;
}

export function shouldCoalesceLiveTranslateSegment(previousSource: string, nextSource: string): boolean {
  const before = previousSource.trim();
  const next = nextSource.trim();
  if (!before || !next) {
    return false;
  }
  if (isTranscriptContinuation(before, next)) {
    return true;
  }
  if (!endsWithSentencePunctuation(before)) {
    return true;
  }
  const latinBefore = containsLatinText(before);
  const latinNext = containsLatinText(next);
  if (latinBefore || latinNext) {
    return countLatinWords(next) <= 3 && next.length <= 20;
  }
  return next.length <= 6;
}

export function isTranscriptContinuation(previous: string, incoming: string): boolean {
  const before = previous.trim();
  const next = incoming.trim();
  if (!before || !next) {
    return true;
  }
  return next.startsWith(before) || before.startsWith(next);
}

export function formatElapsedMs(value: number | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    return "";
  }
  if (value < 1000) {
    return `${Math.round(value)}ms`;
  }
  return `${(value / 1000).toFixed(1)}s`;
}

export function buildToolMeta(params: {
  toolName?: string;
  turnId?: string;
  sourceCount?: number;
  elapsedMs?: number;
  reason?: string;
}): string {
  const parts = [
    params.turnId || "",
    params.toolName || "",
    typeof params.sourceCount === "number" ? `${params.sourceCount} sources` : "",
    formatElapsedMs(params.elapsedMs),
    params.reason || "",
  ].filter(Boolean);
  return parts.join(" · ");
}

export function normalizeVoiceCaptureError(
  error: unknown,
  fallback: string,
  t: (zh: string, en: string) => string
): string {
  if (!(error instanceof Error)) {
    return fallback;
  }

  const name = (error.name || "").trim();
  const message = (error.message || "").trim();
  const lowerMessage = message.toLowerCase();

  if (
    name === "NotFoundError" ||
    name === "DevicesNotFoundError" ||
    lowerMessage.includes("requested device not found") ||
    lowerMessage.includes("device not found")
  ) {
    // Hosted/community users need what to check, not developer setups.
    if (IS_HOSTED_BUILD) {
      return t(
        "没有找到麦克风。请插好耳机或麦克风，确认 Windows「设置 → 系统 → 声音」里能选到它，然后再开始通话。",
        "No microphone was found. Plug in a headset or microphone, check that Windows Settings → System → Sound lists it, then start the call again."
      );
    }
    return t(
      "未检测到可用麦克风设备。若你在 Ubuntu/WSL 中运行桌面版，请改用 Windows 的 run_web_desktop.bat，或先配置麦克风透传。",
      "No microphone device was detected. If you are running the desktop app from Ubuntu/WSL, use Windows run_web_desktop.bat or configure microphone passthrough first."
    );
  }

  if (name === "NotAllowedError" || lowerMessage.includes("permission denied")) {
    if (IS_HOSTED_BUILD) {
      const inDesktopApp =
        typeof window !== "undefined" && (window as { isElectron?: boolean }).isElectron === true;
      return inDesktopApp
        ? t(
            "麦克风被系统禁止了。请打开 Windows「设置 → 隐私和安全性 → 麦克风」，打开「麦克风访问权限」和「允许桌面应用访问麦克风」，然后再开始通话。",
            "The microphone is blocked. Open Windows Settings → Privacy & security → Microphone, turn on microphone access and \"Let desktop apps access your microphone\", then start the call again."
          )
        : t(
            "浏览器没有允许使用麦克风。请点地址栏左边的图标，把「麦克风」改成允许，刷新页面后再开始通话。",
            "The browser blocked the microphone. Click the icon at the left of the address bar, allow the microphone, reload the page and start the call again."
          );
    }
    return t(
      "麦克风权限被拒绝。请允许当前页面/桌面壳访问麦克风后重试：浏览器中打开地址栏左侧站点权限，允许 http://127.0.0.1 的麦克风；桌面版请在 Windows 麦克风隐私里允许 Python/Echo/WebView，并可通过菜单「系统 -> 重置桌面缓存并重启」清掉之前的拒绝记录。注意：打开 Codex 的麦克风权限不会授权 Echo。",
      "Microphone access was denied. Allow microphone access for the current page/desktop shell and try again: in a browser, open the site permissions beside the address bar and allow microphone access for http://127.0.0.1; in the desktop app, allow Python/Echo/WebView in Windows microphone privacy settings, and use System -> Reset Cache to clear a previously denied WebView permission. Enabling microphone access for Codex does not grant it to Echo."
    );
  }

  if (name === "NotReadableError" || lowerMessage.includes("could not start audio source")) {
    return t(
      "麦克风当前不可读，可能被其他应用占用。请关闭占用麦克风的软件后重试。",
      "The microphone is not readable right now, likely because another app is using it. Close the competing app and try again."
    );
  }

  return message || fallback;
}

