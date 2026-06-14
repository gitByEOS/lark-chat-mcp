/**
 * 飞书 IM：发消息、解析入站事件
 */

import { larkCliJson } from "./lark-cli-runner.mjs";

export function parseMessageText(rawContent, messageType = "text") {
  if (!rawContent) return "";
  if (messageType === "text") {
    try {
      const parsed = JSON.parse(rawContent);
      return parsed.text || rawContent;
    } catch {
      return rawContent;
    }
  }
  return String(rawContent);
}

export class LarkImClient {
  constructor({ as = "bot", chatId = "" } = {}) {
    this.as = as;
    this.chatId = chatId;
  }

  async sendText(text, { chatId, replyToMessageId, format = "text" } = {}) {
    const targetChatId = chatId || this.chatId;
    if (!targetChatId && !replyToMessageId) throw new Error("LARK_CHAT_ID is required");

    const contentFlag = format === "markdown" ? "--markdown" : "--text";
    const chunks = splitText(text, Number(process.env.LARK_CHUNK_SIZE || 4000));
    const results = [];

    for (let i = 0; i < chunks.length; i++) {
      const part = chunks.length > 1 ? `[${i + 1}/${chunks.length}]\n${chunks[i]}` : chunks[i];
      const args = replyToMessageId && i === 0
        ? ["im", "+messages-reply", "--message-id", replyToMessageId, contentFlag, part, "--as", this.as, "--json"]
        : ["im", "+messages-send", "--chat-id", targetChatId, contentFlag, part, "--as", this.as, "--json"];
      results.push(await larkCliJson(args));
    }
    return results.length === 1 ? results[0] : { ok: true, parts: results.length, data: results.at(-1)?.data };
  }

  eventToUserMessage(event) {
    const text = parseMessageText(event.content, event.message_type);
    return {
      id: event.message_id || event.id,
      eventId: event.event_id,
      chatId: event.chat_id,
      senderId: event.sender_id,
      senderName: event.sender_name || event.sender_id || "user",
      text,
      messageType: event.message_type,
      createTime: event.create_time || event.timestamp,
      raw: event,
    };
  }
}

export function splitText(text, maxLen) {
  if (!text || text.length <= maxLen) return [text || ""];
  const parts = [];
  let rest = text;
  while (rest.length > maxLen) {
    let cut = rest.lastIndexOf("\n", maxLen);
    if (cut < maxLen * 0.5) cut = maxLen;
    parts.push(rest.slice(0, cut));
    rest = rest.slice(cut).replace(/^\n/, "");
  }
  if (rest) parts.push(rest);
  return parts;
}
