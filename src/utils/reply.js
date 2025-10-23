export function looksLikeReplyText(text = "") {
  return /\bre:/i.test((text || "").trim());
}
