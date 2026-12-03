import { describe, it, expect } from "vitest";
import {
  isRealtimeVoiceModel,
  resolveRealtimeModelOptions,
  GOOGLE_PROVIDER,
  AGENT_PLATFORM_PROVIDER,
  GOOGLE_4_LIVE_MODEL,
  GOOGLE_LIVE_TRANSLATE_MODEL,
  GOOGLE_3_8_LIVE_MODEL,
  GOOGLE_3_8_LIVE_THINKING_MODEL,
  supportsLiveAvatar,
} from "./useVoiceChatHelpers";

describe("Gemini 4 Live & 3.8 Live models", () => {
  it("offers avatars as a Cloud mode rather than a fictitious model", () => {
    expect(supportsLiveAvatar("AgentPlatform", "gemini-4-live")).toBe(true);
    expect(supportsLiveAvatar("Google", "gemini-4-live")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-3.8-live")).toBe(true);
    expect(supportsLiveAvatar("Google", "gemini-3.8-live")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-3.8-live-extended-thinking")).toBe(false);
    for (const provider of [GOOGLE_PROVIDER, AGENT_PLATFORM_PROVIDER]) {
      expect(resolveRealtimeModelOptions(provider, {})).not.toContain("gemini-3.8-live-avatar");
    }
  });
  it("recognizes gemini-4-live, gemini-4-live-translate, and legacy 3.8 models as realtime models", () => {
    expect(GOOGLE_4_LIVE_MODEL).toBe("gemini-4-live");
    expect(GOOGLE_LIVE_TRANSLATE_MODEL).toBe("gemini-4-live-translate");
    expect(GOOGLE_3_8_LIVE_MODEL).toBe("gemini-3.8-live");
    expect(GOOGLE_3_8_LIVE_THINKING_MODEL).toBe("gemini-3.8-live-extended-thinking");

    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-4-live")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-4-live-translate")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-4-live")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-4-live-translate")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-3.8-live")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-3.8-live-extended-thinking")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-3.8-live")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-3.8-live-extended-thinking")).toBe(true);
  });

  it("includes gemini-4-live and gemini-4-live-translate in resolveRealtimeModelOptions builtIns", () => {
    const models = resolveRealtimeModelOptions(GOOGLE_PROVIDER, {
      [GOOGLE_PROVIDER]: {
        defaultModel: "gemini-4-live",
        availableModels: [],
        enabledModels: [],
      },
    });

    expect(models).toContain("gemini-4-live");
    expect(models).toContain("gemini-4-live-translate");
    expect(models).not.toContain("gemini-3.8-live");
    expect(models).not.toContain("gemini-3.1-flash-live-preview");
    expect(models).not.toContain("gemini-2.5-flash-native-audio-preview-12-2025");
  });

  it("includes gemini-4-live and gemini-4-live-translate in AgentPlatform builtIns", () => {
    const models = resolveRealtimeModelOptions(AGENT_PLATFORM_PROVIDER, {
      [AGENT_PLATFORM_PROVIDER]: {
        defaultModel: "gemini-4-live",
        availableModels: [],
        enabledModels: [],
      },
    });

    expect(models).toContain("gemini-4-live");
    expect(models).toContain("gemini-4-live-translate");
    expect(models).not.toContain("gemini-live-2.5-flash-native-audio");
  });

  it("recognizes self-deployed endpoints as realtime models under AgentPlatform", () => {
    expect(
      isRealtimeVoiceModel(
        AGENT_PLATFORM_PROVIDER,
        "projects/12345/locations/us-central1/endpoints/67890"
      )
    ).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "endpoints/67890")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "8349281749281948291")).toBe(true);
  });
});
