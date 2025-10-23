import { createConfig } from "./config/defaults.js";
import { StorageService } from "./services/storage.js";
import { SlackApi, postToWebhook } from "./services/slackApi.js";
import { handleSlackPayload, verifySlackSignature } from "./handlers/slackEvents.js";

async function readRequestBody(request) {
  const contentType = request.headers.get("content-type") || "";
  const raw = await request.text();
  if (contentType.includes("application/json")) {
    try {
      return { raw, json: JSON.parse(raw || "{}") };
    } catch (error) {
      console.warn("JSON パース失敗", error);
      return { raw, json: null, parseError: true };
    }
  }
  return { raw, json: null };
}

function jsonResponse(body, init = {}) {
  const headers = new Headers(init.headers || {});
  if (!headers.has("content-type")) {
    headers.set("content-type", "application/json; charset=utf-8");
  }
  return new Response(JSON.stringify(body), { ...init, headers });
}

export default {
  async fetch(request, env, ctx) {
    try {
      if (request.method === "GET") {
        return new Response("ok", { status: 200 });
      }

      if (request.method !== "POST") {
        return new Response("method not allowed", { status: 405 });
      }

      const config = createConfig(env);
      const storage = new StorageService(env, config);
      const slackApi = new SlackApi(config.slack.bot_token);

      const { raw, json, parseError } = await readRequestBody(request);
      if (parseError) {
        return jsonResponse({ ok: false, error: "invalid_json" }, { status: 400 });
      }

      const timestamp = request.headers.get("x-slack-request-timestamp");
      const signature = request.headers.get("x-slack-signature");

      if (!config.slack.signing_secret) {
        return jsonResponse({ ok: false, error: "missing_signing_secret" }, { status: 500 });
      }

      const valid = await verifySlackSignature({
        body: raw,
        timestamp,
        signature,
        signingSecret: config.slack.signing_secret,
      });

      if (!valid) {
        return new Response("invalid signature", { status: 401 });
      }

      const result = await handleSlackPayload({
        payload: json,
        storage,
        config,
        slackApi,
        logger: console,
      });

      if (config.log_to_sheets && config.sheets_webhook_url) {
        const logEntry = result.body?.logEntry;
        if (logEntry) {
          ctx.waitUntil(
            postToWebhook(config.sheets_webhook_url, logEntry),
          );
        }
      }

      if (result.headers) {
        return new Response(result.body, {
          status: result.status,
          headers: result.headers,
        });
      }

      return jsonResponse(result.body ?? { ok: true }, { status: result.status });
    } catch (error) {
      console.error("Slack Patrol Worker エラー", error);
      return jsonResponse({ ok: false, error: "internal_error" }, { status: 500 });
    }
  },
};
