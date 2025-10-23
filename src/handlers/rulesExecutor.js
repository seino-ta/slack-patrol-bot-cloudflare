import { hasAnyMention } from "../utils/mention.js";
import { shouldWarnFlood } from "../utils/flood.js";
import { looksLikeReplyText } from "../utils/reply.js";

function isHumanMessage(event) {
  if (!event) return false;
  if (event.subtype) {
    const ignored = new Set([
      "bot_message",
      "message_changed",
      "message_deleted",
      "channel_join",
      "channel_leave",
      "channel_topic",
      "channel_purpose",
      "channel_name",
      "message_replied",
      "thread_broadcast",
    ]);
    if (ignored.has(event.subtype)) {
      return false;
    }
  }
  return Boolean(event.user && event.text && !event.bot_id);
}

function isMonitoredChannel(config, channelId) {
  if (!channelId) return false;
  const channelSet = config.channel_set || new Set();
  if (config.include_mode) {
    return channelSet.size === 0 ? false : channelSet.has(channelId);
  }
  return !channelSet.has(channelId);
}

function ruleEnabled(config, key) {
  return Boolean(config.rules && config.rules[key]);
}

function getRuleMessage(config, key) {
  return config.messages?.[key] || "";
}

export async function executeRules({ event, config, storage, slackApi, logger = console }) {
  if (!isHumanMessage(event)) {
    return { status: "ignored", reason: "non_human" };
  }

  if (!event.channel || !event.user) {
    return { status: "ignored", reason: "missing_fields" };
  }

  if (event.thread_ts) {
    return { status: "ignored", reason: "thread_message" };
  }

  if (!isMonitoredChannel(config, event.channel)) {
    return { status: "ignored", reason: "not_monitored" };
  }

  const text = event.text || "";

  if (config.log_verbose) {
    logger.log("event_received", {
      channel: event.channel,
      user: event.user,
      text_preview: text.slice(0, 120),
    });
  }

  let cooldownSnapshot = null;
  let cooldownPrevented = false;
  const ensureCooldownSnapshot = async () => {
    if (cooldownSnapshot) return cooldownSnapshot;
    const [userOnCooldown, channelOnCooldown] = await Promise.all([
      storage.isUserCooldown(event.user),
      storage.isChannelCooldown(event.channel),
    ]);
    cooldownSnapshot = { userOnCooldown, channelOnCooldown };
    return cooldownSnapshot;
  };

  const canWarn = async (ruleKey) => {
    const snapshot = await ensureCooldownSnapshot();
    if (snapshot.userOnCooldown || snapshot.channelOnCooldown) {
      cooldownPrevented = true;
      if (config.log_verbose) {
        logger.log("cooldown_skip_rule", {
          rule: ruleKey,
          userOnCooldown: snapshot.userOnCooldown,
          channelOnCooldown: snapshot.channelOnCooldown,
        });
      }
      return false;
    }
    return true;
  };

  const markCooldown = async () => {
    cooldownSnapshot = { userOnCooldown: true, channelOnCooldown: true };
    await Promise.all([
      storage.setUserCooldown(event.user),
      storage.setChannelCooldown(event.channel),
    ]);
  };

  const warn = async (ruleKey, meta = {}) => {
    if (!config.slack.bot_token) {
      logger.error("Slack Bot Token 未設定のため警告投稿に失敗", { rule: ruleKey });
      return { status: "error", rule: ruleKey, error: "missing_token" };
    }

    const message = getRuleMessage(config, ruleKey);

    try {
      await slackApi.postEphemeral({
        channel: event.channel,
        user: event.user,
        text: message,
      });

      if (config.log_verbose) {
        logger.log("slack_post_ephemeral_ok", {
          rule: ruleKey,
          channel: event.channel,
          user: event.user,
        });
      }
    } catch (error) {
      logger.error("Slack への注意送信失敗", {
        rule: ruleKey,
        error: error?.message || String(error),
      });
      return { status: "error", rule: ruleKey, error };
    }

    await markCooldown();
    return { status: "warned", rule: ruleKey, meta };
  };

  // 1) no_mention
  if (ruleEnabled(config, "no_mention") && !hasAnyMention(text)) {
    if (await canWarn("no_mention")) {
      const result = await warn("no_mention");
      if (result.status === "warned" || result.status === "error") {
        return result;
      }
    }
  }

  // 2) non_thread_reply (re: ...)
  if (ruleEnabled(config, "non_thread_reply") && looksLikeReplyText(text)) {
    if (await canWarn("non_thread_reply")) {
      const result = await warn("non_thread_reply");
      if (result.status === "warned" || result.status === "error") {
        return result;
      }
    }
  }

  // 3) flood
  if (ruleEnabled(config, "flood") && config.flood_window_sec > 0 && config.flood_max_posts > 0) {
    const history = await storage.getFloodHistory(event.user, event.channel);
    const { warn: shouldWarn, updated } = shouldWarnFlood(
      history,
      event.ts,
      config.flood_window_sec,
      config.flood_max_posts,
    );
    await storage.saveFloodHistory(event.user, event.channel, updated);

    if (config.log_verbose) {
      logger.log("flood_history_updated", {
        channel: event.channel,
        user: event.user,
        count: updated.length,
      });
    }

    if (shouldWarn && (await canWarn("flood"))) {
      const result = await warn("flood", { count: updated.length });
      if (result.status === "warned" || result.status === "error") {
        return result;
      }
    }
  }

 if (config.log_verbose) {
    logger.log("no_rule_triggered", { channel: event.channel, user: event.user });
  }

  if (cooldownPrevented) {
    return { status: "ignored", reason: "cooldown" };
  }

  return { status: "ok" };
}
