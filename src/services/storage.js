import { createCooldownRecord, isCooldownActive } from "../utils/cooldown.js";

const COOLDOWN_PREFIX = "cooldown";
const HISTORY_PREFIX = "history";
const EVENT_PREFIX = "event";

function buildKey(prefix, parts = []) {
  return [prefix, ...parts].filter(Boolean).join(":");
}

export class StorageService {
  constructor(env, config) {
    this.cooldownStore = env.COOLDOWN_STORE;
    this.historyStore = env.HISTORY_STORE;
    this.config = config;
  }

  async isEventDuplicate(eventId, ttlSec = 300) {
    if (!eventId || !this.cooldownStore) return false;
    const key = buildKey(EVENT_PREFIX, [eventId]);
    const exists = await this.cooldownStore.get(key);
    if (exists) {
      return true;
    }
    await this.cooldownStore.put(key, "1", { expirationTtl: ttlSec });
    return false;
  }

  async getCooldown(kind, id) {
    if (!this.cooldownStore) return null;
    const key = buildKey(COOLDOWN_PREFIX, [kind, id]);
    try {
      return await this.cooldownStore.get(key, { type: "json" });
    } catch (error) {
      console.warn("cooldown get 失敗", key, error);
      return null;
    }
  }

  async setCooldown(kind, id, ttlSec) {
    if (!this.cooldownStore) return;
    if (ttlSec <= 0) return;
    const key = buildKey(COOLDOWN_PREFIX, [kind, id]);
    const record = createCooldownRecord();
    try {
      await this.cooldownStore.put(key, JSON.stringify(record), {
        expirationTtl: Math.max(Math.floor(ttlSec), 1),
      });
    } catch (error) {
      console.warn("cooldown put 失敗", key, error);
    }
  }

  async isUserCooldown(userId) {
    if (this.config.cooldown_sec_user <= 0) return false;
    const record = await this.getCooldown("user", userId);
    return isCooldownActive(record, this.config.cooldown_sec_user);
  }

  async isChannelCooldown(channelId) {
    if (this.config.cooldown_sec_channel <= 0) return false;
    const record = await this.getCooldown("channel", channelId);
    return isCooldownActive(record, this.config.cooldown_sec_channel);
  }

  async setUserCooldown(userId) {
    await this.setCooldown("user", userId, this.config.cooldown_sec_user);
  }

  async setChannelCooldown(channelId) {
    await this.setCooldown("channel", channelId, this.config.cooldown_sec_channel);
  }

  async getFloodHistory(userId, channelId) {
    if (!this.historyStore) return [];
    const key = buildKey(HISTORY_PREFIX, [userId, channelId]);
    try {
      const result = await this.historyStore.get(key, { type: "json" });
      return Array.isArray(result) ? result : [];
    } catch (error) {
      console.warn("history get 失敗", key, error);
      return [];
    }
  }

  async saveFloodHistory(userId, channelId, history) {
    if (!this.historyStore) return;
    if (this.config.flood_window_sec <= 0) return;
    const key = buildKey(HISTORY_PREFIX, [userId, channelId]);
    try {
      await this.historyStore.put(key, JSON.stringify(history), {
        expirationTtl: Math.max(
          Math.ceil(this.config.flood_window_sec * 2),
          this.config.flood_window_sec,
        ),
      });
    } catch (error) {
      console.warn("history put 失敗", key, error);
    }
  }
}
