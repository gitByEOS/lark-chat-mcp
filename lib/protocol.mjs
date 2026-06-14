/**
 * 将飞书用户消息格式化为 Agent 唤醒 prompt
 */

export function buildWakePrompt(message) {
  const who = message.senderName || message.senderId || "user";
  const lines = [
    "【飞书消息】用户在飞书上发来以下内容，请当作新的用户输入处理并回复。",
    `发送者: ${who}`,
    `消息ID: ${message.id || "?"}`,
    "",
    message.text,
    "",
    "回复时请调用 lark_chat_send 将完整回复同步到飞书。",
    "含表格/标题/列表时用 format=markdown。",
  ];
  return lines.join("\n");
}

export function buildWatchResponse(message, { pendingRemaining = 0 } = {}) {
  const cont = pendingRemaining > 0;
  const hint = cont
    ? `队列还有 ${pendingRemaining} 条待处理，请立即继续 lark_chat_watch，不要停止。`
    : "本条处理完后请继续 lark_chat_watch 等待下一条飞书消息。";

  return {
    message,
    prompt: buildWakePrompt(message),
    pendingRemaining,
    continue: cont,
    hint,
  };
}

export function buildHelperStatus({ config, inbox, listener }) {
  return {
    chatId: config.chatId,
    as: config.as,
    peerOpenId: config.peerOpenId || null,
    injectPath: config.injectPath || null,
    inboxPending: inbox.pendingCount(),
    inboxPeek: inbox.peek(),
    listening: !!listener,
  };
}
