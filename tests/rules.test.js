import { describe, it, expect, vi, beforeEach } from "vitest";
import { executeRules } from "../src/handlers/rulesExecutor.js";

function createConfig(overrides = {}) {
  const base = {
    mode: "include",
    channels: ["C123"],
    include_mode: true,
    channel_set: new Set(["C123"]),
    cooldown_sec_user: 60,
    cooldown_sec_channel: 10,
    flood_window_sec: 30,
    flood_max_posts: 3,
    rules: {
      no_mention: true,
      non_thread_reply: true,
      flood: true,
    },
    logging: {
      enabled: true,
      level: "info",
      include_message: false,
    },
    log_verbose: false,
    messages: {
      no_mention: "宛先が分かるように @メンション を付けてください 🙏",
      non_thread_reply: "返信はスレッドでお願いします 🙏",
      flood: "短時間の連投は控え、スレッドまたは編集をご利用ください 🙏",
    },
    slack: {
      bot_token: "xoxb-test",
      signing_secret: "secret",
    },
  };

  const config = {
    ...base,
    ...overrides,
  };

  if (overrides.channels) {
    config.channels = overrides.channels;
  }
  if (!config.channel_set || overrides.channels) {
    config.channel_set = new Set(config.channels);
  }
  if (overrides.mode) {
    config.mode = overrides.mode;
  }
  config.include_mode = config.mode === "include";

  return config;
}

function createStorageMock() {
  return {
    isUserCooldown: vi.fn().mockResolvedValue(false),
    isChannelCooldown: vi.fn().mockResolvedValue(false),
    setUserCooldown: vi.fn().mockResolvedValue(),
    setChannelCooldown: vi.fn().mockResolvedValue(),
    getFloodHistory: vi.fn().mockResolvedValue([]),
    saveFloodHistory: vi.fn().mockResolvedValue(),
  };
}

describe("executeRules", () => {
  let storage;
  let slackApi;
  let config;

  beforeEach(() => {
    storage = createStorageMock();
    slackApi = {
      postEphemeral: vi.fn().mockResolvedValue({ ok: true }),
      hasToken: true,
    };
    config = createConfig();
  });

  it("メンション無しの投稿を検知して警告を送る", async () => {
    const event = {
      type: "message",
      text: "こんにちは",
      channel: "C123",
      user: "U111",
      ts: "1700000000.0001",
    };

    const result = await executeRules({ event, config, storage, slackApi });

    expect(result.status).toBe("warned");
    expect(result.rule).toBe("no_mention");
    expect(slackApi.postEphemeral).toHaveBeenCalledWith({
      channel: "C123",
      text: config.messages.no_mention,
      user: "U111",
    });
  });

  it("メンションがある場合は no_mention を発火しない", async () => {
    const event = {
      type: "message",
      text: "<@U222> ご確認ください",
      channel: "C123",
      user: "U111",
      ts: "1700000001.0001",
    };

    const result = await executeRules({ event, config, storage, slackApi });

    expect(result.status).toBe("ok");
    expect(slackApi.postEphemeral).not.toHaveBeenCalled();
  });

  it("連投を検知した場合に警告する", async () => {
    storage.getFloodHistory.mockResolvedValue([
      Date.now() - 1000,
      Date.now() - 2000,
    ]);

    config.rules.no_mention = false;

    const event = {
      type: "message",
      text: "もう一通",
      channel: "C123",
      user: "U111",
      ts: "1700000002.0001",
    };

    const result = await executeRules({ event, config, storage, slackApi });

    expect(result.status).toBe("warned");
    expect(result.rule).toBe("flood");
    expect(slackApi.postEphemeral).toHaveBeenCalled();
  });

  it("re: から始まる投稿を検知して注意を送る", async () => {
    config.rules.no_mention = false;
    const event = {
      type: "message",
      text: "Re: 了解です",
      channel: "C123",
      user: "U111",
      ts: "1700000003.0000",
    };

    const result = await executeRules({ event, config, storage, slackApi });

    expect(result.status).toBe("warned");
    expect(result.rule).toBe("non_thread_reply");
  });

  it("クールダウン中はスキップする", async () => {
    storage.isUserCooldown.mockResolvedValue(true);

    const event = {
      type: "message",
      text: "こんにちは",
      channel: "C123",
      user: "U111",
      ts: "1700000000.0001",
    };

    const result = await executeRules({ event, config, storage, slackApi });

    expect(result.status).toBe("ignored");
    expect(result.reason).toBe("cooldown");
    expect(slackApi.postEphemeral).not.toHaveBeenCalled();
  });
});
