// Milliseconds throughout. Server anchors and local samples never compare two clients' wall clocks.
export const MAX_PLAYBACK_MS = 86_400_000;
export function playbackTiming(value) {
  if (value == null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value) || !Number.isFinite(value.positionMs) || value.positionMs < 0 || value.positionMs > MAX_PLAYBACK_MS ||
    !Number.isFinite(value.durationMs) || value.durationMs <= 0 || value.durationMs > MAX_PLAYBACK_MS || value.positionMs > value.durationMs + 1000 ||
    !Number.isFinite(value.rate ?? 1) || (value.rate ?? 1) < .25 || (value.rate ?? 1) > 4) throw Object.assign(new Error('재생 위치를 확인해 주세요.'), { status: 400 });
  return { positionMs: Math.min(value.durationMs, value.positionMs), durationMs: value.durationMs, rate: value.rate ?? 1 };
}
export function positionAt(sample, state, now = Date.now(), leadMs = 0) {
  let value; try { value = playbackTiming(sample); } catch { return null; }
  if (!value || !Number.isFinite(sample.sampledAt)) return null;
  const age = now - sample.sampledAt;
  if (age < -1000 || age > 65_000) return null;
  return Math.max(0, Math.min(value.durationMs, value.positionMs + (state === 'playing' ? (Math.max(0, age) + Math.max(0, Math.min(1500, leadMs))) * value.rate : 0)));
}
export function outgoingTiming(source, now = Date.now(), leadMs = 0) {
  const positionMs = positionAt(source?.timing, source?.state, now, leadMs);
  return positionMs == null ? null : { ...playbackTiming(source.timing), positionMs };
}
export function localTiming(playback, serverTime, now = Date.now(), receiveDelayMs = 0) {
  let timing; try { timing = playbackTiming(playback?.timing); } catch { return null; }
  if (!timing || !Number.isFinite(serverTime) || !Number.isFinite(playback.receivedAt)) return null;
  const age = serverTime - playback.receivedAt;
  if (age < -1000 || age > 65_000) return null;
  return { ...timing, positionMs: Math.min(timing.durationMs, timing.positionMs + (playback.state === 'playing' ? (Math.max(0, age) + Math.min(1500, Math.max(0, receiveDelayMs))) * timing.rate : 0)), sampledAt: now };
}
