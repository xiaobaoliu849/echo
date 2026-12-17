/** Input capability, independent of avatar output. Gateway realtime is audio-only. */
export function supportsLiveScreenShare(provider: string, model: string): boolean {
  const normProvider = provider.trim().toLowerCase();
  const leaf = model.split("/").pop();
  if (leaf === "gemini-live-duplex-1") {
    return normProvider === "google";
  }
  return ["google", "agentplatform", "vertexai"].includes(normProvider) &&
    (leaf === "gemini-live-1" || leaf === "gemini-4-live" || leaf === "gemini-3.8-live");
}

export const SCREEN_FRAME_INTERVAL_MS = 1000;
export const SCREEN_FRAME_MAX_BYTES = 96 * 1024;
export const SCREEN_FRAME_MAX_DIMENSION = 768;
