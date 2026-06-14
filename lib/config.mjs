/**
 * 环境变量配置
 */

import os from "node:os";
import path from "node:path";

export function resolveInboxFile(chatId) {
  const custom = (process.env.LARK_INBOX_FILE || "").trim();
  if (custom) return custom;
  if (!chatId) return "";
  const safe = chatId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(os.homedir(), ".lark-chat-mcp", `inbox-${safe}.json`);
}

export function getConfig() {
  const chatId = (process.env.LARK_CHAT_ID || "").trim();
  const peerOpenId = (process.env.LARK_PEER_OPEN_ID || "").trim();
  const as = process.env.LARK_AS === "user" ? "user" : "bot";
  const inboxFile = resolveInboxFile(chatId);
  const injectPath = (process.env.LARK_CLI_INJECT_PATH || "").trim();
  const chunkSize = Number(process.env.LARK_CHUNK_SIZE || 4000);

  return {
    chatId,
    peerOpenId,
    as,
    inboxFile,
    injectPath,
    chunkSize: Number.isFinite(chunkSize) && chunkSize > 0 ? chunkSize : 4000,
  };
}

export function requireChatId(config) {
  if (!config.chatId) {
    throw new Error("LARK_CHAT_ID is required (Feishu chat_id oc_xxx). Run: lark-cli im +chat-list --as bot --json");
  }
}
