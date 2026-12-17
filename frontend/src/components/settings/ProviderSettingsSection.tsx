import { useState, useMemo, useEffect, ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Terminal,
  Brain,
  X,
  Search,
  Plus,
  KeyRound,
  Sparkles,
  MessageSquare,
  Volume2,
  RefreshCw,
  Trash2,
  ChevronDown,
  ChevronRight,
} from "lucide-react";
import type { UseSettingsResult } from "../../hooks/useSettings";
import { PROVIDER_API_KEY_FIELD } from "../../hooks/useSettings";
import SecretInput from "./SecretInput";
import { useI18n } from "../../i18n";

type Props = {
  settings: UseSettingsResult;
  footer?: ReactNode;
};

const getProviderDisplayNames = (t: (zh: string, en: string) => string): Record<string, string> => ({
  DashScope: t("阿里云 DashScope", "Alibaba DashScope"),
  DeepSeek: t("DeepSeek 深度求索", "DeepSeek"),
  Google: t("Google AI Studio", "Google AI Studio"),
  AgentPlatform: t("Google Agent Platform", "Google Agent Platform"),
  Groq: t("Groq 极速 API", "Groq Fast API"),
  OpenRouter: t("OpenRouter 聚合", "OpenRouter Aggregator"),
  SiliconFlow: t("硅基流动 SiliconFlow", "SiliconFlow"),
  Xiaomi: t("小米 mimo", "Xiaomi mimo"),
  OpenAI: t("OpenAI", "OpenAI"),
  ElevenLabs: t("ElevenLabs TTS", "ElevenLabs TTS"),
  Ollama: t("本地 Ollama", "Local Ollama"),
  Deepgram: t("Deepgram ASR", "Deepgram ASR"),
  Soniox: t("Soniox ASR", "Soniox ASR"),
  "GPT-SoVITS": t("本地 GPT-SoVITS API", "Local GPT-SoVITS API"),
  Doubao: t("火山引擎 豆包", "Volcengine Doubao"),
  Cartesia: t("Cartesia 极速语音", "Cartesia Sonic Voice"),
  Gradium: t("Gradium 实时语音", "Gradium Voice AI"),
  MOSS: t("MOSS-Live 全双工语音 (MOSI)", "MOSS-Live full-duplex voice (MOSI)"),
  Vercel: t("Vercel AI Gateway 实时语音与语音合成", "Vercel AI Gateway Realtime and TTS"),
  PersonaPlex: t("PersonaPlex 语音模型", "PersonaPlex"),
  GLM4Voice: t("智谱 GLM-4-Voice", "Zhipu GLM-4-Voice"),
});

const getLobeProviderKey = (name: string): string => {
  let lower = (name || "").toLowerCase();
  if (lower.startsWith("custom_")) {
    lower = lower.substring(7);
  }
  if (lower.includes("doubao") || lower.includes("bytedance")) return "doubao";
  if (lower.includes("dashscope")) return "qwen";
  if (lower.includes("siliconflow")) return "siliconcloud";
  if (lower === "xiaomi") return "xiaomimimo";
  if (lower === "google") return "google";
  if (lower === "agentplatform" || lower === "vertexai") return "vertexai";
  if (lower === "openai") return "openai";
  if (lower === "anthropic") return "anthropic";
  if (lower === "deepseek") return "deepseek";
  if (lower === "nvidia") return "nvidia";
  if (lower === "groq") return "groq";
  if (lower === "openrouter") return "openrouter";
  if (lower === "zenmux") return "zenmux";
  if (lower === "ollama") return "ollama";
  if (lower === "deepgram") return "deepgram";
  if (lower === "soniox") return "soniox";
  if (lower === "tavus") return "tavus";
  if (lower === "cartesia") return "cartesia";
  if (lower === "gradium") return "gradium";
  if (lower === "vercel") return "vercel";
  return lower;
};

const LocalProviderIcon = ({ provider, size = 18 }: { provider: string; size?: number }) => (
  <span
    className="vsProviderSquircleIcon"
    style={{
      width: size,
      height: size,
      fontSize: Math.round(size * 0.55),
    }}
  >
    {(provider || "").charAt(0).toUpperCase()}
  </span>
);

const renderProviderIcon = (providerName: string): ReactNode => {
  if (!providerName) return null;
  if (providerName.includes("(ACP)")) {
    return <Terminal size={18} />;
  }
  if (providerName === "GPT-SoVITS") {
    return <Brain size={18} />;
  }
  const key = getLobeProviderKey(providerName);
  return <LocalProviderIcon provider={key} size={18} />;
};

export default function ProviderSettingsSection({ settings, footer }: Props) {
  const { t } = useI18n();
  const [modelSearch, setModelSearch] = useState("");
  const [showRawModels, setShowRawModels] = useState(false);
  const [ttsModelSearch, setTtsModelSearch] = useState("");
  const [showRawTtsModels, setShowRawTtsModels] = useState(false);
  const [providerSearch, setProviderSearch] = useState("");

  const [showAddCustomModal, setShowAddCustomModal] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customBaseUrl, setCustomBaseUrl] = useState("");
  const [customApiKey, setCustomApiKey] = useState("");
  const [customUseMaxTokens, setCustomUseMaxTokens] = useState(false);
  const [customHeadersJson, setCustomHeadersJson] = useState("{}");
  const [customModalError, setCustomModalError] = useState("");

  useEffect(() => {
    if (!showAddCustomModal) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowAddCustomModal(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [showAddCustomModal]);

  const providerDisplayNames = useMemo(() => {
    const base = getProviderDisplayNames(t);
    const customList = settings.customProviders || [];
    for (const cp of customList) {
      if (cp && cp.id) {
        base[cp.id] = cp.name;
      }
    }
    return base;
  }, [t, settings.customProviders]);

  const providerOptions = settings.providerOptions || [];
  const availableModels = settings.settingsAvailableModels || [];
  const ttsAvailableModels = settings.settingsTtsAvailableModels || [];
  const isTtsSupported =
    ["DashScope", "MiniMax", "Xiaomi", "OpenAI", "ElevenLabs", "Cartesia", "Soniox"].includes(settings.settingsProvider) ||
    ttsAvailableModels.length > 0;

  const [configuredOnly, setConfiguredOnly] = useState(false);
  function configured(name: string) {
    const keys = settings.settingsData?.api_keys ?? {};
    return Boolean(keys[PROVIDER_API_KEY_FIELD[name]] ||
      settings.customProviders?.some(provider => provider.id === name && provider.apiKey) ||
      (name === "AgentPlatform" && keys.vertex_project_id && keys.vertex_sa_file) ||
      (name === "Doubao" && keys.doubao_access_token) ||
      (name === "Xiaomi" && settings.settingsData?.xiaomi?.api_key) || name === "Ollama");
  }
  const query = providerSearch.trim().toLowerCase();
  const visibleProviders = providerOptions.filter(name =>
    (!configuredOnly || configured(name)) &&
    (name.toLowerCase().includes(query) || providerDisplayNames[name]?.toLowerCase().includes(query))
  );
  return (
    <div className="vsProviderSettingsGrid">
      {/* Middle Column: Providers List */}
      <div className="vsProviderListColumn">
        <div className="vsProviderListHeader">
          <div className="vsProviderListTitleRow">
            <h2 className="vsProviderDirectoryTitle">{t("服务商", "Providers")}</h2>
            <span className="vsProviderCountPill">
              {providerOptions.filter(configured).length}/{providerOptions.length}
            </span>
          </div>
          <div className="vsProviderFilters">
            <button type="button" aria-pressed={!configuredOnly} onClick={() => setConfiguredOnly(false)}>{t("全部", "All")} · {providerOptions.length}</button>
            <button type="button" aria-pressed={configuredOnly} onClick={() => setConfiguredOnly(true)}>{t("已配置", "Configured")} · {providerOptions.filter(configured).length}</button>
          </div>
          <div className="vsProviderSearchBar">
            <Search size={15} className="vsProviderSearchIcon" aria-hidden="true" />
            <input
              type="text"
              value={providerSearch}
              onChange={(e) => setProviderSearch(e.target.value)}
              placeholder={t("搜索供应商...", "Search providers...")}
            />
            {providerSearch && (
              <button
                type="button"
                className="vsProviderSearchClear"
                onClick={() => setProviderSearch("")}
                aria-label={t("清空搜索", "Clear search")}
                title={t("清空搜索", "Clear search")}
              >
                <X size={13} />
              </button>
            )}
          </div>
          <button
            type="button"
            className="vsAddCustomProviderBtn"
            onClick={() => {
              setCustomName("");
              setCustomBaseUrl("");
              setCustomApiKey("");
              setCustomUseMaxTokens(false);
              setCustomHeadersJson("{}");
              setCustomModalError("");
              setShowAddCustomModal(true);
            }}
          >
            <Plus size={15} aria-hidden="true" /> {t("添加自定义服务商", "Add Custom Provider")}
          </button>
        </div>
        <div className="vsProviderSelectGroup custom-scrollbar">
          {!visibleProviders.length && <p className="vsProviderEmptySearch">{t("没有匹配的服务商", "No matching providers")}</p>}
          {visibleProviders.map((providerName) => {
            const isActive = settings.settingsProvider === providerName;
            const hasKey = configured(providerName);
            return (
              <button
                key={providerName}
                aria-pressed={isActive}
                type="button"
                className={`vsProviderSelectorItem ${isActive ? "active" : ""}`}
                onClick={() => settings.onProviderChange(providerName)}
              >
                <div className="vsProviderSelectorMeta">
                  <span className="vsProviderItemIcon">{renderProviderIcon(providerName)}</span>
                  <span className="vsProviderNameText">{providerDisplayNames[providerName] || providerName}</span>
                </div>
                <span className={`vsActiveDot ${hasKey ? "" : "inactive"}`} title={hasKey ? t("已配置", "Configured") : t("未配置", "Not configured")} />
              </button>
            );
          })}
        </div>
      </div>

      {/* Right Column: Config Details + Scoped Footer */}
      <div className="vsProviderConfigPane">
        <div className="vsProviderConfigColumn custom-scrollbar">
        <div className="vsProviderConfigInner">
          <div className="vsProviderConfigHeader">
            <div className="vsProviderConfigTitleRow">
              <span className={`vsProviderConfigHeroIcon ${configured(settings.settingsProvider) ? "configured" : ""}`} aria-hidden="true">
                {renderProviderIcon(settings.settingsProvider)}
              </span>
              <div className="vsProviderConfigTitleBlock">
                <h2 className="vsProviderConfigTitle">
                  {providerDisplayNames[settings.settingsProvider] || settings.settingsProvider}
                  {settings.isCustomProvider && (
                    <span className="vsProviderCustomTag">CUSTOM</span>
                  )}
                </h2>
              </div>
              {configured(settings.settingsProvider)
                ? <span className="vsProviderStatusBadge active"><span className="vsStatusDotInline" />{t("已配置", "Configured")}</span>
                : <span className="vsProviderStatusBadge"><span className="vsStatusDotInline idle" />{t("待配置", "Setup needed")}</span>}
              {settings.isCustomProvider && (
                <button
                  type="button"
                  className="vsDeleteProviderBtn"
                  onClick={() => {
                    if (confirm(t(`确定要删除服务商 "${providerDisplayNames[settings.settingsProvider]}" 吗？`, `Are you sure you want to delete provider "${providerDisplayNames[settings.settingsProvider]}"?`))) {
                      void settings.onDeleteCustomProvider(settings.settingsProvider);
                    }
                  }}
                >
                  <Trash2 size={13} aria-hidden="true" />
                  <span>{t("删除服务商", "Delete Provider")}</span>
                </button>
              )}
            </div>
          </div>

          <div className="vsProviderConfigFields">
            <div className="vsProviderSectionEyebrow">
              <KeyRound size={13} aria-hidden="true" />
              <span>{t("凭证与连接", "Credentials & Connection")}</span>
            </div>
          <label className="vsField">
            <span className="vsFieldLabel">
              {settings.settingsProvider === "Doubao"
                ? t("API Key（火山方舟 · 文字聊天模型）", "API Key (Ark · text chat models)")
                : "API Key"}
            </span>
            <SecretInput
              value={settings.settingsApiKey || ""}
              onChange={settings.onApiKeyChange}
              placeholder={settings.settingsProvider === "Doubao"
                ? t("ark- 开头，仅用于文字聊天；实时语音用下面的 Access Token", "ark- key, text chat only; realtime voice uses the Access Token below")
                : t("输入供应商 API Key", "Enter your API key")}
              section="api_keys"
              secretKey={PROVIDER_API_KEY_FIELD[settings.settingsProvider] || ""}
              customProviderId={settings.isCustomProvider ? settings.settingsProvider : undefined}
            />
          </label>

          {settings.settingsProvider === "Tavus" && (
            <label className="vsField">
              <span className="vsFieldLabel">{t("默认 PAL ID (分身 ID，可选)", "Default PAL ID (Optional)")}</span>
              <input
                className="vsInput"
                value={settings.settingsTavusPalId || ""}
                onChange={(e) => settings.onTavusPalIdChange?.(e.target.value)}
                placeholder={t("留空则在视频分身页面自动列出或手动输入", "Leave empty to list PALs or select in Video PAL page")}
              />
              <span className="vsFieldHint">
                {t(
                  "可选配置。在 platform.tavus.io 创建分身 (PAL)，保存后将作为视频通话的默认分身。",
                  "Optional. Created on platform.tavus.io. When set, used as the default avatar for video calls."
                )}
              </span>
            </label>
          )}

          {settings.settingsProvider !== "Tavus" && (
            <label className="vsField">
              <span className="vsFieldLabel">Base URL ({t("可选", "Optional")})</span>
              <input
                className="vsInput"
                value={settings.settingsApiUrl || ""}
                onChange={(e) => settings.onApiUrlChange(e.target.value)}
                placeholder={t("留空则使用默认地址", "Leave empty to use the default URL")}
              />
              <span className="vsFieldHint">{t("留空则使用该供应商的默认 API 端点", "Leave empty to use the default API endpoint for this provider")}</span>
            </label>
          )}

          {settings.settingsProvider === "Google" && (
            <div className="vsProviderInfoCallout">
              <div><strong>{t("Google AI Studio（个人免费 · 实时语音前沿）", "Google AI Studio (Free Tier · Live Voice)")}</strong></div>
              <div style={{ marginTop: 4 }}>• {t("填入 AI Studio Key（新版通常以 AQ. 开头，旧版以 AIza... 开头），用于实时全双工双向语音通话，享受官方每日免费配额。", "Enter your AI Studio API key (new keys start with AQ., legacy start with AIza...) for realtime bidirectional voice chat with daily free quota.")}</div>
            </div>
          )}

          {settings.settingsProvider === "Vercel" && (
            <div className="vsProviderInfoCallout">
              <div><strong>{t("Vercel AI Gateway 语音合成", "Vercel AI Gateway TTS")}</strong></div>
              <div style={{ marginTop: 4 }}>{t("填写 Vercel API Key 后，在语音合成中选择 Gemini TTS (Vercel 网关)，可使用 Gemini 3.8 Flash TTS 或 Flash Lite TTS。", "Enter your Vercel API key, then choose Gemini TTS (Vercel Gateway) in Text to Speech to use Gemini 3.8 Flash TTS or Flash Lite TTS.")}</div>
            </div>
          )}

          {settings.settingsProvider === "AgentPlatform" && (
            <>
            <label className="vsField">
              <span className="vsFieldLabel">{t("Google Cloud 项目 ID", "Google Cloud project ID")}</span>
              <input className="vsInput" value={settings.settingsCloudProjectId} onChange={(e) => settings.onCloudProjectIdChange(e.target.value)} placeholder="my-cloud-project" />
            </label>
            <label className="vsField">
              <span className="vsFieldLabel">{t("Google Cloud 区域", "Google Cloud region")}</span>
              <input className="vsInput" value={settings.settingsCloudLocation} onChange={(e) => settings.onCloudLocationChange(e.target.value)} placeholder="us-central1" />
            </label>
            <label className="vsField">
              <span className="vsFieldLabel">{t("服务账号 JSON 文件路径（可选）", "Service-account JSON file path (optional)")}</span>
              <input className="vsInput" value={settings.settingsCloudSaFile} onChange={(e) => settings.onCloudSaFileChange(e.target.value)} placeholder="C:\\credentials\\service-account.json" />
              <span className="vsFieldHint">{t("填写后端电脑上的文件路径；留空使用 gcloud auth application-default login 登录的 ADC。", "Use a file path on the backend computer, or leave empty to use ADC from gcloud auth application-default login.")}</span>
            </label>
            <div className="vsProviderInfoCallout">
              <div><strong>{t("Google Agent Platform（企业云专区）", "Google Agent Platform (Enterprise Cloud)")}</strong></div>
              <div style={{ marginTop: 4 }}>{t("Live Avatar 需要 Google Cloud OAuth/ADC 或服务账号，不能使用 AI Studio API Key。区域选择 us-central1、us 或 eu，并启用项目 API、结算和 IAM 权限。选择 gemini-live-1（或 gemini-3.8-live）后，在聊天输入框开启 Live Avatar。自定义人脸需向 Google Cloud 客户团队申请。", "Live Avatar requires Cloud OAuth/ADC or a service account. An AI Studio API key cannot enable it. Use us-central1, us, or eu with project API, billing, and IAM access enabled. Select gemini-live-1 (or gemini-3.8-live), then enable Live Avatar in Chat. Request custom-face access from your Google Cloud account team.")}</div>
              <a href="https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/live-api/configure-live-avatars" target="_blank" rel="noreferrer">{t("Google 官方接入说明", "Google setup documentation")}</a>
            </div>
            </>
          )}

          {settings.settingsProvider === "DashScope" && (
            <label className="vsField">
              <span className="vsFieldLabel">Qwen Realtime WebSocket URL</span>
              <input
                className="vsInput"
                value={settings.settingsRealtimeApiUrl || ""}
                onChange={(e) => settings.onRealtimeApiUrlChange(e.target.value)}
                placeholder="wss://{WorkspaceId}.cn-beijing.maas.aliyuncs.com/api-ws/v1/realtime"
              />
              <span className="vsFieldHint">
                {t(
                  "Qwen 3.5 Omni Realtime 必须使用百炼业务空间的 WebSocket 地址。",
                  "Qwen 3.5 Omni Realtime requires the WebSocket URL for your Model Studio workspace."
                )}{" "}
                <a
                  href="https://help.aliyun.com/zh/model-studio/realtime"
                  target="_blank"
                  rel="noreferrer"
                >
                  {t("查看官方配置说明", "Open the official setup guide")}
                </a>
              </span>
            </label>
          )}

          {settings.settingsProvider === "Doubao" && (
            <>
              <label className="vsField">
                <span className="vsFieldLabel">{t("API Key / Access Token（豆包语音 · 实时语音必填）", "API Key / Access Token (Doubao Voice · required for Realtime)")}</span>
                <SecretInput
                  value={settings.settingsDoubaoAccessToken || ""}
                  onChange={settings.onDoubaoAccessTokenChange}
                  placeholder={t("新版控制台「API Key 管理」的 API Key", "API Key from the new console's API Key management page")}
                  section="api_keys"
                  secretKey="doubao_access_token"
                />
                <span className="vsFieldHint">
                  {t(
                    "实时语音只需新版控制台「API Key 管理」的 API Key（UUID 格式，无需 APP ID）。TTS 语音合成仍需旧版控制台的 Access Token，与下方 APP ID 配对。与上面的文本聊天 Key 是两套体系。",
                    "Realtime voice only needs an API Key from the new console's API Key management page (UUID format, no APP ID). TTS synthesis still requires a legacy-console Access Token paired with the APP ID below. Separate from the text-chat key above."
                  )}
                </span>
              </label>
              <label className="vsField">
                <span className="vsFieldLabel">{t("豆包语音 APP ID（仅 TTS 语音合成需要）", "Doubao Voice APP ID (only needed for TTS)")}</span>
                <SecretInput
                  value={settings.settingsDoubaoAppId || ""}
                  onChange={settings.onDoubaoAppIdChange}
                  placeholder={t("火山引擎「豆包语音」控制台概览页的 APP ID", "APP ID from the Volcengine Doubao Voice console overview page")}
                  section="api_keys"
                  secretKey="doubao_app_id"
                />
                <span className="vsFieldHint">
                  {t(
                    "实时语音无需填写此项。仅 TTS 语音合成需要：与旧版控制台的 Access Token 成对使用（概览页可查）。",
                    "Not needed for realtime voice. Only TTS synthesis needs it, paired with a legacy-console Access Token (see the console overview page)."
                  )}{" "}
                  <a
                    href="https://console.volcengine.com/speech/new/setting/apikeys"
                    target="_blank"
                    rel="noreferrer"
                  >
                    {t("打开新版控制台 API Key 管理", "Open new-console API Key management")}
                  </a>
                </span>
              </label>
              <label className="vsField">
                <span className="vsFieldLabel">{t("融合信息搜索 API Key（可选，开启联网）", "Web Search API Key (optional, enables online search)")}</span>
                <SecretInput
                  value={settings.settingsDoubaoWebsearchKey || ""}
                  onChange={settings.onDoubaoWebsearchKeyChange}
                  placeholder={t("火山引擎「融合信息搜索」服务的 API Key", "API Key of the Volcengine fused web search service")}
                  section="api_keys"
                  secretKey="doubao_websearch_api_key"
                />
                <span className="vsFieldHint">
                  {t(
                    "不填则模型无法联网，天气/新闻等实时问题会凭空编造；填写后自动开启内置联网搜索。",
                    "Without it the model cannot go online and will fabricate answers for weather/news; once filled, built-in web search is enabled automatically."
                  )}
                </span>
              </label>
              <label className="vsField">
                <span className="vsFieldLabel">{t("实时语音 WebSocket URL（可选）", "Realtime WebSocket URL (optional)")}</span>
                <input
                  className="vsInput"
                  value={settings.settingsRealtimeApiUrl || ""}
                  onChange={(e) => settings.onRealtimeApiUrlChange(e.target.value)}
                  placeholder="wss://openspeech.bytedance.com/api/v3/duplex/realtime/dialogue"
                />
                <span className="vsFieldHint">
                  {t("留空则使用豆包端到端实时语音-全双工版本官方地址。", "Leave empty to use the official Doubao full-duplex realtime dialogue endpoint.")}
                </span>
              </label>
            </>
          )}

          {settings.isCustomProvider && (
            <>
              <label className="vsField">
                <span className="vsFieldLabel">{t("使用 max_completion_tokens", "Use max_completion_tokens")}</span>
                <div style={{ display: "flex", alignItems: "center", marginTop: "6px" }}>
                  <input
                    type="checkbox"
                    checked={settings.settingsProviderUseMaxCompletionTokens || false}
                    onChange={(e) => settings.onUseMaxCompletionTokensChange(e.target.checked)}
                    style={{ width: "16px", height: "16px", cursor: "pointer" }}
                  />
                  <span style={{ marginLeft: "8px", fontSize: "12px", color: "#666" }}>
                    {t("针对 o1, o3-mini 等新大模型启用，使用 max_completion_tokens 代替 max_tokens", "Enable for newer models like o1, o3-mini, using max_completion_tokens instead of max_tokens")}
                  </span>
                </div>
              </label>

              <label className="vsField">
                <span className="vsFieldLabel">{t("自定义请求头 (JSON 可选)", "Custom Headers (JSON Optional)")}</span>
                <textarea
                  className="vsInput"
                  style={{ fontFamily: "monospace", minHeight: "60px", fontSize: "13px", padding: "8px" }}
                  value={settings.settingsProviderHeadersJson || "{}"}
                  onChange={(e) => settings.onHeadersJsonChange(e.target.value)}
                  placeholder='{ "User-Agent": "my-client/1.0" }'
                />
              </label>
            </>
          )}

        </div>

        {((settings.settingsProvider !== "Deepgram" && settings.settingsProvider !== "OpenAI" && settings.settingsProvider !== "Tavus" && settings.settingsProvider !== "Soniox") || isTtsSupported) && (
          <div className="vsProviderConfigFields vsProviderDefaultModelsCard">
            <div className="vsProviderSectionEyebrow">
              <Sparkles size={13} aria-hidden="true" />
              <span>{t("默认模型", "Default Models")}</span>
            </div>
            <div className="vsProviderDefaultModelsGrid">
              {settings.settingsProvider !== "Deepgram" && settings.settingsProvider !== "OpenAI" && settings.settingsProvider !== "Tavus" && settings.settingsProvider !== "Soniox" && (
                <label className="vsField">
                  <span className="vsFieldLabel">{t("默认主模型", "Default Model")}</span>
                  <select
                    className="vsSelect"
                    value={settings.settingsDefaultModel || ""}
                    onChange={(e) => settings.onDefaultModelChange(e.target.value)}
                    disabled={settings.settingsBusy || settings.settingsSaving}
                  >
                    <option value="">{t("-- 请选择 --", "-- Select --")}</option>
                    {availableModels.map((modelId) => (
                      <option key={modelId} value={modelId}>
                        {modelId}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              {isTtsSupported && (
                <label className="vsField">
                  <span className="vsFieldLabel">{t("默认 TTS 语音模型", "Default TTS Model")}</span>
                  {ttsAvailableModels.length > 0 ? (
                    <select
                      className="vsSelect"
                      value={settings.settingsTtsDefaultModel || ""}
                      onChange={(e) => settings.onTtsDefaultModelChange?.(e.target.value)}
                      disabled={settings.settingsBusy || settings.settingsSaving}
                    >
                      <option value="">{t("-- 请选择或使用默认 --", "-- Select or use default --")}</option>
                      {ttsAvailableModels.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <input
                      className="vsInput"
                      value={settings.settingsTtsDefaultModel || ""}
                      onChange={(e) => settings.onTtsDefaultModelChange?.(e.target.value)}
                      placeholder={t("输入或选择 TTS 模型 ID", "Enter or select TTS model ID")}
                    />
                  )}
                  <span className="vsFieldHint">
                    {t(
                      "用于语音中心合成的标准 TTS 模型 (例如 sonic-preview, qwen-audio-3.0-tts-flash, speech-02-hd, tts-1-hd 等)",
                      "Model used for Voice Center synthesis (e.g. sonic-preview, qwen-audio-3.0-tts-flash, speech-02-hd, tts-1-hd, etc.)"
                    )}
                  </span>
                </label>
              )}
            </div>
          </div>
        )}

        {/* Model Management Section */}
        {settings.settingsProvider === "Tavus" ? (
          <div className="vsProviderModelSection">
            <div className="vsSettingsNotice ok">
              {t(
                "Tavus 是实时视频分身对话引擎 (Conversational Video Interface)，支持与数字人进行低延迟双向音视频通话。配置 API Key 后，可在左侧导航栏的「视频分身 (Video PAL)」页面直接开启实时视频对话。",
                "Tavus provides real-time Conversational Video Interface (CVI) for interactive video avatars. After configuring your API Key, head to the \"Video PAL\" page in the sidebar to start a real-time video conversation."
              )}
            </div>
          </div>
        ) : settings.settingsProvider === "Deepgram" || settings.settingsProvider === "OpenAI" || settings.settingsProvider === "Soniox" ? (
          <div className="vsProviderModelSection">
            <div className="vsSettingsNotice ok">
              {settings.settingsProvider === "Soniox"
                ? t("Soniox 支持高精度多语言语音识别 (ASR，stt-async-v5) 与超低延迟语音合成 (TTS，tts-rt-v2)。配置 API Key 后，可在转录中心与语音中心直接调用。", "Soniox provides high-accuracy multilingual ASR (stt-async-v5) and ultra-low-latency TTS (tts-rt-v2). Once configured, use it directly in Transcription and Voice Center.")
                : settings.settingsProvider === "Deepgram"
                ? t("Deepgram 用于语音识别 (ASR)，使用 nova-3 模型，支持精确单词级时间戳。", "Deepgram is used for speech recognition (ASR) with the nova-3 model, supporting precise word-level timestamps.")
                : t("OpenAI 用于语音识别 (ASR)，使用 Whisper 模型。", "OpenAI is used for speech recognition (ASR) with the Whisper model.")}
            </div>
          </div>
        ) : (
          <div className="vsProviderModelSection">
            {/* LLM / Chat Models Section */}
            <div className="vsModelCardSection">
              <div className="vsModelManagerHeader">
                <div className="vsModelManagerTitleGroup">
                  <span className="vsModelSectionIcon" aria-hidden="true">
                    <MessageSquare size={15} />
                  </span>
                  <h3 className="vsCardSubTitle">
                    {t("对话 / 大语言模型", "LLM Models")}
                  </h3>
                  <span className="vsModelCountBadge">
                    {t(
                      `已启用 ${(settings.settingsEnabledModels || []).length} / ${availableModels.length}`,
                      `${(settings.settingsEnabledModels || []).length} / ${availableModels.length} enabled`
                    )}
                  </span>
                </div>
                <div className="vsModelManagerToolbar">
                  <div className="vsModelSearchWrap">
                    <Search size={13} className="vsModelSearchIcon" aria-hidden="true" />
                    <input
                      type="text"
                      className="vsModelFilterInput"
                      value={modelSearch}
                      onChange={(e) => setModelSearch(e.target.value)}
                      placeholder={t("筛选对话模型...", "Filter LLM models...")}
                    />
                  </div>
                  {availableModels.length > 0 && (
                    <div className="vsModelQuickActions">
                      <button
                        type="button"
                        className="vsModelActionBtn"
                        onClick={() => settings.onEnableAllModels()}
                        title={t("启用当前所有可用对话模型", "Enable all available LLM models")}
                      >
                        {t("全选", "All")}
                      </button>
                      <button
                        type="button"
                        className="vsModelActionBtn"
                        onClick={() => settings.onDisableAllModels()}
                        title={t("取消启用所有对话模型", "Disable all LLM models")}
                      >
                        {t("清空", "Clear")}
                      </button>
                    </div>
                  )}
                  <button
                    type="button"
                    className="vsModelActionBtn vsModelFetchBtn"
                    onClick={() => void settings.onFetchModels()}
                    disabled={settings.settingsFetchingModels || settings.settingsBusy}
                  >
                    <RefreshCw size={13} className={settings.settingsFetchingModels ? "spinner" : ""} aria-hidden="true" />
                    <span>{settings.settingsFetchingModels ? t("拉取中...", "Fetching...") : t("自动获取", "Auto Fetch")}</span>
                  </button>
                </div>
              </div>

              <div className="vsModelListContainer custom-scrollbar">
                {availableModels
                  .filter(m => !modelSearch.trim() || m.toLowerCase().includes(modelSearch.toLowerCase()))
                  .map((modelId) => {
                    const isEnabled = (settings.settingsEnabledModels || []).includes(modelId);
                    const isDefault = settings.settingsDefaultModel === modelId;
                    return (
                      <label key={modelId} className={`vsModelListItem ${isEnabled ? "enabled" : ""} ${isDefault ? "is-default" : ""}`}>
                        <span className="vsModelListItemMeta">
                          <span className="vsModelListItemName" title={modelId}>{modelId}</span>
                          {isDefault && (
                            <span className="vsModelListItemTag default">{t("默认", "Default")}</span>
                          )}
                        </span>
                        <input
                          type="checkbox"
                          className="vsSwitch vsSwitchCompact"
                          checked={isEnabled}
                          onChange={() => settings.onToggleModelEnabled(modelId)}
                        />
                      </label>
                    );
                  })}
                {availableModels.length === 0 && (
                  <div className="vsModelListEmpty">
                    {t("暂无对话模型。点击“自动获取”或手动输入添加。", "No LLM models configured. Click Auto Fetch or enter manually.")}
                  </div>
                )}
              </div>

              <button
                type="button"
                className="vsRawModelsToggle"
                onClick={() => setShowRawModels(v => !v)}
              >
                {showRawModels ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                <span>
                  {showRawModels
                    ? t("收起手动编辑", "Hide raw editor")
                    : t("手动编辑可用模型（高级）", "Edit raw models (advanced)")}
                </span>
              </button>
              {showRawModels && (
                <div className="vsRawModelsEditorWrap">
                  <textarea
                    className="vsTextarea"
                    rows={4}
                    value={settings.settingsAvailableModelsText || ""}
                    onChange={(e) => settings.onAvailableModelsChange(e.target.value)}
                    placeholder={"model-a\nmodel-b"}
                  />
                </div>
              )}
            </div>

            {/* TTS Models Management (when supported or present) */}
            {isTtsSupported && (
              <div className="vsModelCardSection vsModelCardSectionDivider">
                <div className="vsModelManagerHeader">
                  <div className="vsModelManagerTitleGroup">
                    <span className="vsModelSectionIcon" aria-hidden="true">
                      <Volume2 size={15} />
                    </span>
                    <h3 className="vsCardSubTitle">
                      {t("TTS 语音合成模型", "TTS Models")}
                    </h3>
                    <span className="vsModelCountBadge">
                      {t(
                        `已启用 ${(settings.settingsTtsEnabledModels || []).length} / ${ttsAvailableModels.length}`,
                        `${(settings.settingsTtsEnabledModels || []).length} / ${ttsAvailableModels.length} enabled`
                      )}
                    </span>
                  </div>
                  <div className="vsModelManagerToolbar">
                    <div className="vsModelSearchWrap">
                      <Search size={13} className="vsModelSearchIcon" aria-hidden="true" />
                      <input
                        type="text"
                        className="vsModelFilterInput"
                        value={ttsModelSearch}
                        onChange={(e) => setTtsModelSearch(e.target.value)}
                        placeholder={t("筛选 TTS 模型...", "Filter TTS models...")}
                      />
                    </div>
                    {ttsAvailableModels.length > 0 && (
                      <div className="vsModelQuickActions">
                        <button
                          type="button"
                          className="vsModelActionBtn"
                          onClick={() => settings.onEnableAllTtsModels?.()}
                          title={t("启用当前所有可用 TTS 语音模型", "Enable all available TTS models")}
                        >
                          {t("全选", "All")}
                        </button>
                        <button
                          type="button"
                          className="vsModelActionBtn"
                          onClick={() => settings.onDisableAllTtsModels?.()}
                          title={t("取消启用所有 TTS 语音模型", "Disable all TTS models")}
                        >
                          {t("清空", "Clear")}
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                <div className="vsModelListContainer custom-scrollbar">
                  {ttsAvailableModels
                    .filter(m => !ttsModelSearch.trim() || m.toLowerCase().includes(ttsModelSearch.toLowerCase()))
                    .map((modelId) => {
                      const isEnabled = (settings.settingsTtsEnabledModels || []).includes(modelId);
                      const isDefault = settings.settingsTtsDefaultModel === modelId;
                      return (
                        <label key={modelId} className={`vsModelListItem ${isEnabled ? "enabled" : ""} ${isDefault ? "is-default" : ""}`}>
                          <span className="vsModelListItemMeta">
                            <span className="vsModelListItemName" title={modelId}>{modelId}</span>
                            {isDefault && (
                              <span className="vsModelListItemTag default">{t("默认", "Default")}</span>
                            )}
                          </span>
                          <input
                            type="checkbox"
                            className="vsSwitch vsSwitchCompact"
                            checked={isEnabled}
                            onChange={() => settings.onToggleTtsModelEnabled?.(modelId)}
                          />
                        </label>
                      );
                    })}
                  {ttsAvailableModels.length === 0 && (
                    <div className="vsModelListEmpty">
                      {t("暂无 TTS 语音模型。点击上方“自动获取”或手动输入添加。", "No TTS models configured. Click Auto Fetch or enter manually.")}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="vsRawModelsToggle"
                  onClick={() => setShowRawTtsModels(v => !v)}
                >
                  {showRawTtsModels ? <ChevronDown size={14} aria-hidden="true" /> : <ChevronRight size={14} aria-hidden="true" />}
                  <span>
                    {showRawTtsModels
                      ? t("收起手动编辑", "Hide raw editor")
                      : t("手动编辑可用 TTS 模型（高级）", "Edit raw TTS models (advanced)")}
                  </span>
                </button>
                {showRawTtsModels && (
                  <div className="vsRawModelsEditorWrap">
                    <textarea
                      className="vsTextarea"
                      rows={3}
                      value={settings.settingsTtsAvailableModelsText || ""}
                      onChange={(e) => settings.onTtsAvailableModelsChange?.(e.target.value)}
                      placeholder={"sonic-preview\nsonic-3.5\nsonic-3"}
                    />
                  </div>
                )}
              </div>
            )}
          </div>
        )}
        </div>
        </div>
        {footer}
      </div>

      {/* Modal: Add Custom Provider */}
      {showAddCustomModal &&
        createPortal(
          <div
            className="vsModalOverlay"
            role="dialog"
            aria-modal="true"
            aria-labelledby="vs-custom-provider-modal-title"
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setShowAddCustomModal(false);
              }
            }}
          >
            <div className="vsModalCard" onClick={(e) => e.stopPropagation()}>
              <div className="vsModalHeader">
                <h3 id="vs-custom-provider-modal-title" className="vsModalTitle">
                  {t("添加自定义 OpenAI 兼容服务商", "Add Custom OpenAI-Compatible Provider")}
                </h3>
                <button
                  type="button"
                  className="vsModalCloseBtn"
                  onClick={() => setShowAddCustomModal(false)}
                  aria-label={t("关闭", "Close")}
                >
                  <X size={18} />
                </button>
              </div>

              {customModalError && (
                <div className="vsSettingsNotice warning" style={{ marginBottom: "12px" }}>
                  {customModalError}
                </div>
              )}

              <div className="vsFormRow" style={{ flexDirection: "column", gap: "12px" }}>
                <label className="vsField">
                  <span className="vsFieldLabel">{t("服务商名称 (英文/中文)", "Provider Name")}</span>
                  <input
                    className="vsInput"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder={t("例如: MyLocalOllama", "e.g. MyLocalOllama")}
                    autoFocus
                  />
                </label>
                <label className="vsField">
                  <span className="vsFieldLabel">Base URL</span>
                  <input
                    className="vsInput"
                    value={customBaseUrl}
                    onChange={(e) => setCustomBaseUrl(e.target.value)}
                    placeholder="https://api.example.com/v1"
                  />
                </label>
                <label className="vsField">
                  <span className="vsFieldLabel">API Key</span>
                  <input
                    className="vsInput"
                    type="password"
                    value={customApiKey}
                    onChange={(e) => setCustomApiKey(e.target.value)}
                    placeholder={t("输入 API Key (若无需可留空)", "API Key (optional)")}
                  />
                </label>
                <label className="vsField" style={{ flexDirection: "row", alignItems: "center", gap: "8px", cursor: "pointer" }}>
                  <input
                    type="checkbox"
                    checked={customUseMaxTokens}
                    onChange={(e) => setCustomUseMaxTokens(e.target.checked)}
                    style={{ width: "16px", height: "16px", cursor: "pointer" }}
                  />
                  <span className="vsFieldLabel" style={{ margin: 0, fontWeight: 500, fontSize: "13px" }}>
                    {t("针对 o1, o3-mini 等新模型开启 (使用 max_completion_tokens)", "Enable for o1, o3-mini etc. (use max_completion_tokens)")}
                  </span>
                </label>
                <label className="vsField">
                  <span className="vsFieldLabel">{t("自定义请求头 (JSON)", "Custom Headers (JSON)")}</span>
                  <textarea
                    className="vsInput"
                    style={{ fontFamily: "monospace", minHeight: "50px", fontSize: "12px" }}
                    value={customHeadersJson}
                    onChange={(e) => setCustomHeadersJson(e.target.value)}
                    placeholder='{"User-Agent": "CustomApp/1.0"}'
                  />
                </label>
              </div>

              <div className="vsModalActions">
                <button
                  type="button"
                  className="vsBtnSecondary"
                  onClick={() => setShowAddCustomModal(false)}
                >
                  {t("取消", "Cancel")}
                </button>
                <button
                  type="button"
                  className="vsBtnPrimary"
                  onClick={() => {
                    if (!customName.trim()) {
                      setCustomModalError(t("请输入服务商名称", "Please enter a provider name"));
                      return;
                    }
                    if (!customBaseUrl.trim()) {
                      setCustomModalError(t("请输入 Base URL", "Please enter Base URL"));
                      return;
                    }
                    try {
                      JSON.parse(customHeadersJson);
                    } catch {
                      setCustomModalError(t("请求头 JSON 格式无效", "Invalid Headers JSON format"));
                      return;
                    }

                    void settings.onAddCustomProvider(
                      customName.trim(),
                      customBaseUrl.trim(),
                      customApiKey.trim(),
                      customUseMaxTokens,
                      customHeadersJson.trim()
                    );
                    setShowAddCustomModal(false);
                  }}
                >
                  {t("确认添加", "Confirm Add")}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
