import { useEffect, useMemo, useRef, useState } from "react";
import { saveHostedPrefs } from "../api";
import { PREFS_KEY, putCached } from "../hostedCache";
import { HOSTED_MODEL_LABELS, HOSTED_PROVIDER_LABELS, IS_HOSTED_BUILD, hostedBillingNote, isHostedModelSold } from "../hosted";
import { createPortal } from "react-dom";
import { Layers2 } from "lucide-react";
import type { UseVoiceChatResult } from "../hooks/useVoiceChat";
import { buildModelChoiceValue, formatModelHint, isVoiceRealtimeModel, type UseChatResult } from "../hooks/useChat";
import {
  supportsLiveAvatar,
  DASHSCOPE_PROVIDER,
  DEFAULT_TAVUS_MODEL,
  GLM4VOICE_PROVIDER,
  PERSONAPLEX_PROVIDER,
  TAVUS_PROVIDER,
  formatVoiceChatSecondaryLabel,
  getProviderBadge,
  getProviderDisplayName,
  getProviderSortOrder,
  isLiveTranslateModel as isLiveTranslateModelHelper,
} from "../hooks/useVoiceChatHelpers";
import { useLocalVoiceStatus } from "../hooks/useLocalVoiceStatus";
import { useFlyoutViewportFit, useProviderFlyoutTop } from "../hooks/useProviderFlyoutTop";
import { traceSelection } from "../hooks/voiceSelectionTrace";
import LiveAvatarSettings from "./LiveAvatarSettings";
import { GEMINI_LIVE_ACCENTS, formatAvatarCallLabel, supportsRealtimeAccent } from "../utils/geminiLivePreferences";
import { COACH_LEVELS, COACH_TARGET_LANGUAGES, TUTOR_SCENARIOS } from "../utils/speakingCoach";
import type { CoachLevel, TutorScenario } from "../api";

type Translator = (zh: string, en: string) => string;

type Props = {
  voiceChat: UseVoiceChatResult;
  chat?: UseChatResult;
  t: Translator;
  disabled?: boolean;
  onOpenSettings?: () => void;
  onOpenPal?: () => void;
};

type ModelChoiceItem = {
  model: string;
  value: string;
  isRealtime: boolean;
  avatar?: boolean;
};

type ProviderGroup = {
  provider: string;
  models: ModelChoiceItem[];
};

export default function VoiceCallSettingsPopover({ voiceChat, chat, t, disabled = false, onOpenSettings, onOpenPal }: Props) {
  const [open, setOpen] = useState(false);
  const [configureAvatar, setConfigureAvatar] = useState(false);
  const [openUpward, setOpenUpward] = useState(true);
  // "row": provider list, models and options side by side, left to right.
  // "stacked": too narrow for three columns, so the options open over the
  // models (on click) with a back button.
  const [cascadeLayout, setCascadeLayout] = useState<"row" | "stacked">("row");
  const [panelMaxHeight, setPanelMaxHeight] = useState(480);
  const [panelPosition, setPanelPosition] = useState({ left: 0, top: 0, bottom: 0 });

  // Level 1: Selected / Hovered Provider ("" = fallback to active provider)
  const [activeProvider, setActiveProvider] = useState<string>("");
  // Level 2 -> Level 3 Flyout Category: "voice" | "translation" | ""
  const [activeCategory, setActiveCategory] = useState<"voice" | "translation" | "">("");
  // Level 2: Hovered Model ("" = fallback to active model)
  const [hoveredModel, setHoveredModel] = useState<string>("");
  const [hoveredAvatar, setHoveredAvatar] = useState<boolean | undefined>();

  const rootRef = useRef<HTMLDivElement>(null);

  // Local provider (PersonaPlex / GLM-4-Voice) runtime status; only polled
  // while the popover is open so idle sessions don't hit the endpoint.
  const localVoice = useLocalVoiceStatus(open);

  const localStatusBadge = (provider: string): { label: string; cls: string } | null => {
    if (provider !== PERSONAPLEX_PROVIDER && provider !== GLM4VOICE_PROVIDER) return null;
    // Status endpoint unreachable (older backend) → show no badge rather
    // than a wrong "未安装" while a manually started server is running.
    if (!localVoice.loaded) return null;
    const state = localVoice.providers[provider];
    if (!state) {
      return { label: t("⬇ 未安装", "⬇ Not set up"), cls: "local-missing" };
    }
    switch (state.phase) {
      case "running":
        return { label: t("● 运行中", "● Running"), cls: "local-running" };
      case "installing":
        return {
          label: t(`⏳ 安装中 ${state.setupJob?.percent ?? 0}%`, `⏳ Installing ${state.setupJob?.percent ?? 0}%`),
          cls: "local-installing",
        };
      case "starting":
        return { label: t("⏳ 启动中", "⏳ Starting"), cls: "local-installing" };
      case "installed":
        return { label: t("▶ 待启动", "▶ Ready to start"), cls: "local-ready" };
      default:
        return { label: t("⬇ 未安装", "⬇ Not set up"), cls: "local-missing" };
    }
  };

  // Build unified provider groups (merging catalog choices and realtime choices)
  const providerGroups = useMemo<ProviderGroup[]>(() => {
    const map = new Map<string, Map<string, ModelChoiceItem>>();

    // 1. Include all realtime choices from voiceChat
    for (const group of voiceChat.voiceChatRealtimeChoicesByProvider) {
      if (!map.has(group.provider)) {
        map.set(group.provider, new Map());
      }
      const providerMap = map.get(group.provider)!;
      for (const m of group.models) {
        providerMap.set(m, {
          model: m,
          value: buildModelChoiceValue(group.provider, m),
          isRealtime: true,
        });
      }
    }

    // 2. Merge any realtime chatModelChoices (if available)
    if (chat && chat.chatModelChoices.length > 0) {
      for (const choice of chat.chatModelChoices) {
        if (!isVoiceRealtimeModel(choice.provider, choice.model)) {
          continue;
        }
        if (!map.has(choice.provider)) {
          map.set(choice.provider, new Map());
        }
        const providerMap = map.get(choice.provider)!;
        if (!providerMap.has(choice.model)) {
          providerMap.set(choice.model, {
            model: choice.model,
            value: choice.value,
            isRealtime: true,
          });
        }
      }
    }

    return Array.from(map.entries())
      .map(([provider, modelMap]) => {
        let models: ModelChoiceItem[] = provider === TAVUS_PROVIDER
          ? [{ model: DEFAULT_TAVUS_MODEL, value: buildModelChoiceValue(provider, DEFAULT_TAVUS_MODEL), isRealtime: true }]
          : Array.from(modelMap.values()).filter((item) => item.model !== "gemini-3.8-live-avatar");
        // Deduplicate dated snapshot models when the unversioned alias exists
        // (e.g. qwen3.5-omni-plus-realtime vs qwen3.5-omni-plus-realtime-2026-03-15).
        // Generic over every omni realtime family — keying this on
        // DEFAULT_DASHSCOPE_MODEL breaks the moment the shipped default changes.
        if (provider === DASHSCOPE_PROVIDER) {
          const currentSelected = voiceChat.voiceChatModel || chat?.chatModel;
          const datedPattern = /^(qwen3\.(?:5|8)-omni-(?:plus|flash)-realtime)-\d{4}-\d{2}-\d{2}$/;
          const hidden = new Set<string>();
          for (const m of models) {
            const match = datedPattern.exec(m.model);
            if (!match) continue;
            const base = match[1];
            if (!models.some((other) => other.model === base)) continue;
            // Keep whichever one is currently selected, hide the other.
            hidden.add(currentSelected === m.model ? base : m.model);
          }
          if (hidden.size > 0) {
            models = models.filter((m) => !hidden.has(m.model));
          }
        }
        if (IS_HOSTED_BUILD) {
          // The built-in catalog lists every model; the server refuses unsold ones.
          models = models.filter((item) => isHostedModelSold(item.model));
        }
        const avatarBaseModel =
          models.find((item) => item.model.split("/").pop() === "gemini-live-1" && supportsLiveAvatar(provider, item.model))?.model ??
          models.find((item) => item.model.split("/").pop() === "gemini-4-live" && supportsLiveAvatar(provider, item.model))?.model ??
          models.find((item) => supportsLiveAvatar(provider, item.model))?.model;
        models = models.flatMap((item) => item.model === avatarBaseModel
          ? [item, { ...item, value: `${item.value}\u001favatar`, avatar: true }]
          : [item]);
        return {
          provider,
          models,
        };
      })
      .filter((group) => group.models.length > 0)
      .sort((a, b) => getProviderSortOrder(a.provider) - getProviderSortOrder(b.provider));
  }, [chat?.chatModelChoices, voiceChat.voiceChatRealtimeChoicesByProvider, voiceChat.voiceChatModel, chat?.chatModel]);

  const committedProvider = voiceChat.voiceChatProvider || chat?.chatProvider || providerGroups[0]?.provider || "";
  const committedModel = voiceChat.voiceChatModel || chat?.chatModel || "";
  const coachConfig = voiceChat.voiceChatCoachConfig;
  const coachOn = coachConfig.tutor && voiceChat.voiceChatCoachSupported;

  const candidateProvider = open
    ? (activeProvider ||
      (voiceChat.voiceChatProvider && providerGroups.some((g) => g.provider === voiceChat.voiceChatProvider)
        ? voiceChat.voiceChatProvider
        : chat?.chatProvider && providerGroups.some((g) => g.provider === chat.chatProvider)
          ? chat.chatProvider
          : providerGroups[0]?.provider || ""))
    : committedProvider;
  const currentProviderName = candidateProvider;
  const currentProviderGroup = providerGroups.find((g) => g.provider === currentProviderName) || providerGroups[0];

  // The Level-2 flyout aligns with the row of the browsed provider (falling back
  // to the current provider when nothing is hovered).
  const { panelRef, onRowRef, flyoutTop, scrollToRow } = useProviderFlyoutTop(open, activeProvider || currentProviderName);
  const modelFlyoutRef = useFlyoutViewportFit(panelRef, flyoutTop);
  const optionsFlyoutRef = useFlyoutViewportFit(panelRef, flyoutTop);

  // Model being browsed for the browsed provider: when popover is closed, strictly
  // reflect the committed model so the summary button cannot show a false selection.
  const currentModelName = useMemo(() => {
    if (!open) {
      return committedModel;
    }
    if (hoveredModel) return hoveredModel;
    if (
      currentProviderName === voiceChat.voiceChatProvider &&
      voiceChat.voiceChatModel &&
      currentProviderGroup?.models.some((m) => m.model === voiceChat.voiceChatModel)
    ) {
      return voiceChat.voiceChatModel;
    }
    if (
      chat &&
      currentProviderName === chat.chatProvider &&
      chat.chatModel &&
      isVoiceRealtimeModel(chat.chatProvider, chat.chatModel) &&
      currentProviderGroup?.models.some((m) => m.model === chat.chatModel)
    ) {
      return chat.chatModel;
    }
    return currentProviderGroup?.models[0]?.model || "";
  }, [open, committedModel, hoveredModel, currentProviderName, chat?.chatProvider, chat?.chatModel, voiceChat.voiceChatProvider, voiceChat.voiceChatModel, currentProviderGroup]);
  const isCurrentModelRealtime = isVoiceRealtimeModel(currentProviderName, currentModelName);

  // Realtime model whose voices the Level-3 list previews while the user browses
  // the cascade; empty when the browsed provider has no realtime models.
  const previewModel = useMemo(() => {
    if (currentModelName && isVoiceRealtimeModel(currentProviderName, currentModelName)) {
      return currentModelName;
    }
    const rt = currentProviderGroup?.models.find((m) => m.isRealtime);
    return rt?.model || "";
  }, [currentModelName, currentProviderGroup, currentProviderName]);

  const previewVoiceOptions = useMemo(
    () => voiceChat.voiceChatVoiceOptionsFor(currentProviderName, previewModel),
    [voiceChat.voiceChatVoiceOptionsFor, currentProviderName, previewModel]
  );

  const isLiveTranslateModel =
    isLiveTranslateModelHelper(currentProviderName, currentModelName) ||
    (currentModelName === voiceChat.voiceChatModel && voiceChat.voiceChatLiveTranslate);
  const isDashScopeLiveTranslate = currentProviderName === DASHSCOPE_PROVIDER && isLiveTranslateModel;
  // The 同传与复刻 (translation & voice-clone) category is a DashScope LiveTranslate
  // feature only. It must NOT appear for omni / audio voice models, plain chat models,
  // or any Google model (Google live-translate included).
  const canShowTranslationCategory = isDashScopeLiveTranslate;
  const canShowVoiceCategory = Boolean(previewModel);

  function commitProviderModel(provider: string, model: string, avatar?: boolean) {
    traceSelection("popoverPick", `${provider}/${model}`);
    if (chat) {
      chat.onModelChoiceChange(buildModelChoiceValue(provider, model));
    }
    if (provider !== voiceChat.voiceChatProvider) {
      voiceChat.onProviderChange(provider);
      // Immediately reset to the new provider's default voice to prevent stale crossover
      const defaultVoice = voiceChat.voiceChatVoiceOptionsFor(provider, model)[0]?.value;
      if (defaultVoice) {
        voiceChat.onVoiceChange(defaultVoice);
      }
    }
    if (isVoiceRealtimeModel(provider, model)) {
      voiceChat.onModelChange(model);
    }
    if (avatar !== undefined) {
      voiceChat.onAvatarEnabledChange(avatar && supportsLiveAvatar(provider, model));
    }
  }

  function commitCurrentTranslateModel() {
    if (currentProviderName && currentModelName) {
      commitProviderModel(currentProviderName, currentModelName);
    }
  }

  function handleModelSelect(provider: string, model: string, avatar = false) {
    if (provider === TAVUS_PROVIDER) {
      closePopover();
      onOpenPal?.();
      return;
    }
    setHoveredModel(model);
    commitProviderModel(provider, model, avatar);
    if (supportsLiveAvatar(provider, model)) {
      if (avatar) {
        setConfigureAvatar(true);
      } else {
        closePopover();
      }
      return;
    }

    const isRealtimeChoice = isVoiceRealtimeModel(provider, model);
    const isTranslateChoice = isLiveTranslateModelHelper(provider, model);

    if (isTranslateChoice) {
      // Auto-navigate to translation category in Level 3 for live-translate models
      setActiveProvider(provider);
      setActiveCategory("translation");
    } else if (isRealtimeChoice) {
      // Auto-navigate to voice category in Level 3 for voice models
      setActiveProvider(provider);
      setActiveCategory("voice");
    } else {
      // Standard text model choice: close popover
      closePopover();
    }
  }

  function closePopover() {
    setOpen(false);
    setConfigureAvatar(false);
    setActiveProvider("");
    setActiveCategory("");
    setHoveredModel("");
    setHoveredAvatar(undefined);
  }

  function handleToggle() {
    if (!open && rootRef.current) {
      updatePanelPosition();

      // Clear active states on open so user starts cleanly at Level 1 / Level 2
      setActiveProvider("");
      setActiveCategory("");
      setHoveredModel("");
      setHoveredAvatar(undefined);
      setConfigureAvatar(voiceChat.voiceChatLiveAvatar);
      setOpen(true);
    } else {
      closePopover();
    }
  }

  // A settings portal belongs to the conversation that opened it. History
  // replacement (or sending a message) must not leave it over another chat.
  useEffect(() => {
    closePopover();
  }, [chat?.chatMessages, voiceChat.voiceChatMessages]);

  function updatePanelPosition() {
    const root = rootRef.current;
    if (!root) return;
    const rect = root.getBoundingClientRect();
    // The empty chat composer lives inside a scrolling chat body. Its top edge
    // clips the old in-tree menu, even when the menu fits in the viewport.
    const chatArea = root.closest(".vsChatBody, .vsChatOuterLayout");
    const visibleTop = Math.max(0, chatArea?.getBoundingClientRect().top ?? 0);
    const gap = 8;
    const margin = 16;
    const spaceAbove = Math.max(0, rect.top - gap - visibleTop - margin);
    const spaceBelow = Math.max(0, window.innerHeight - rect.bottom - gap - margin);
    const upward = spaceAbove >= spaceBelow;
    const panelWidth = Math.min(configureAvatar ? 360 : 216, window.innerWidth - margin * 2);
    // The flyouts always read left to right: 280px models, then 328px options
    // (+6px gaps). Slide the whole menu left when that keeps them on screen.
    const modelsWidth = 286;
    const optionsWidth = 334;
    const rowFits = window.innerWidth - margin * 2 >= panelWidth + modelsWidth + optionsWidth;
    const flyoutsWidth = configureAvatar ? 0 : rowFits ? modelsWidth + optionsWidth : optionsWidth;
    const panelLeft = Math.max(margin, Math.min(rect.left, window.innerWidth - margin - panelWidth - flyoutsWidth));
    setOpenUpward(upward);
    setCascadeLayout(rowFits ? "row" : "stacked");
    setPanelMaxHeight(Math.min(520, upward ? spaceAbove : spaceBelow));
    setPanelPosition({
      left: panelLeft,
      top: rect.bottom + gap,
      bottom: window.innerHeight - rect.top + gap,
    });
  }

  useEffect(() => {
    if (!open) return;
    updatePanelPosition();
    window.addEventListener("resize", updatePanelPosition);
    window.addEventListener("scroll", updatePanelPosition, true);
    return () => {
      window.removeEventListener("resize", updatePanelPosition);
      window.removeEventListener("scroll", updatePanelPosition, true);
    };
  }, [open, configureAvatar]);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node) && !panelRef.current?.contains(event.target as Node)) {
        closePopover();
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        closePopover();
        rootRef.current?.querySelector<HTMLButtonElement>(".vsVoiceSettingsSummary")?.focus({ preventScroll: true });
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // When opened, ensure Level 1 scroll container has the active provider visible
    // and Level 2 flyout scrollTop is reset to 0 so no items are clipped.
    scrollToRow(activeProvider || currentProviderName);
    const panel = panelRef.current;
    if (panel) {
      const flyout = panel.querySelector(".vsModelFlyout") as HTMLElement | null;
      if (flyout) {
        flyout.scrollTop = 0;
      }
    }
  }, [open, scrollToRow, activeProvider, currentProviderName, panelRef]);

  useEffect(() => {
    if (!open) return;
    panelRef.current?.querySelector<HTMLElement>(configureAvatar ? "select" : ".vsVoiceSettingsProviderRow.selected, .vsVoiceSettingsProviderRow")?.focus({ preventScroll: true });
  }, [open, configureAvatar, panelRef]);

  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    if (panel) {
      const flyout = panel.querySelector(".vsModelFlyout") as HTMLElement | null;
      if (flyout) {
        flyout.scrollTop = 0;
      }
    }
  }, [open, activeProvider, panelRef]);

  const currentLiveTranslate =
    isLiveTranslateModelHelper(currentProviderName, currentModelName) ||
    (currentProviderName === voiceChat.voiceChatProvider &&
      currentModelName === voiceChat.voiceChatModel &&
      voiceChat.voiceChatLiveTranslate);

  const secondaryLabel = formatVoiceChatSecondaryLabel({
    liveTranslate: currentLiveTranslate,
    voiceCloneEnabled: Boolean(voiceChat.voiceChatEnableVoiceClone),
    translationMode: voiceChat.voiceChatTranslationMode,
    sourceLanguageCode: voiceChat.voiceChatSourceLanguageCode,
    targetLanguageCode: voiceChat.voiceChatTargetLanguageCode,
    voiceLabel:
      currentProviderName === voiceChat.voiceChatProvider
        ? voiceChat.voiceChatVoiceLabel
        : previewVoiceOptions[0]?.label || voiceChat.voiceChatVoiceLabel,
    provider: currentProviderName,
    model: currentModelName,
    t,
  });

  const summaryText = currentProviderName === TAVUS_PROVIDER
    ? t("Tavus · 视频分身", "Tavus · Video PAL")
    : voiceChat.voiceChatLiveAvatar && currentProviderName === committedProvider && currentModelName === committedModel
    ? formatAvatarCallLabel(voiceChat.voiceChatAvatarName, voiceChat.voiceChatVoice, t)
    : isCurrentModelRealtime
    ? IS_HOSTED_BUILD
      ? `${HOSTED_MODEL_LABELS[currentModelName] || currentModelName} · ${secondaryLabel}`
      : `${currentModelName} · ${secondaryLabel}`
    : currentModelName.trim()
    ? `${getProviderDisplayName(currentProviderName, "short", t)} / ${currentModelName}`
    : t("选择模型", "Select model");

  return (
    <div className="vsVoiceSettings" ref={rootRef}>
      <button
        type="button"
        className="vsVoiceSettingsSummary"
        onClick={handleToggle}
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={t(`选择模型 · ${summaryText}`, `Choose model · ${summaryText}`)}
        title={t("通话设置", "Call settings")}
      >
        <Layers2 size={15} className="vsVoiceSettingsSummaryIcon" aria-hidden="true" />
        <span className="vsVoiceSettingsSummaryText">{summaryText}</span>
        <svg
          className="vsVoiceSettingsSummaryChevron"
          width="10"
          height="6"
          viewBox="0 0 10 6"
          fill="none"
          aria-hidden="true"
        >
          <path d="M1 1L5 5L9 1" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>

      {open ? createPortal((
        <div
          className={`vsVoiceSettingsPanel${openUpward ? "" : " below"}${configureAvatar ? " vsAvatarPreferencesPanel" : ""}`}
          style={{ position: "fixed", left: panelPosition.left, top: openUpward ? "auto" : panelPosition.top, bottom: openUpward ? panelPosition.bottom : "auto", maxHeight: `${panelMaxHeight}px` }}
          ref={panelRef}
          role="dialog"
          aria-label={t("通话设置", "Call settings")}
        >
          {configureAvatar ? (
            <LiveAvatarSettings voiceChat={voiceChat} t={t}
              onChangeModel={() => setConfigureAvatar(false)} onDone={closePopover} />
          ) : <>
          {/* LEVEL 1: PROVIDER SELECTION LIST (服务商) */}
          <div className="vsVoiceLevel1List">
            <div className="vsVoiceLevel1Scroll">
              {providerGroups.map((group) => {
                const isSelectedProvider = group.provider === (chat ? chat.chatProvider : voiceChat.voiceChatProvider);
                const isActiveProvider = group.provider === (activeProvider || currentProviderName);
                const badge = getProviderBadge(group.provider, t);
                const localBadge = localStatusBadge(group.provider);
                return (
                  <button
                    key={group.provider}
                    type="button"
                    className={`vsVoiceSettingsRow vsVoiceSettingsProviderRow${isActiveProvider ? " active" : ""}${isSelectedProvider ? " selected" : ""}`}
                    ref={(el) => onRowRef(group.provider, el)}
                    onMouseEnter={() => {
                      setActiveProvider(group.provider);
                      setActiveCategory("");
                      setHoveredModel("");
                      setHoveredAvatar(undefined);
                    }}
                    onClick={() => {
                      setActiveProvider(group.provider);
                      setActiveCategory("");
                      setHoveredModel("");
                      setHoveredAvatar(undefined);
                    }}
                  >
                    <span className="vsVoiceSettingsProviderCheck" aria-hidden="true">
                      {isSelectedProvider ? "✓" : ""}
                    </span>
                    <span className="vsVoiceSettingsRowLabel">
                      {(IS_HOSTED_BUILD && HOSTED_PROVIDER_LABELS[group.provider]) ||
                        getProviderDisplayName(group.provider, "short", t)}
                    </span>
                    {localBadge ? (
                      <span className={`vsProviderBadge ${localBadge.cls}`}>{localBadge.label}</span>
                    ) : badge ? (
                      <span className={`vsProviderBadge ${badge.type}`}>{badge.label}</span>
                    ) : null}
                    <span className="vsVoiceSettingsProviderChevron" aria-hidden="true">›</span>
                  </button>
                );
              })}
            </div>

            <div
              className="vsVoiceSettingsFooter"
              style={{ marginTop: 4, paddingTop: 4, borderTop: "1px solid var(--line)", display: "flex", gap: 4 }}
            >
              {onOpenSettings ? (
                <button
                  type="button"
                  className="vsVoiceSettingsRow vsVoiceSettingsManageRow"
                  style={{ flex: 1 }}
                  onClick={() => {
                    setOpen(false);
                    onOpenSettings();
                  }}
                >
                  <span className="vsVoiceSettingsRowLabel">{t("管理模型", "Manage models")}</span>
                </button>
              ) : null}
              <button
                type="button"
                className="vsVoiceSettingsRow vsVoiceSettingsDoneRow"
                style={{ flex: 1, justifyContent: "center", fontWeight: 600 }}
                onClick={() => {
                  if (currentProviderName && currentModelName) {
                    commitProviderModel(currentProviderName, currentModelName, hoveredAvatar);
                  }
                  closePopover();
                }}
              >
                <span className="vsVoiceSettingsRowLabel">{t("完成", "Done")}</span>
              </button>
            </div>
          </div>

          {/* LEVEL 2: SPECIFIC MODELS LIST (具体的模型) */}
          {currentProviderGroup ? (
            <div
              className={`vsModelFlyout${cascadeLayout === "stacked" && activeCategory ? " covered" : ""}`}
              ref={modelFlyoutRef}
            >
              {/* List of Specific Models under Active Provider */}
              <div className="vsVoiceSettingsList">
                {currentProviderGroup.models.map((item) => {
                  const isSelectedModel =
                    currentProviderGroup.provider === committedProvider &&
                    item.model === committedModel &&
                    Boolean(item.avatar) === Boolean(voiceChat.voiceChatLiveAvatar);
                  const avatarFace = voiceChat.voiceChatAvatarName.trim() || "Ben";
                  const hint = item.avatar
                    ? (avatarFace === "Ben"
                        ? t("实时视频分身 · 默认形象 Ben", "Live video avatar · Default face Ben")
                        : t(`实时视频分身 · 形象 ${avatarFace}`, `Live video avatar · Face ${avatarFace}`))
                    : IS_HOSTED_BUILD
                      // Hosted build: tell buyers up front how fast a model uses minutes.
                      ? hostedBillingNote(item.model) || formatModelHint(currentProviderGroup.provider, item.model, t)
                      : formatModelHint(currentProviderGroup.provider, item.model, t);
                  return (
                    <button
                      key={item.value}
                      type="button"
                      className={`vsVoiceSettingsRow${isSelectedModel ? " selected" : ""}`}
                      aria-current={isSelectedModel ? "true" : undefined}
                      title={item.avatar ? "Gemini Live 1 · Avatar" : item.model}
                      onMouseEnter={() => {
                        setHoveredModel(item.model);
                        setHoveredAvatar(Boolean(item.avatar));
                        // Stacked options would cover this list on hover; open them on click.
                        if (cascadeLayout === "stacked") return;
                        if (item.avatar || currentProviderGroup.provider === TAVUS_PROVIDER) {
                          setActiveCategory("");
                        } else if (isLiveTranslateModelHelper(currentProviderGroup.provider, item.model)) {
                          setActiveCategory("translation");
                        } else if (item.isRealtime) {
                          setActiveCategory("voice");
                        }
                      }}
                      onClick={() => handleModelSelect(currentProviderGroup.provider, item.model, item.avatar)}
                    >
                      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
                        <span className="vsVoiceSettingsRowLabel" title={item.avatar ? "Gemini Live 1 · Avatar" : item.model}>
                          {currentProviderGroup.provider === TAVUS_PROVIDER
                            ? t("打开视频分身", "Open Video PAL")
                            : item.avatar ? "Gemini Live 1 · Avatar"
                            : IS_HOSTED_BUILD ? HOSTED_MODEL_LABELS[item.model] || item.model
                            : item.model}
                        </span>
                        {item.isRealtime && !item.avatar ? (
                          <span className="vsVoiceSettingsProviderChevron" aria-hidden="true" style={{ fontSize: 12, opacity: 0.6 }}>
                            ›
                          </span>
                        ) : null}
                      </div>
                      {currentProviderGroup.provider === TAVUS_PROVIDER
                        ? <span className="vsVoiceSettingsRowHint">{t("选择角色、形象与 Phoenix 版本", "Choose a role, face, and Phoenix version")}</span>
                        : hint ? <span className="vsVoiceSettingsRowHint">{hint}</span> : null}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {/* LEVEL 3: VOICE TIMBRE & TRANSLATION SETTINGS (音色与同传/扩展设定) */}
          {activeCategory && currentProviderName !== TAVUS_PROVIDER ? (
            <div
              className={`vsVoiceLevel3Flyout${cascadeLayout === "stacked" ? " stacked" : ""}`}
              // Starts on the row of the browsed provider (like Level 2) and slides
              // up only as far as the coach settings and voice list need.
              ref={optionsFlyoutRef}
            >
              {/* Which model these settings belong to; stacked, also the way back. */}
              <div className="vsOptionsHeader">
                {cascadeLayout === "stacked" ? (
                  <button
                    type="button"
                    className="vsOptionsBack"
                    onClick={() => setActiveCategory("")}
                    aria-label={t("返回模型列表", "Back to models")}
                  >
                    ‹
                  </button>
                ) : null}
                <span className="vsOptionsHeaderModel">
                  {IS_HOSTED_BUILD ? HOSTED_MODEL_LABELS[currentModelName] || currentModelName : currentModelName}
                </span>
                <span className="vsOptionsHeaderCaption">{t("通话设置", "Call settings")}</span>
              </div>
              {/* Category Tab Bar: only useful when there is more than one category */}
              {canShowVoiceCategory && canShowTranslationCategory ? (
                <div className="vsCascadingTabBar">
                  <button
                    type="button"
                    className={`vsCascadingTabItem${activeCategory === "voice" ? " active" : ""}`}
                    onClick={() => setActiveCategory("voice")}
                  >
                    🎤 {t("音色设定", "Voices")}
                  </button>
                  <button
                    type="button"
                    className={`vsCascadingTabItem${activeCategory === "translation" ? " active" : ""}`}
                    onClick={() => setActiveCategory("translation")}
                  >
                    🌐 {t("同传与复刻", "Translation")}
                  </button>
                </div>
              ) : null}

              {/* LEVEL 3 - COACH, ACCENT AND VOICES */}
              {activeCategory === "voice" ? (
                <div className="vsVoiceSettingsSection vsVoiceOptionsBody">
                  <div className={`vsCoachSettingsCard${coachOn ? " on" : ""}`}>
                    <label
                      className="vsCoachToggle"
                      title={t(
                        "和语音 AI 自然练习口语，反馈融入它的语音回复",
                        "Practice with the voice AI and receive feedback in its spoken replies"
                      )}
                    >
                      <span>{t("🎓 口语教练", "🎓 Speaking coach")}</span>
                      <input
                        type="checkbox"
                        className="vsCoachSwitch"
                        checked={coachOn}
                        disabled={!voiceChat.voiceChatCoachSupported}
                        onChange={(e) => {
                          voiceChat.onCoachConfigChange({ tutor: e.target.checked });
                          if (IS_HOSTED_BUILD) {
                            // Keep the account's preference in step with the call toggle.
                            void saveHostedPrefs({ coach: e.target.checked })
                              .then((next) => putCached(PREFS_KEY, next))
                              .catch(() => undefined);
                          }
                        }}
                      />
                    </label>
                    <span className="vsCoachHint">
                      {voiceChat.voiceChatLiveTranslate
                        ? t("同声传译模式下不启用口语教练", "The speaking coach is off during live translation")
                        : !voiceChat.voiceChatCoachSupported
                        ? t("纯转写模型不支持口语教练，请换一个实时对话模型", "Transcription-only models can't coach; pick a realtime conversation model")
                        : coachOn
                        ? t(
                            "先聊你想表达的内容，再自然带出一个有用的改进。通话中修改设置会自动重连，开始新一轮练习",
                            "The AI responds to your meaning, then works in one useful improvement. Changing settings during a call reconnects and starts a fresh lesson"
                          )
                        : t(
                            "开启后直接在语音对话中获得反馈，文字转写点评需另行开启",
                            "Get feedback in the voice conversation; transcript review is a separate opt-in"
                          )}
                    </span>
                    {coachOn ? (
                      <div className="vsCoachFields">
                        <label className="vsFlyoutField">
                          <span>{t("练习场景", "Scenario")}</span>
                          <select
                            value={coachConfig.scenario}
                            onChange={(e) => voiceChat.onCoachConfigChange({ scenario: e.target.value as TutorScenario })}
                          >
                            {TUTOR_SCENARIOS.map((item) => (
                              <option key={item.value} value={item.value}>{t(item.zh, item.en)}</option>
                            ))}
                          </select>
                        </label>
                        {coachConfig.scenario === "ielts" ? (
                          <span className="vsCoachHint">
                            {t("模考过程中不打断纠错，结束时再给反馈", "Feedback comes at the end of the mock test")}
                          </span>
                        ) : (
                          <label className="vsFlyoutField">
                            <span>{t("反馈方式", "Feedback style")}</span>
                            <select
                              value={coachConfig.feedback_mode ?? "conversation"}
                              onChange={(e) => voiceChat.onCoachConfigChange({ feedback_mode: e.target.value as "conversation" | "on_request" })}
                            >
                              <option value="conversation">{t("自然融入对话", "During conversation")}</option>
                              <option value="on_request">{t("我提问时再反馈", "When I ask")}</option>
                            </select>
                          </label>
                        )}
                        <span className="vsCoachHint">
                          {voiceChat.voiceChatProvider === "Cartesia" || voiceChat.voiceChatProvider === "Gradium"
                            ? t("当前模式通过文字理解语音，可口头讲解语法和表达；发音评估需要能直接听取音频的对话模型", "This mode can explain grammar and wording aloud. Pronunciation feedback needs a model that receives your audio")
                            : t("发音建议仅依据实际听到的声音；听不清时会请你重说，不凭转写文字判断发音", "Pronunciation tips need clear audio; the coach should ask you to repeat when unsure")}
                        </span>
                        {IS_HOSTED_BUILD ? (
                          // Level and learner are account settings on the hosted build; the
                          // practice language is always English there.
                          <span className="vsCoachHint">
                            {t(
                              `水平：${coachLevelLabel(coachConfig.level, t)}${coachConfig.learner === "child" ? " · 孩子" : ""}（在「设置 → 学习偏好」修改）`,
                              `Level: ${coachLevelLabel(coachConfig.level, t)}${coachConfig.learner === "child" ? " · child" : ""} (change it in Settings → Learning)`,
                            )}
                          </span>
                        ) : (
                        <>
                        <label className="vsFlyoutField">
                          <span>{t("练习语言", "Practice language")}</span>
                          <select
                            value={coachConfig.target_language}
                            onChange={(e) => voiceChat.onCoachConfigChange({ target_language: e.target.value })}
                          >
                            {COACH_TARGET_LANGUAGES.map((lang) => (
                              <option key={lang} value={lang}>{lang}</option>
                            ))}
                          </select>
                        </label>
                        <div className="vsPresetPillsGroup">
                          {COACH_LEVELS.map((level: CoachLevel) => (
                            <button
                              key={level}
                              type="button"
                              className={`vsPresetPillBtn ${coachConfig.level === level ? "active" : ""}`}
                              onClick={() => voiceChat.onCoachConfigChange({ level })}
                            >
                              {coachLevelLabel(level, t)}
                            </button>
                          ))}
                        </div>
                        <label
                          className="vsVoiceSettingsEcho"
                          title={t(
                            "可选：另一个模型根据转写文字点评语法和用词，无法评估发音。仅在自然对话反馈模式下启用",
                            "Optional: a separate model reviews transcript grammar and wording, with no pronunciation assessment. Available with conversation feedback"
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={coachConfig.enabled && coachConfig.feedback_mode !== "on_request" && coachConfig.scenario !== "ielts"}
                            disabled={coachConfig.feedback_mode === "on_request" || coachConfig.scenario === "ielts"}
                            onChange={(e) => voiceChat.onCoachConfigChange({ enabled: e.target.checked })}
                          />
                          <span>{t("📝 另行开启转写文字点评", "📝 Optional transcript review")}</span>
                        </label>
                        </>
                        )}
                      </div>
                    ) : null}
                  </div>
                  {supportsRealtimeAccent(currentProviderName, previewModel) && (
                    <label className="vsFlyoutField vsFlyoutFieldStandalone">
                      <span>{t("口音", "Accent")}</span>
                      <select value={voiceChat.voiceChatAccent} onChange={(e) => {
                        commitProviderModel(currentProviderName, previewModel, hoveredAvatar);
                        voiceChat.onAccentChange(e.target.value);
                      }}>
                        {GEMINI_LIVE_ACCENTS.map((accent) => (
                          <option key={accent.value} value={accent.value}>{t(accent.zh, accent.en)}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  {voiceChat.voiceChatEnableVoiceClone ? (
                    <div
                      className="vsVoiceCloneActiveBadge"
                      style={{
                        padding: "8px 12px",
                        marginTop: 8,
                        background: "rgba(96, 165, 250, 0.12)",
                        border: "1px solid rgba(96, 165, 250, 0.3)",
                        borderRadius: 8,
                        fontSize: 12,
                        color: "#60a5fa",
                      }}
                    >
                      ✨ {t("声音复刻已激活：将使用您本人的声音朗读外语", "Voice Clone active: Speaking in your own voice")}
                    </div>
                  ) : null}
                  {previewVoiceOptions.length > 0 ? (
                    <div className="vsVoiceSettingsSectionTitle">
                      {t("音色", "Voices")}
                      <span className="vsVoiceCount">{previewVoiceOptions.length}</span>
                    </div>
                  ) : null}
                  {/* The flyout scrolls as a whole; a second scroller inside it nests scrollbars. */}
                  <div className="vsVoiceTileGrid">
                    {previewVoiceOptions.map((item) => {
                      // "Puck · 活泼灵动 · 男声" → name "Puck", trait "活泼灵动 · 男声".
                      const [name, ...traits] = item.label.split(" · ");
                      const trait = traits.join(" · ") || item.description || "";
                      const selected =
                        !voiceChat.voiceChatEnableVoiceClone &&
                        item.value === voiceChat.voiceChatVoice &&
                        currentProviderName === voiceChat.voiceChatProvider &&
                        previewModel === voiceChat.voiceChatModel;
                      return (
                        <button
                          key={item.value}
                          type="button"
                          className={`vsVoiceSettingsRow vsVoiceTile${selected ? " selected" : ""}`}
                          aria-label={item.label}
                          aria-pressed={selected}
                          title={item.description ? `${item.label}\n${item.description}` : item.label}
                          onClick={() => {
                            if (previewModel) {
                              commitProviderModel(currentProviderName, previewModel, hoveredAvatar);
                            }
                            if (voiceChat.voiceChatEnableVoiceClone) {
                              voiceChat.onVoiceCloneToggle?.(false);
                            }
                            voiceChat.onVoiceChange(item.value);
                            setOpen(false);
                          }}
                        >
                          <span className="vsVoiceSettingsRowLabel">{name}</span>
                          {trait ? <span className="vsVoiceSettingsRowHint">{trait}</span> : null}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* LEVEL 3 - TRANSLATION & VOICE CLONE */}
              {activeCategory === "translation" ? (
                <div className="vsVoiceSettingsSection vsVoiceTranslationCard" style={{ width: 310 }}>
                  {isDashScopeLiveTranslate ? (
                    <>
                      <div
                        className="vsTranslationModeSegment"
                        style={{ justifyContent: "center", padding: "6px 12px", fontSize: 12, opacity: 0.9 }}
                      >
                        <span>{t("单向同传 (翻译为目标语言)", "Unidirectional (Translate to Target)")}</span>
                      </div>

                      {/* Preset Target Languages for Qwen LiveTranslate */}
                      <div className="vsPresetPairSection" style={{ marginTop: 8 }}>
                        <div className="vsPresetSubTitle">{t("常用目标语", "Target languages")}</div>
                        <div className="vsPresetPillsGroup">
                          {[
                            { label: "英语", code: "en" },
                            { label: "日语", code: "ja" },
                            { label: "韩语", code: "ko" },
                            { label: "法语", code: "fr" },
                            { label: "德语", code: "de" },
                            { label: "西班牙语", code: "es" },
                          ].map((item) => {
                            const active = voiceChat.voiceChatTargetLanguageCode === item.code;
                            return (
                              <button
                                key={`tgt-pill-${item.code}`}
                                type="button"
                                className={`vsPresetPillBtn${active ? " active" : ""}`}
                                onClick={() => {
                                  commitCurrentTranslateModel();
                                  voiceChat.onTargetLanguageCodeChange(item.code);
                                }}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Single Full-Width Target Language Selector */}
                      <div className="vsLanguageSelectorBox" style={{ marginTop: 8, flexDirection: "column", gap: 6 }}>
                        <div className="vsLanguageSelectGroup" style={{ width: "100%" }}>
                          <label className="vsLanguageSelectLabel">{t("🎯 目标同传语言", "🎯 Target Language")}</label>
                          <select
                            className="vsLanguageSelectDropdown"
                            style={{ width: "100%" }}
                            value={voiceChat.voiceChatTargetLanguageCode}
                            onChange={(e) => {
                              commitCurrentTranslateModel();
                              voiceChat.onTargetLanguageCodeChange(e.target.value);
                            }}
                          >
                            {voiceChat.voiceChatTargetLanguageOptions.map((opt) => (
                              <option key={`tgt-${opt.value}`} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div
                        className="vsTranslationModeSegment"
                        style={{ justifyContent: "center", padding: "6px 12px", fontSize: 12, opacity: 0.9 }}
                      >
                        <span>{t("单向同传 (翻译为目标语言)", "Unidirectional (Translate to Target)")}</span>
                      </div>

                      <div
                        style={{
                          marginTop: 8,
                          padding: "8px 12px",
                          background: "rgba(96, 165, 250, 0.12)",
                          border: "1px solid rgba(96, 165, 250, 0.3)",
                          borderRadius: 8,
                          fontSize: 12,
                          color: "#60a5fa",
                        }}
                      >
                        {t(
                          "自动识别输入语言（70+ 种）· 输出自动复刻说话人音色",
                          "Auto-detects input language (70+) · Output replicates the speaker's voice"
                        )}
                      </div>

                      {/* Preset Target Languages for Gemini Live Translate */}
                      <div className="vsPresetPairSection" style={{ marginTop: 8 }}>
                        <div className="vsPresetSubTitle">{t("常用目标语", "Target languages")}</div>
                        <div className="vsPresetPillsGroup">
                          {[
                            { label: "中文", code: "zh-Hans" },
                            { label: "英语", code: "en" },
                            { label: "日语", code: "ja" },
                            { label: "韩语", code: "ko" },
                            { label: "法语", code: "fr" },
                            { label: "德语", code: "de" },
                          ].map((item) => {
                            const active = voiceChat.voiceChatTargetLanguageCode === item.code;
                            return (
                              <button
                                key={`tgt-pill-${item.code}`}
                                type="button"
                                className={`vsPresetPillBtn${active ? " active" : ""}`}
                                onClick={() => {
                                  commitCurrentTranslateModel();
                                  voiceChat.onTargetLanguageCodeChange(item.code);
                                }}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Single Full-Width Target Language Selector */}
                      <div className="vsLanguageSelectorBox" style={{ marginTop: 8, flexDirection: "column", gap: 6 }}>
                        <div className="vsLanguageSelectGroup" style={{ width: "100%" }}>
                          <label className="vsLanguageSelectLabel">{t("🎯 目标同传语言", "🎯 Target Language")}</label>
                          <select
                            className="vsLanguageSelectDropdown"
                            style={{ width: "100%" }}
                            value={voiceChat.voiceChatTargetLanguageCode}
                            onChange={(e) => {
                              commitCurrentTranslateModel();
                              voiceChat.onTargetLanguageCodeChange(e.target.value);
                            }}
                          >
                            {voiceChat.voiceChatTargetLanguageOptions.map((opt) => (
                              <option key={`tgt-${opt.value}`} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </>
                  )}

                  {/* Single Direction Echo Checkbox */}
                  {voiceChat.voiceChatTranslationMode === "unidirectional" ? (
                    <label
                      className="vsVoiceSettingsEcho"
                      title={t("输入已经是目标语言时也朗读出来", "Echo speech that is already in the target language")}
                    >
                      <input
                        type="checkbox"
                        checked={voiceChat.voiceChatEchoTargetLanguage}
                        onChange={(e) => {
                          commitCurrentTranslateModel();
                          voiceChat.onEchoTargetLanguageChange(e.target.checked);
                        }}
                      />
                      <span>{t("同语回放", "Echo target language")}</span>
                    </label>
                  ) : null}

                  {/* DashScope Voice Clone Controls */}
                  {isDashScopeLiveTranslate ? (
                    <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid rgba(255, 255, 255, 0.08)" }}>
                      <label
                        className="vsVoiceSettingsEcho"
                        title={t("自动提取您的发言声纹，并使用您本人的音色朗读外语", "Extract your voiceprint and speak target languages in your own voice")}
                        style={{ marginBottom: voiceChat.voiceChatEnableVoiceClone ? 8 : 0 }}
                      >
                        <input
                          type="checkbox"
                          checked={voiceChat.voiceChatEnableVoiceClone || false}
                          onChange={(e) => {
                            commitCurrentTranslateModel();
                            voiceChat.onVoiceCloneToggle?.(e.target.checked);
                          }}
                        />
                        <span style={{ fontWeight: 600, color: "#60a5fa" }}>
                          {t("声音复刻 (用本人音色朗读)", "Voice Clone (Speak in your own voice)")}
                        </span>
                      </label>

                      {voiceChat.voiceChatEnableVoiceClone ? (
                        <div className="vsPresetPillsGroup" style={{ marginTop: 6 }}>
                          <button
                            type="button"
                            className={`vsPresetPillBtn ${voiceChat.voiceChatVoiceCloneFrequency === "once" ? "active" : ""}`}
                            onClick={() => {
                              commitCurrentTranslateModel();
                              voiceChat.onVoiceCloneFrequencyChange?.("once");
                            }}
                            title={t("服务端录入首句声纹并在会话内持续使用", "Clone voice from first utterance and reuse")}
                          >
                            {t("单人实时复刻", "Single Speaker (Once)")}
                          </button>
                          <button
                            type="button"
                            className={`vsPresetPillBtn ${voiceChat.voiceChatVoiceCloneFrequency === "always" ? "active" : ""}`}
                            onClick={() => {
                              commitCurrentTranslateModel();
                              voiceChat.onVoiceCloneFrequencyChange?.("always");
                            }}
                            title={t("每次发声均动态捕获声纹特征，适合多人对话", "Dynamically capture voice per utterance")}
                          >
                            {t("动态实时复刻", "Multi Speaker (Always)")}
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}

                  <div style={{ marginTop: 12, display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="vsVoiceSettingsRow vsVoiceSettingsDoneRow"
                      style={{ padding: "6px 16px", borderRadius: 6, fontWeight: 600, background: "var(--accent, #3b82f6)", color: "#fff" }}
                      onClick={() => {
                        commitCurrentTranslateModel();
                        closePopover();
                      }}
                    >
                      {t("应用并完成", "Apply and Done")}
                    </button>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
          </>}
        </div>
      ), document.body) : null}
    </div>
  );
}

function coachLevelLabel(level: CoachLevel, t: (zh: string, en: string) => string): string {
  return level === "beginner"
    ? t("入门", "Beginner")
    : level === "intermediate"
    ? t("中级", "Intermediate")
    : level === "advanced"
    ? t("高级", "Advanced")
    : t("雅思", "IELTS");
}
