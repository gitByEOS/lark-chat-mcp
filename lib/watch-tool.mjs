/**
 * lark_chat_watch 工具逻辑
 */

import { MAX_WATCH_CHUNK_MS, resolveChatId } from "./config.mjs";
import {
  buildWatchResponse,
  buildHelperStatus,
  buildHelpPayload,
} from "./protocol.mjs";
import { openStreamSession } from "./open-stream-session.mjs";
import { resolveWatchChat } from "./chat-bind.mjs";
import { acquireWatch, releaseWatch } from "./watch-lock.mjs";

export const ACK_TEXT = "收到，开始处理…";

async function openAckStream({ message, runtime, streamSessions, listener }) {
  const stream = await openStreamSession({
    chatId: resolveChatId(runtime),
    as: runtime.as,
    replyToMessageId: message.id,
    initialText: ACK_TEXT,
    streamSessions,
    listener,
  });
  return {
    stream_id: stream.streamId,
    messageId: stream.messageId,
    card_id: stream.cardId,
    text: ACK_TEXT,
  };
}

export async function handleWatchToolCall(
  { timeout_ms, clear, chat_id },
  { runtime, listener, inbox, streamSessions },
) {
  const watchChatId = await resolveWatchChat({ chat_id, runtime, listener, inbox });

  if (clear) inbox.clearPending();

  const lock = acquireWatch(watchChatId);
  if (!lock.ok) {
    return {
      ok: false,
      error: "watch_busy",
      holder: lock.busy,
      hint: "同进程已有 watch 占用，请等当前 watch 结束后再调。",
      status: buildHelperStatus({ runtime, inbox, listener }),
    };
  }

  const requestedTimeout = timeout_ms ?? runtime.watchTimeoutMs;
  const effectiveTimeout = Math.min(requestedTimeout, MAX_WATCH_CHUNK_MS);

  let message;
  try {
    message = await inbox.wait(effectiveTimeout);
  } finally {
    releaseWatch(watchChatId);
  }

  const status = buildHelperStatus({ runtime, inbox, listener });
  const guide = clear ? buildHelpPayload() : undefined;
  const pendingRemaining = inbox.pendingCount();

  if (!message) {
    return {
      timeout: true,
      poll: true,
      effective_timeout_ms: effectiveTimeout,
      chatId: watchChatId,
      pendingRemaining,
      status,
      hint: "本轮 poll 结束，请立即再调 lark_chat_watch 继续监听。",
      ...(guide ? { guide } : {}),
    };
  }

  const ackStream = await openAckStream({ message, runtime, streamSessions, listener });

  return {
    ...buildWatchResponse(message, { pendingRemaining, ackStream, chatId: watchChatId }),
    chatId: watchChatId,
    status,
    ...(guide ? { guide } : {}),
  };
}
