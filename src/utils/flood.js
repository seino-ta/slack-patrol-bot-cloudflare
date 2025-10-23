function parseSlackTimestamp(ts) {
  if (!ts) return 0;
  const num = Number(ts);
  if (Number.isNaN(num)) return 0;
  return Math.floor(num * 1000);
}

export function appendToHistory(history = [], ts, windowSec) {
  const now = parseSlackTimestamp(ts);
  const windowMs = Math.max(windowSec, 1) * 1000;
  const threshold = now - windowMs;
  const normalizedHistory = Array.isArray(history)
    ? history.map((value) => Number(value)).filter((value) => Number.isFinite(value))
    : [];
  const recent = normalizedHistory.filter((value) => value >= threshold);
  recent.push(now);
  return recent;
}

export function shouldWarnFlood(history = [], ts, windowSec, maxPosts) {
  if (!ts) return { warn: false, updated: history };
  const updated = appendToHistory(history, ts, windowSec);
  return {
    warn: updated.length >= maxPosts,
    updated,
  };
}
