# lark-chat-mcp

飞书 ↔ CLI/AI **1:1 对话延伸**。不做多 Agent 群聊，只做：

- **你在飞书发的消息** → 进入 AI 的输入（`lark_chat_watch`）
- **AI/CLI 的完整回复** → 同步到飞书（`lark_chat_send`）

依赖本机 [lark-cli](https://open.feishu.cn) 已完成 `auth login` 和事件订阅 `im.message.receive_v1`。

## 架构

```
手机飞书（你）
    ↕ lark-cli event consume / im send
lark-chat-mcp（MCP 或 cli-bridge）
    ↕ stdio
Cursor / Claude / 任意 MCP 客户端
```

## 安装

```bash
cd ../lark-chat-mcp
npm install
```

## 配置 MCP（Cursor / Claude）

```json
{
  "mcpServers": {
    "lark-chat-mcp": {
      "command": "node",
      "args": ["/path/to/lark-chat-mcp/server.mjs"],
      "env": {
        "LARK_CHAT_ID": "oc_xxxxxxxx",
        "LARK_AS": "bot"
      }
    }
  }
}
```

获取 `LARK_CHAT_ID`：

```bash
lark-cli im +chat-list --as bot --json
# 或建一个只有你和机器人的单聊群/测试群
```

## MCP 工具

| 工具 | 作用 |
|------|------|
| `lark_chat_watch` | 阻塞等待你在飞书发的新消息，返回为「用户输入」prompt |
| `lark_chat_send` | 把 AI 完整回复发到飞书（超长自动分片） |
| `lark_chat_helper` | `status` / `history` / `peek` / `clear` / `help` |

### 推荐使用方式

在 Cursor 里让 Agent 保持循环：

```text
/lark_chat_watch → 处理飞书消息 → lark_chat_send 回复 → 再 watch
```

或提示词：

```text
接入飞书对话：先 lark_chat_helper action=status 确认连通，然后循环 lark_chat_watch 等待我的飞书消息并用 lark_chat_send 回复。
```

## 纯 CLI 管道模式（不用 MCP）

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
node cli-bridge.mjs
```

- **stdin 每行** → 发到飞书
- **飞书新消息** → stdout 输出 NDJSON

```json
{"direction":"inbound","text":"你好","sender":"ou_xxx","messageId":"om_xxx","at":"..."}
```

适合你自己写脚本把 stdout 喂给 CLI 输入。

## 环境变量

| 变量 | 必填 | 说明 |
|------|------|------|
| `LARK_CHAT_ID` | 是 | 飞书会话 ID（`oc_` 开头） |
| `LARK_AS` | 否 | `bot`（默认）或 `user` |
| `LARK_PEER_OPEN_ID` | 否 | 只接收该用户消息（群里过滤其他人） |
| `LARK_INBOX_FILE` | 否 | 收件箱持久化路径 |
| `LARK_CLI_INJECT_PATH` | 否 | 入站消息写入 JSON 文件，供外部工具读取 |
| `LARK_CHUNK_SIZE` | 否 | 长消息分片大小，默认 4000 |

## 与 agents-chat-mcp 的区别

| | agents-chat-mcp | lark-chat-mcp |
|--|-----------------|---------------|
| 场景 | 多 Agent 协作 + 可选飞书旁路 | **你 ↔ AI** 个人对话延伸 |
| 身份 | 多个 agent 名 + 一个 bot | 单通道，无 agent 名前缀 |
| 飞书显示 | `[leader] ...` | **原文完整同步** |
| 复杂度 | ChatRoom + 桥接 | 收件箱 + 3 个工具 |

## 前置条件

1. `lark-cli auth status` → bot `ready`
2. 机器人已在目标群 / 会话中
3. 开发者后台订阅 `im.message.receive_v1` 并发布应用

## 可视化联调

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
npm run test-proxy
# 浏览器打开 tests/test_lark.html
```

测试页覆盖：lark-cli 直调、原始事件 SSE、收件箱 SSE、`/chat/send` / `/chat/watch`（模拟 MCP 工具）、E2E 出站验证。

联调步骤见 **[docs/hand-off.md](docs/hand-off.md)**。

## 测试

```bash
npm test
```
