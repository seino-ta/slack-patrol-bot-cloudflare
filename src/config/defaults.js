const defaultConfig = {
  mode: "include",
  channels: [],
  cooldown_sec_user: 300,
  cooldown_sec_channel: 60,
  flood_window_sec: 30,
  flood_max_posts: 4,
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
};

const defaultMessages = {
  no_mention: "宛先が分かるように @メンション を付けてください 🙏",
  non_thread_reply: "返信はスレッドでお願いします 🙏",
  flood: "短時間の連投は控え、スレッドまたは編集をご利用ください 🙏",
};

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function parseJson(value) {
  if (typeof value !== "string" || value.trim().length === 0) {
    return null;
  }
  try {
    return JSON.parse(value);
  } catch (error) {
    console.warn("JSON のパースに失敗しました", error);
    return null;
  }
}

function toChannels(value, fallback = []) {
  if (!Array.isArray(value)) return clone(fallback);
  return value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
}

function toBoolean(value, fallback = false) {
  if (typeof value === "boolean") return value;
  if (value === undefined || value === null || value === "") return fallback;
  const normalized = String(value).trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(normalized)) return true;
  if (["0", "false", "no", "off"].includes(normalized)) return false;
  return fallback;
}

function toNumber(value, fallback, { min = Number.NEGATIVE_INFINITY } = {}) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return fallback;
  if (numeric < min) return fallback;
  return numeric;
}

function sanitizeMode(value, fallback = "include") {
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase();
  return normalized === "exclude" ? "exclude" : "include";
}

function sanitizeRules(source = {}, fallback = defaultConfig.rules) {
  return {
    no_mention: toBoolean(source.no_mention, fallback.no_mention),
    non_thread_reply: toBoolean(source.non_thread_reply, fallback.non_thread_reply),
    flood: toBoolean(source.flood, fallback.flood),
  };
}

function sanitizeLogging(source = {}, fallback = defaultConfig.logging) {
  const enabled = Object.prototype.hasOwnProperty.call(source, "enabled")
    ? toBoolean(source.enabled, fallback.enabled)
    : fallback.enabled;
  const include_message = Object.prototype.hasOwnProperty.call(source, "include_message")
    ? toBoolean(source.include_message, fallback.include_message)
    : fallback.include_message;
  const level = typeof source.level === "string"
    ? source.level.trim().toLowerCase() || fallback.level
    : fallback.level;
  return {
    enabled,
    include_message,
    level,
  };
}

function sanitizeMessages(source = {}) {
  const messages = {};
  for (const key of Object.keys(defaultMessages)) {
    const value = source[key];
    if (typeof value === "string" && value.trim().length > 0) {
      messages[key] = value;
    }
  }
  return messages;
}

function mergeConfig(base, override) {
  const next = clone(base);
  if (!override || typeof override !== "object") {
    return next;
  }

  next.mode = sanitizeMode(override.mode, next.mode);
  next.channels = toChannels(override.channels, next.channels);
  next.cooldown_sec_user = toNumber(
    override.cooldown_sec_user,
    next.cooldown_sec_user,
    { min: 0 },
  );
  next.cooldown_sec_channel = toNumber(
    override.cooldown_sec_channel,
    next.cooldown_sec_channel,
    { min: 0 },
  );
  next.flood_window_sec = toNumber(
    override.flood_window_sec,
    next.flood_window_sec,
    { min: 1 },
  );
  next.flood_max_posts = toNumber(
    override.flood_max_posts,
    next.flood_max_posts,
    { min: 1 },
  );
  next.rules = sanitizeRules(override.rules, next.rules);
  next.logging = sanitizeLogging(override.logging, next.logging);
  next.messages = {
    ...defaultMessages,
    ...sanitizeMessages(override.messages),
  };
  return next;
}

function resolveLogVerbose({ logging, env }) {
  const envVerbose = toBoolean(env.LOG_VERBOSE, null);
  if (envVerbose !== null) {
    return envVerbose && logging.enabled;
  }
  return logging.enabled && logging.level === "debug";
}

function resolveIncludeMessage(logging, env) {
  const envInclude = toBoolean(env.LOG_INCLUDE_MESSAGE, null);
  if (envInclude !== null) return envInclude;
  return logging.include_message;
}

export function createConfig(env = {}) {
  let config = clone(defaultConfig);
  config.messages = clone(defaultMessages);

  const fileConfig = parseJson(env.CONFIG_JSON);
  if (fileConfig) {
    config = mergeConfig(config, fileConfig);
  }

  const messagesOverride = parseJson(env.MESSAGES_JSON);
  if (messagesOverride) {
    config.messages = {
      ...config.messages,
      ...sanitizeMessages(messagesOverride),
    };
  }

  config.mode = sanitizeMode(config.mode);
  config.channels = toChannels(config.channels);
  config.rules = sanitizeRules(config.rules);
  config.logging = sanitizeLogging(config.logging);
  config.logging.include_message = resolveIncludeMessage(config.logging, env);

  config.cooldown_sec_user = toNumber(env.COOLDOWN_SEC_USER, config.cooldown_sec_user, { min: 0 });
  config.cooldown_sec_channel = toNumber(
    env.COOLDOWN_SEC_CHANNEL,
    config.cooldown_sec_channel,
    { min: 0 },
  );
  config.flood_window_sec = toNumber(env.FLOOD_WINDOW_SEC, config.flood_window_sec, { min: 1 });
  config.flood_max_posts = toNumber(env.FLOOD_MAX_POSTS, config.flood_max_posts, { min: 1 });

  const logDisabled = toBoolean(env.LOG_DISABLED, false);
  if (logDisabled) {
    config.logging.enabled = false;
  }

  config.log_verbose = resolveLogVerbose({ logging: config.logging, env });
  config.sheets_webhook_url = env.SHEETS_WEBHOOK_URL || "";
  config.log_to_sheets = toBoolean(
    env.LOG_TO_SHEETS,
    Boolean(config.sheets_webhook_url),
  );
  config.slack = {
    bot_token: env.SLACK_BOT_TOKEN || "",
    signing_secret: env.SLACK_SIGNING_SECRET || "",
  };

  config.include_mode = config.mode === "include";
  config.channel_set = new Set(config.channels);

  return config;
}

export { defaultConfig, defaultMessages };
