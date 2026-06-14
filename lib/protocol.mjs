/**
 * 协议层：prompt、watch 响应、探活 guide、状态
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
export const VERSION = require("../package.json").version;

export function buildWakePrompt(message, { ackStream, chatId } = {}) {
  if (!ackStream?.stream_id) {
    throw new Error("ackStream.stream_id 必填（watch 应已自动开 ack 卡）");
  }

  const who = message.senderName || message.senderId || "user";
  const chatHint = chatId ? [`当前群: ${chatId}`] : [];
  const lines = [
    "【飞书消息】用户在飞书上发来以下内容，请当作新的用户输入处理并回复。",
    `发送者: ${who}`,
    `消息ID: ${message.id || "?"}`,
    ...(message.chatId ? [`群聊: ${message.chatId}`] : []),
    "",
    message.text,
    "",
    ...chatHint,
    `已自动开流式卡片「收到，开始处理…」stream_id=${ackStream.stream_id}。`,
    "请用 lark_chat_stream append(累积全文) 更新，处理完 close；长任务可用 lark_chat_progress(stream_id=同上, step=...)。",
    "一律流式回复，不要用一次性发送。",
    "",
    "【CardKit markdown 约束】",
    "- 支持标题/列表/表格/代码块/链接/粗体；代码块 ``` 须在行首，close 前写完整",
    "- 图片仅支持 ![alt](image_key)，不支持 URL；字面量特殊符号请放代码块内",
    "- 单组件最多 4 表，表体除表头外每页最多 5 行",
  ];
  return lines.join("\n");
}

export function buildWatchResponse(message, { pendingRemaining = 0, ackStream, chatId } = {}) {
  const cont = pendingRemaining > 0;
  const hint = cont
    ? `队列还有 ${pendingRemaining} 条待处理，请立即继续 lark_chat_watch，不要停止。`
    : "本条处理完后请继续 lark_chat_watch 等待下一条飞书消息。";

  return {
    message,
    prompt: buildWakePrompt(message, { ackStream, chatId }),
    ackStream,
    pendingRemaining,
    continue: cont,
    hint,
  };
}

export function buildHelperStatus({ runtime, inbox, listener }) {
  const listenerState = listener?.state ?? "unknown";
  return {
    chatId: runtime.chatId || null,
    as: runtime.as,
    peerOpenId: runtime.peerOpenId || null,
    inboxPending: inbox.pendingCount(),
    inboxPeek: inbox.peek(),
    listening: listenerState === "listening",
    listenerState,
    lastEventAt: listener?.lastEventAt ?? null,
  };
}

/** watch(clear=true) 探活时附带的 guide */
export function buildHelpPayload() {
  return {
    version: VERSION,
    mode: "single-session",
    tools: {
      lark_chat_session: "list 列群 | find 按名搜 | create 建群并绑定",
      lark_chat_watch: "阻塞等待消息；chat_id 可选（create 后省略）",
      lark_chat_stream: "append → close 流式回复",
      lark_chat_progress: "step 逐步汇报，done=true 关闭",
    },
    loop: [
      "1. session(create, name) 或 session(find, query) 拿 chatId",
      "2. watch(chat_id=oc_xxx) 或 create 后直接 watch",
      "3. stream/progress 流式回复",
      "4. timeout=true 时立即再 watch",
    ],
    session: {
      list: "飞书 chat-list",
      find: "飞书 chat-search 按群名搜",
      create: "user 建群并拉入你与 bot，校验 bot 在群内后绑定",
      identity: "固定 bot，无需配置 LARK_AS",
    },
    watch: {
      chat_id: "目标群；create 绑定后可省略",
      timeout_ms: "期望等待上限（默认 120min）；单次 MCP 实际最长 30s",
      poll: "timeout=true 且无消息时立即再调 watch，由 Agent 拼成长监听",
      chunk: "MAX_WATCH_CHUNK_MS=30s，防 Cursor MCP 客户端超时",
      clear: "清空待处理队列",
    },
    status: "watch 响应含 status.chatId / listening",
  };
}
