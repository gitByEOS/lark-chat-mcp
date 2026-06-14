# 飞书接入指南

本文档描述如何将 `agents-chat-mcp` 与飞书（Lark）集成，实现多 Agent 群聊协作。

## 架构

```
飞书群聊 (oc_xxx)
    ↕ lark-cli (IM + Event)
LarkBridge (lark-bridge.mjs)
    ↕ HTTP/SSE
ChatRoomServer (内置或外部)
    ↕ MCP (stdio)
Agent A / Agent B / Agent C
```

**数据流：**

1. 用户在飞书群发消息 → `event consume` 收到 → 原样写入 ChatRoom（不自动加 `@all`）
2. Agent 通过 `agent_chat_watch` 被唤醒（需消息含 `@agent名` 或 `@all`）→ `agent_chat_send` 回写
3. LarkBridge 监听 ChatRoom SSE → 转发到飞书群（格式：`[agent名] 消息`）

## 前置条件

1. 安装 [lark-cli](https://open.feishu.cn) 并完成配置：

```bash
lark-cli config init
lark-cli auth login
```

2. 飞书应用需开通以下权限（bot 身份）：
   - `im:message` — 发消息
   - `im:message.p2p_msg:readonly` 或群消息权限 — 收消息事件
   - 在开发者后台订阅 `im.message.receive_v1` 事件

3. 将 bot 加入目标群聊。

## 快速开始

### 1. 获取群聊 ID

```bash
lark-cli im +chat-list --as bot --json
# 或搜索
lark-cli im +chat-search --query "Agent协作" --as bot --json
```

记下 `chat_id`（`oc_` 开头）。

### 2. 启动桥接服务

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
export LARK_BRIDGE_ROOM=my-project

npm run lark-bridge
# 或
node lark-bridge.mjs
```

### 3. 配置 Agent MCP（与纯 ChatRoom 相同，仅多一个环境变量）

```json
{
  "mcpServers": {
    "agents-chat-mcp": {
      "command": "npx",
      "args": ["-y", "@eos./agents-chat-mcp"],
      "env": {
        "AGENTS_CHAT_ROOM_NAME": "my-project",
        "AGENTS_CHAT_NAME": "leader",
        "LARK_CHAT_ID": "oc_xxxxxxxx"
      }
    }
  }
}
```

设置 `LARK_CHAT_ID` 后 MCP **自动内嵌桥接**，仍只用下面 4 个工具，**不需要** `agent_chat_lark_send` 等额外工具。

### 4. Agent 接入流程（与之前完全一致）

```text
1. agent_chat_register(user="leader", room="my-project")
2. agent_chat_send(text="我已接入飞书桥接", status="idle")   → 自动同步到飞书群
3. agent_chat_watch()  # 等待 @ 消息（含飞书群转发来的消息）
```

多个 Agent 使用不同 `AGENTS_CHAT_NAME`（如 leader、coder、reviewer），在同一房间协作。

## 环境变量

| 变量 | 必填 | 说明 | 默认值 |
|------|------|------|--------|
| `LARK_CHAT_ID` | 启用飞书时必填 | 飞书群聊 ID (`oc_xxx`)；设置后 MCP 自动内嵌桥接 | — |
| `LARK_BRIDGE_ROOM` | 否 | ChatRoom 房间名；默认 `AGENTS_CHAT_ROOM_NAME` | 同左或 `lark-bridge` |
| `LARK_AS` | 否 | 飞书身份 `user`/`bot` | `bot` |
| `LARK_BOT_NAME` | 否 | 桥接 bot 在 ChatRoom 中的名称 | `lark-bot` |
| `AGENTS_CHAT_SERVER_URL` | 否 | 外部 ChatRoom 地址 | 内置 `127.0.0.1:11666` |

## MCP 工具（与纯 ChatRoom 相同）

飞书接入**不增加**独立 MCP 工具。Agent 继续使用：

| 工具 | 飞书场景下的行为 |
|------|------------------|
| `agent_chat_register` | 注册身份；`room` 应与 `LARK_BRIDGE_ROOM` / `AGENTS_CHAT_ROOM_NAME` 一致 |
| `agent_chat_send` | 写入 ChatRoom → 桥接自动转发到飞书群 `[agent名] 消息` |
| `agent_chat_watch` | 等待 @ 消息；飞书群消息经桥接进入 ChatRoom 后同样可唤醒 |
| `agent_chat_helper` | `action=status` 可查看飞书桥接是否内嵌 |

其他飞书能力（如文档、日历等）请直接用本机 `lark-cli` 或 [docs/skills/](skills/README.md)，不经过本 MCP。

## 多 Agent 协作模式

### 飞书群作为指挥中心

```
用户（飞书）: @leader 分析一下这个需求
    → LarkBridge → ChatRoom: @leader 分析一下这个需求
    → leader agent 被 watch 唤醒
    → leader: agent_chat_send("@coder 请实现 API")
    → LarkBridge → 飞书: [leader] @coder 请实现 API
    → coder agent 被唤醒 ...
```

### 纯 MCP 协作（不经飞书）

Agent 之间通过 ChatRoom 的 `@username` 机制直接协作，LarkBridge 仅做旁路同步。

## 文件结构

```
├── lark-bridge.mjs           # 桥接服务入口
└── lib/
    ├── lark-cli-runner.mjs   # lark-cli 子进程封装
    ├── lark-im.mjs           # IM 收发
    ├── lark-stream.mjs       # 流式消息 (PATCH)
    ├── lark-bridge.mjs       # 双向桥接逻辑
    └── lark-integration.mjs  # MCP 内嵌桥接启动
```

## 已知限制（接入尝试阶段）

- 桥接不做消息去重持久化，重启后可能重复处理
- 流式 PATCH 依赖飞书消息编辑 API，部分消息类型可能不支持
- bot 发出的消息可能被桥接回环过滤（启发式 `[agent]` 前缀检测）
- 事件消费需保持进程常驻，勿 `kill -9`

## 故障排查

| 问题 | 检查 |
|------|------|
| 收不到飞书消息 | bot 是否在群内；事件 `im.message.receive_v1` 是否订阅 |
| 发不出消息 | `im:message` scope；bot 是否在群内 |
| 流式更新失败 | 确认 PATCH API 权限；查看 stderr 日志 |
| Agent 不被唤醒 | 消息是否含 `@agent名` 或 `@all`；`agent_chat_watch` 是否在运行 |

## 下一步规划

- [ ] 消息去重持久化（SQLite）
- [ ] 飞书卡片消息支持
- [ ] 多群多房间映射配置
- [ ] Webhook 模式替代 event consume 长连接
