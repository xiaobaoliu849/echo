/** Input capability, independent of avatar output. Gateway realtime is audio-only. */
export function supportsLiveScreenShare(provider: string, model: string): boolean {
  const leaf = model.split("/").pop();
  return ["google", "agentplatform", "vertexai"].includes(provider.trim().toLowerCase()) &&
    (leaf === "gemini-4-live" || leaf === "gemini-3.8-live");
}

export const SCREEN_FRAME_INTERVAL_MS = 1000;
export const SCREEN_FRAME_MAX_BYTES = 96 * 1024;
export const SCREEN_FRAME_MAX_DIMENSION = 768;
