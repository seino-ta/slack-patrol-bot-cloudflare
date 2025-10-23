const USER_MENTION_PATTERN = /<@([A-Z0-9]+)>/g;
const BROADCAST_MENTION_PATTERN = /<!(channel|here|everyone)>/g;

export function extractUserIds(text = "") {
  const ids = new Set();
  const normalized = text || "";
  let match;
  while ((match = USER_MENTION_PATTERN.exec(normalized)) !== null) {
    ids.add(match[1]);
  }
  return [...ids];
}

export function containsUserMention(text = "") {
  USER_MENTION_PATTERN.lastIndex = 0;
  return USER_MENTION_PATTERN.test(text || "");
}

export function containsBroadcastMention(text = "") {
  BROADCAST_MENTION_PATTERN.lastIndex = 0;
  return BROADCAST_MENTION_PATTERN.test(text || "");
}

export function hasAnyMention(text = "") {
  return containsUserMention(text) || containsBroadcastMention(text);
}
