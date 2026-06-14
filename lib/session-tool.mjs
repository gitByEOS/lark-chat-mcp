/**
 * lark_chat_session：飞书建群 / 搜群（单群，无本地存储）
 */

import { createSessionChat } from "./session-chat.mjs";
import { listFeishuChats, searchFeishuChats } from "./chat-search.mjs";
import { bindChat } from "./chat-bind.mjs";

export async function handleSessionToolCall(
  { action, name, query },
  { listener, runtime, inbox },
) {
  switch (action) {
    case "list":
      return handleList();
    case "find":
      return handleFind({ query });
    case "create":
      return handleCreate({ name, listener, runtime, inbox });
    default:
      throw new Error(`未知 action: ${action}`);
  }
}

async function handleList() {
  const chats = await listFeishuChats();
  return {
    ok: true,
    action: "list",
    count: chats.length,
    chats,
    hint: "续聊用 find(query) 或 create(name) 后 watch",
  };
}

async function handleFind({ query }) {
  const q = (query || "").trim();
  if (!q) throw new Error("find 需要 query（群名关键词）");

  const chats = await searchFeishuChats(q);
  return {
    ok: true,
    action: "find",
    query: q,
    count: chats.length,
    chats,
    hint: chats.length
      ? "watch(chat_id=返回的 chatId) 开始监听"
      : "无匹配群；可 create 新建",
  };
}

async function handleCreate({ name, listener, runtime, inbox }) {
  const { chatId, name: createdName, botJoined } = await createSessionChat({ name });
  await bindChat({ chatId, listener, runtime, inbox });

  return {
    ok: true,
    action: "create",
    chatId,
    name: createdName,
    botJoined,
    hint: "bot 已入群；watch(chat_id=同上) 或直接 watch 开始监听",
  };
}
