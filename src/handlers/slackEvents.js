import { executeRules } from "./rulesExecutor.js";

const VERSION = "v0";
const DEFAULT_TOLERANCE_SEC = 300;

function hex(buffer) {
  return Array.from(new Uint8Array(buffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let result = 0;
  for (let i = 0; i < a.length; i += 1) {
    result |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return result === 0;
}

async function signBaseString(signingSecret, baseString) {
  const encoder = new TextEncoder();
  const keyData = encoder.encode(signingSecret);
  const key = await crypto.subtle.importKey(
    "raw",
    keyData,
    {
      name: "HMAC",
      hash: "SHA-256",
    },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(baseString));
  return `${VERSION}=${hex(signature)}`;
}

export async function verifySlackSignature({
  body,
  timestamp,
  signature,
  signingSecret,
  toleranceSec = DEFAULT_TOLERANCE_SEC,
}) {
  if (!signingSecret) {
    throw new Error("SLACK_SIGNING_SECRET が設定されていません");
  }
  if (!timestamp || !signature) {
    return false;
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const tsNumber = Number(timestamp);
  if (!Number.isFinite(tsNumber)) {
    return false;
  }

  if (Math.abs(nowSec - tsNumber) > toleranceSec) {
    return false;
  }

  const baseString = `${VERSION}:${timestamp}:${body}`;
  const expected = await signBaseString(signingSecret, baseString);
  return timingSafeEqual(expected, signature);
}

export async function handleSlackPayload({
  payload,
  storage,
  config,
  slackApi,
  logger = console,
}) {
  if (!payload) {
    return { status: 400, body: { ok: false, error: "empty_payload" } };
  }

  if (payload.type === "url_verification") {
    return {
      status: 200,
      headers: { "Content-Type": "text/plain" },
      body: payload.challenge || "",
    };
  }

  if (payload.type !== "event_callback") {
    logger.log("未対応の Slack イベントタイプ", payload.type);
    return { status: 200, body: { ok: true } };
  }

  const event = payload.event;
  if (!event) {
    return { status: 200, body: { ok: true } };
  }

  if (payload.event_id) {
    const duplicated = await storage.isEventDuplicate(payload.event_id);
    if (duplicated) {
      return { status: 200, body: { ok: true, duplicate: true } };
    }
  }

  const result = await executeRules({
    event,
    config,
    storage,
    slackApi,
    logger,
  });

  let logEntry = null;
  if (result.status === "warned") {
    logEntry = {
      timestamp: new Date().toISOString(),
      rule: result.rule,
      user: event.user,
      channel: event.channel,
      ts: event.ts,
      ...result.meta,
    };
    if (config.logging?.include_message && typeof event.text === "string") {
      logEntry.text = event.text.slice(0, 500);
    }
  }

  return { status: 200, body: { ok: true, result, logEntry } };
}
