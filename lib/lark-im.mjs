/**
 * 飞书 IM：解析入站事件
 */

export function parseMessageText(rawContent, messageType = "text") {
  if (!rawContent) return "";
  if (messageType === "text") {
    try {
      const parsed = JSON.parse(rawContent);
      return parsed.text || rawContent;
    } catch {
      return rawContent;
    }
  }
  return String(rawContent);
}

/** 飞书事件 → inbox 消息结构 */
export function eventToUserMessage(event) {
  const text = parseMessageText(event.content, event.message_type);
  return {
    id: event.message_id || event.id,
    eventId: event.event_id,
    chatId: event.chat_id,
    senderId: event.sender_id,
    senderName: event.sender_name || event.sender_id || "user",
    text,
    messageType: event.message_type,
    createTime: event.create_time || event.timestamp,
    raw: event,
  };
}
