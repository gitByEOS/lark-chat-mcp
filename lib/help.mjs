/** lark-chat-mcp v0.3 使用说明（MCP 工具与 test-proxy 共用） */

export function buildHelpPayload() {
  return {
    version: "0.3.0",
    tools: {
      lark_chat_watch: "阻塞等待飞书新消息；响应含 status；clear=true 清积压；continue=true 须继续 watch",
      lark_chat_send: "将完整回复同步到飞书；含表格用 format=markdown；超长自动分片",
      lark_chat_help: "本说明",
    },
    loop: [
      "1. lark_chat_help 或 lark_chat_watch(clear=true, timeout_ms=1000) 探活",
      "2. 确认 status.listening=true",
      "3. 循环：lark_chat_watch → 处理消息 → lark_chat_send",
      "4. continue=true 时立即继续 watch，不要停",
      "5. 含表格/标题/列表时 send 加 format=markdown",
    ],
    watch: {
      timeout_ms: "最长等待毫秒，默认 300000",
      clear: "等待前清空待处理队列",
    },
    send: {
      format: "text（默认）或 markdown",
      reply_to: "可选，回复指定 message_id (om_xxx)",
    },
    status: "每次 watch 响应均含 status：chatId、listening、inboxPending、inboxPeek",
  };
}
