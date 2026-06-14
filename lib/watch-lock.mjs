/**
 * 同进程 watch 互斥：stdio MCP 一次只能处理一个长阻塞请求
 */

/** @type {{ chatId: string, since: number } | null} */
let holder = null;

/** 尝试占用 watch */
export function acquireWatch(chatId) {
  const id = (chatId || "").trim();
  if (holder) {
    return { ok: false, busy: { ...holder } };
  }
  holder = { chatId: id, since: Date.now() };
  return { ok: true };
}

/** 释放 watch */
export function releaseWatch(chatId) {
  if (!holder) return;
  if (!chatId || holder.chatId === chatId) holder = null;
}

/** 当前占用者（测试用） */
export function peekWatchHolder() {
  return holder ? { ...holder } : null;
}

/** 测试重置 */
export function resetWatchLock() {
  holder = null;
}
