/**
 * 进程内绑定单群到 listener（不持久化 session，inbox 按群落盘）
 */

export async function bindChat({ chatId, listener, runtime, inbox }) {
  const id = (chatId || "").trim();
  if (!id) throw new Error("chat_id 不能为空");

  runtime.chatId = id;
  inbox?.bindPersist(id);
  await listener.setChatId(id);
  return { chatId: id };
}

/** watch 前解析目标群：session 已绑定或显式 chat_id */
export async function resolveWatchChat({ chat_id, runtime, listener, inbox }) {
  const id = (chat_id || runtime.chatId || "").trim();
  if (!id) {
    throw new Error("watch 需要 chat_id：先 session(create) 或 session(find)");
  }
  if (id !== runtime.chatId) {
    await bindChat({ chatId: id, listener, runtime, inbox });
  }
  return id;
}
