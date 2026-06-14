/**
 * 开流式卡并登记会话（ack / stream / progress 共用）
 */

import { CardStream } from "./card-stream.mjs";

export async function openStreamSession({
  chatId,
  as,
  replyToMessageId,
  initialText,
  streamSessions,
  listener,
}) {
  const stream = await CardStream.open({
    chatId,
    as,
    replyToMessageId,
    initialText: initialText?.trim() || "✍️ 生成中…",
  });
  streamSessions.set(stream);
  listener.markSent(stream.messageId);
  return stream;
}