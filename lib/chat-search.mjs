/**
 * 飞书群搜索 / 列表（bot 身份）
 */

import { larkCliJson } from "./lark-cli-runner.mjs";

function mapChat(c) {
  return {
    chatId: c.chat_id || c.chatId,
    name: c.name || c.chat_name || "",
  };
}

async function fetchFeishuChats({ query } = {}) {
  const q = (query || "").trim();
  const args = q
    ? ["im", "+chat-search", "--query", q, "--as", "bot", "--json"]
    : ["im", "+chat-list", "--as", "bot", "--json"];
  const res = await larkCliJson(args);
  const chats = res.data?.chats || res.data?.items || [];
  return chats.map(mapChat).filter((c) => c.chatId);
}

export async function listFeishuChats() {
  return fetchFeishuChats();
}

export async function searchFeishuChats(query) {
  const q = (query || "").trim();
  if (!q) return [];
  return fetchFeishuChats({ query: q });
}
