import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import worker from "../src/worker.js";

const SIGNING_SECRET = "test_secret";
const BOT_TOKEN = "xoxb-test-token";

class MemoryKV {
  constructor() {
    this.store = new Map();
  }

  async get(key, options = {}) {
    if (!this.store.has(key)) return null;
    const value = this.store.get(key);
    if (options.type === "json") {
      try {
        return JSON.parse(value);
      } catch (error) {
        console.warn("KV JSON parse error", error);
        return null;
      }
    }
    return value;
  }

  async put(key, value) {
    this.store.set(key, value);
  }
}

function createSignature(body, timestamp) {
  const hmac = createHmac("sha256", SIGNING_SECRET);
  hmac.update(`v0:${timestamp}:${body}`);
  return `v0=${hmac.digest("hex")}`;
}

function createEnv(overrides = {}) {
  return {
    SLACK_SIGNING_SECRET: SIGNING_SECRET,
    SLACK_BOT_TOKEN: BOT_TOKEN,
    CONFIG_JSON: JSON.stringify({
      mode: "include",
      channels: ["C111"],
      rules: {
        no_mention: true,
        non_thread_reply: false,
        flood: false,
      },
    }),
    COOLDOWN_STORE: new MemoryKV(),
    HISTORY_STORE: new MemoryKV(),
    ...overrides,
  };
}

describe("Slack Worker", () => {
  let fetchMock;

  beforeEach(() => {
    fetchMock = vi.fn(async (url) => {
      if (typeof url === "string" && url.includes("chat.postEphemeral")) {
        return new Response(JSON.stringify({ ok: true }), {
          headers: { "content-type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ ok: true }), {
        headers: { "content-type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetAllMocks();
  });

  it("URL 検証リクエストに challenge を返す", async () => {
    const body = JSON.stringify({ type: "url_verification", challenge: "abc123" });
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createSignature(body, timestamp);
    const request = new Request("https://example.com/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-slack-request-timestamp": timestamp,
        "x-slack-signature": signature,
      },
      body,
    });

    const env = createEnv();
    const ctx = { waitUntil: vi.fn() };

    const response = await worker.fetch(request, env, ctx);

    expect(response.status).toBe(200);
    const text = await response.text();
    expect(text).toBe("abc123");
  });

  it("ノーメンションのメッセージで警告が送信される", async () => {
    const payload = {
      type: "event_callback",
      event_id: "Ev123",
      event: {
        type: "message",
        channel: "C111",
        user: "U222",
        text: "了解です",
        ts: "1700000000.0001",
      },
    };
    const body = JSON.stringify(payload);
    const timestamp = Math.floor(Date.now() / 1000).toString();
    const signature = createSignature(body, timestamp);

    const request = new Request("https://example.com/", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-slack-request-timestamp": timestamp,
        "x-slack-signature": signature,
      },
      body,
    });

    const env = createEnv();
    const ctx = { waitUntil: vi.fn() };

    const response = await worker.fetch(request, env, ctx);

    expect(response.status).toBe(200);
    const json = await response.json();
    expect(json.ok).toBe(true);
    expect(json.result.status).toBe("warned");
    expect(json.result.rule).toBe("no_mention");
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("chat.postEphemeral"),
      expect.objectContaining({ method: "POST" }),
    );
  });
});
