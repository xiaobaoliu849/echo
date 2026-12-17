import { describe, it, expect } from "vitest";
import {
  isRealtimeVoiceModel,
  isGoogleDuplexModel,
  resolveRealtimeModelOptions,
  GOOGLE_PROVIDER,
  AGENT_PLATFORM_PROVIDER,
  GOOGLE_LIVE_1_MODEL,
  GOOGLE_LIVE_DUPLEX_1_MODEL,
  GOOGLE_4_LIVE_MODEL,
  GOOGLE_LIVE_TRANSLATE_MODEL,
  GOOGLE_TRANSCRIBE_LIVE_1_MODEL,
  GOOGLE_3_8_LIVE_MODEL,
  GOOGLE_3_8_LIVE_THINKING_MODEL,
  supportsLiveAvatar,
} from "./useVoiceChatHelpers";
import { supportsGeminiAccent } from "../utils/geminiLivePreferences";

describe("Gemini Live 1, Duplex 1, 4 Live & 3.8 Live models", () => {
  it("offers avatars as a Cloud mode on non-duplex Live models only", () => {
    expect(supportsLiveAvatar("AgentPlatform", "gemini-live-1")).toBe(true);
    expect(supportsLiveAvatar("Google", "gemini-live-1")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-live-duplex-1")).toBe(false);
    expect(supportsLiveAvatar("Google", "gemini-live-duplex-1")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-4-live")).toBe(true);
    expect(supportsLiveAvatar("Google", "gemini-4-live")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-3.8-live")).toBe(true);
    expect(supportsLiveAvatar("Google", "gemini-3.8-live")).toBe(false);
    expect(supportsLiveAvatar("AgentPlatform", "gemini-3.8-live-extended-thinking")).toBe(false);
    for (const provider of [GOOGLE_PROVIDER, AGENT_PLATFORM_PROVIDER]) {
      expect(resolveRealtimeModelOptions(provider, {})).not.toContain("gemini-3.8-live-avatar");
    }
  });

  it("recognizes gemini-live-1, gemini-live-duplex-1, gemini-4-live, and legacy 3.8 models", () => {
    expect(GOOGLE_LIVE_1_MODEL).toBe("gemini-live-1");
    expect(GOOGLE_LIVE_DUPLEX_1_MODEL).toBe("gemini-live-duplex-1");
    expect(GOOGLE_4_LIVE_MODEL).toBe("gemini-4-live");
    expect(GOOGLE_LIVE_TRANSLATE_MODEL).toBe("gemini-4-live-translate");
    expect(GOOGLE_TRANSCRIBE_LIVE_1_MODEL).toBe("gemini-transcribe-live-1");
    expect(GOOGLE_3_8_LIVE_MODEL).toBe("gemini-3.8-live");
    expect(GOOGLE_3_8_LIVE_THINKING_MODEL).toBe("gemini-3.8-live-extended-thinking");

    expect(isGoogleDuplexModel("gemini-live-duplex-1")).toBe(true);
    expect(isGoogleDuplexModel("google/gemini-live-duplex-1")).toBe(true);
    expect(isGoogleDuplexModel("gemini-live-1")).toBe(false);
    expect(isRealtimeVoiceModel("AgentPlatform", GOOGLE_LIVE_DUPLEX_1_MODEL)).toBe(false);
    expect(isRealtimeVoiceModel("VertexAI", GOOGLE_LIVE_DUPLEX_1_MODEL)).toBe(false);

    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-live-1")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-live-duplex-1")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-4-live")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-4-live-translate")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-transcribe-live-1")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-live-1")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-4-live")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-4-live-translate")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-3.8-live")).toBe(true);
    expect(isRealtimeVoiceModel(GOOGLE_PROVIDER, "gemini-3.8-live-extended-thinking")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-3.8-live")).toBe(true);
    expect(isRealtimeVoiceModel(AGENT_PLATFORM_PROVIDER, "gemini-3.8-live-extended-thinking")).toBe(true);

    expect(supportsGeminiAccent("Google", "gemini-live-1")).toBe(true);
    expect(supportsGeminiAccent("Google", "gemini-live-duplex-1")).toBe(true);
    expect(supportsGeminiAccent("AgentPlatform", "gemini-live-1")).toBe(true);
  });

  it("includes gemini-live-1, gemini-live-duplex-1, gemini-4-live, and gemini-4-live-translate in Google builtIns", () => {
    const models = resolveRealtimeModelOptions(GOOGLE_PROVIDER, {
      [GOOGLE_PROVIDER]: {
        defaultModel: "gemini-live-1",
        availableModels: [],
        enabledModels: [],
      },
    });

    expect(models[0]).toBe("gemini-live-1");
    expect(models).toContain("gemini-live-1");
    expect(models).toContain("gemini-live-duplex-1");
    expect(models).toContain("gemini-4-live");
    expect(models).toContain("gemini-4-live-translate");
    expect(models).toContain("gemini-transcribe-live-1");
    expect(models).not.toContain("gemini-3.8-live");
    expect(models).not.toContain("gemini-3.1-flash-live-preview");
    expect(models).not.toContain("gemini-2.5-flash-native-audio-preview-12-2025");
  });

  it("includes gemini-live-1, gemini-3.8-live, and gemini-4-live-translate in AgentPlatform builtIns without duplex", () => {
    const models = resolveRealtimeModelOptions(AGENT_PLATFORM_PROVIDER, {
      [AGENT_PLATFORM_PROVIDER]: {
        defaultModel: "gemini-live-1",
        availableModels: [],
        enabledModels: [],
      },
    });

    expect(models[0]).toBe("gemini-live-1");
    expect(models).toContain("gemini-live-1");
    expect(models).toContain("gemini-3.8-live");
    expect(models).toContain("gemini-4-live");
    expect(models).toContain("gemini-4-live-translate");
    expect(models).not.toContain("gemini-live-duplex-1");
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
