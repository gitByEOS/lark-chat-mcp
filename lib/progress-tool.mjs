/**
 * lark_chat_progress：一步上报进度，自动 open/append/close
 */

import { resolveChatId } from "./config.mjs";
import { openStreamSession } from "./open-stream-session.mjs";

function progressResult(stream, { footer, opened, closed, text } = {}) {
  return {
    ok: true,
    ...(opened ? { opened: true } : {}),
    ...(closed ? { closed: true } : {}),
    stream_id: stream.streamId,
    messageId: stream.messageId,
    lineCount: stream.lines.length,
    text: text ?? stream.lines.join("\n\n"),
    footer: footer || null,
  };
}

async function closeBoundProgress(streamSessions, { step, footer } = {}) {
  const stream = streamSessions.getProgressStream();
  if (!stream) throw new Error("无活跃 progress 可关闭");

  const text = await stream.closeProgress({ step, footer });
  const streamId = stream.streamId;
  streamSessions.delete(streamId);
  streamSessions.unbindProgress(streamId);
  return progressResult(stream, { closed: true, footer, text });
}

async function openProgress({ step, reply_to, runtime, streamSessions, listener }) {
  const stream = await openStreamSession({
    chatId: resolveChatId(runtime),
    as: runtime.as,
    replyToMessageId: reply_to,
    initialText: step,
    streamSessions,
    listener,
  });
  stream.lines = [step];
  streamSessions.bindProgress(stream.streamId);
  return { ...progressResult(stream, { opened: true }), chatId: runtime.chatId };
}

async function attachProgress({ stream_id, reply_to, streamSessions }) {
  const stream = streamSessions.get(stream_id);
  if (!stream) throw new Error(`stream_id 无效: ${stream_id}`);
  stream.adoptProgressFromText();
  streamSessions.bindProgress(stream.streamId);
  return { stream, reply_to };
}

export async function handleProgressToolCall(
  { step, done, reply_to, footer, reset, stream_id },
  { runtime, streamSessions, listener },
) {
  if (reset && streamSessions.getProgressStream()) {
    await closeBoundProgress(streamSessions, { footer: "已重置" });
  }

  if (done) {
    return closeBoundProgress(streamSessions, { step, footer });
  }

  if (!step?.trim()) {
    throw new Error("progress 需要 step，或 done=true 结束");
  }

  let stream = streamSessions.getProgressStream();
  if (!stream && stream_id) {
    ({ stream } = await attachProgress({ stream_id, reply_to, streamSessions }));
  }

  if (!stream) {
    return openProgress({
      step: step.trim(),
      reply_to,
      runtime,
      streamSessions,
      listener,
    });
  }

  const text = await stream.appendLine(step.trim(), { footer });
  return progressResult(stream, { footer, text });
}
