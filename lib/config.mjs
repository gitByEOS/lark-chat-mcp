/**
 * 环境变量配置（单会话：群由 session 绑定，身份固定 bot）
 */

import os from "node:os";
import path from "node:path";

/** lark_chat_watch 默认阻塞时长：120 分钟（单次 MCP 调用会被 chunk 截断） */
export const DEFAULT_WATCH_TIMEOUT_MS = 120 * 60 * 1000;

/** 单次 watch MCP 调用最长阻塞，避免 Cursor 客户端超时 */
export const MAX_WATCH_CHUNK_MS = 30_000;

/** 飞书 API 身份（固定 bot，不走环境变量） */
export const LARK_AS = "bot";

export function resolveInboxFile(chatId) {
  const custom = (process.env.LARK_INBOX_FILE || "").trim();
  if (custom) return custom;
  if (!chatId) return "";
  const safe = chatId.replace(/[^a-zA-Z0-9_-]/g, "_");
  return path.join(os.homedir(), ".lark-chat-mcp", `inbox-${safe}.json`);
}

export function getConfig() {
  const peerOpenId = (process.env.LARK_PEER_OPEN_ID || "").trim();
  const watchTimeoutMs = Number(process.env.LARK_WATCH_TIMEOUT_MS || DEFAULT_WATCH_TIMEOUT_MS);

  return {
    chatId: "",
    as: LARK_AS,
    peerOpenId,
    watchTimeoutMs: Number.isFinite(watchTimeoutMs) && watchTimeoutMs >= 0
      ? watchTimeoutMs
      : DEFAULT_WATCH_TIMEOUT_MS,
  };
}

/** 出站 / watch 目标群（runtime.chatId，由 session 绑定） */
export function resolveChatId(runtime) {
  const id = (runtime?.chatId || "").trim();
  if (!id) throw new Error("尚未绑定群：先 session(create/find) 再 watch");
  return id;
}
