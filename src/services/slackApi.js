export class SlackApi {
  constructor(token, fetchImpl = fetch) {
    this.token = token;
    this.fetchImpl = (...args) => fetchImpl(...args);
  }

  get hasToken() {
    return Boolean(this.token);
  }

  async post(path, payload) {
    if (!this.hasToken) {
      throw new Error("Slack Bot Token が設定されていません");
    }
    const response = await this.fetchImpl(`https://slack.com/api/${path}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Authorization: `Bearer ${this.token}`,
      },
      body: JSON.stringify(payload),
    });
    const data = await response.json();
    if (!data.ok) {
      const error = new Error(`Slack API ${path} 失敗: ${data.error}`);
      error.data = data;
      throw error;
    }
    return data;
  }

  async postEphemeral({ channel, user, text, thread_ts }) {
    return this.post("chat.postEphemeral", {
      channel,
      user,
      text,
      thread_ts,
    });
  }

  async postMessage({ channel, text, thread_ts }) {
    return this.post("chat.postMessage", {
      channel,
      text,
      thread_ts,
    });
  }

  async conversationsHistory({ channel, limit = 5 }) {
    if (!this.hasToken) {
      throw new Error("Slack Bot Token が設定されていません");
    }
    const params = new URLSearchParams({
      channel,
      limit: String(limit),
    });
    const response = await this.fetchImpl(
      `https://slack.com/api/conversations.history?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${this.token}`,
        },
      },
    );
    const data = await response.json();
    if (!data.ok) {
      const error = new Error(`Slack API conversations.history 失敗: ${data.error}`);
      error.data = data;
      throw error;
    }
    return data.messages || [];
  }
}

export async function postToWebhook(url, payload, fetchImpl = fetch) {
  if (!url) return;
  try {
    await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch (error) {
    console.warn("Webhook 送信失敗", error);
  }
}
