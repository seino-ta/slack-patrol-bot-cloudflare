function nowMs() {
  return Date.now();
}

function toNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function isCooldownActive(record, cooldownSec, currentMs = nowMs()) {
  if (!record) return false;
  const last = toNumber(record.lastWarnedEpochMs, 0);
  if (!last) return false;
  const elapsedSec = (currentMs - last) / 1000;
  return elapsedSec < cooldownSec;
}

export function createCooldownRecord(currentMs = nowMs()) {
  return {
    lastWarnedEpochMs: currentMs,
  };
}

export function slackTsToMs(ts) {
  if (!ts) return 0;
  const num = Number(ts);
  if (Number.isNaN(num)) return 0;
  return Math.floor(num * 1000);
}
