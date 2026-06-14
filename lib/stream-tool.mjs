/**
 * lark_chat_stream 工具逻辑
 */

import { resolveChatId } from "./config.mjs";
import { openStreamSession } from "./open-stream-session.mjs";

export async function handleStreamToolCall(
  { action, text, stream_id, reply_to, footer },
  { runtime, streamSessions, listener },
) {
  if (action === "open") {
    const stream = await openStreamSession({
      chatId: resolveChatId(runtime),
      as: runtime.as,
      replyToMessageId: reply_to,
      initialText: text,
      streamSessions,
      listener,
    });
    return {
      ok: true,
      action,
      stream_id: stream.streamId,
      messageId: stream.messageId,
      card_id: stream.cardId,
    };
  }

  const stream = streamSessions.get(stream_id || "");
  if (!stream) throw new Error(`stream_id 无效或已关闭: ${stream_id}`);

  if (action === "append") {
    if (!text?.trim()) throw new Error("append 需要 text（累积全文）");
    stream.update(text, { footer });
    await stream.flushNow();
    return { ok: true, action, stream_id: stream.streamId, messageId: stream.messageId };
  }

  await stream.close(text?.trim() || stream.text, { footer });
  streamSessions.delete(stream.streamId);
  return { ok: true, action, stream_id: stream.streamId, messageId: stream.messageId, closed: true };
}
