# lark-chat-mcp 首次配置指南

本文档只覆盖**飞书侧一次性配置**：`lark-cli`、开发者后台、建群。

装 MCP、日常工具用法、环境变量见 [README.md](../README.md)。

## 架构一览

| 方向 | 行为 |
|------|------|
| 飞书 → AI | `lark_chat_watch` 收消息，自动开 ack 流式卡 |
| AI → 飞书 | `lark_chat_stream` / `lark_chat_progress` 流式更新卡片 |

```
手机飞书 → lark-cli → lark-chat-mcp (MCP) → Cursor / Claude
```

---

## 前置条件

开始之前确认本机具备：

- macOS / Linux（Windows 未验证，原理相同）
- Node.js 18+
- [lark-cli](https://open.feishu.cn) 已安装
- 飞书开放平台有一个**企业自建应用**，且你能在[开发者后台](https://open.feishu.cn/app)管理它

---

## 第一步：配置 lark-cli

```bash
# 首次使用
lark-cli config init --new
lark-cli auth login          # 用户身份，用于建群、拉历史、模拟手机发消息
```

检查状态：

```bash
lark-cli auth status --json
```

期望：

| 身份 | 字段 | 期望值 |
|------|------|--------|
| bot | `identities.bot.status` | `ready` |
| user | `identities.user.status` | `ready`（建群、联调时需要） |

记下 user 身份是否 ready 即可；**MCP 建群**由 `lark_chat_session create` 自动处理，无需手抄 open_id。

---

## 第二步：飞书开发者后台

登录 [飞书开放平台](https://open.feishu.cn/app) → 选择你的应用。

### 2.1 开启机器人能力

「应用能力」→ 开启**机器人**。

### 2.2 申请权限（Scope）

在「权限管理」中至少开通：

| Scope | 用途 |
|-------|------|
| `im:message` | 机器人发消息（出站） |
| `im:message:readonly` 或群消息相关读权限 | 接收消息事件（入站） |
| `im:chat` / `im:chat:read` | 查看会话列表 |
| `im:chat:create` 或 `im:chat:create_by_user` | CLI / MCP `session(create)` 建群（可选） |

可用命令核对已授权 scope：

```bash
lark-cli auth scopes --json
```

### 2.3 开放事件

「开发配置」→ 「事件与回调」→ 打开 **`im.message.receive_v1`**（接收消息）。

### 2.4 发布应用

权限和事件改完后，在「版本管理与发布」中**创建版本并发布**。未发布时 `event consume` 通常收不到消息。

验证事件总线：

```bash
lark-cli event status --json
```

---

## 第三步：准备飞书会话

你需要一个**机器人已在群内**的飞书群聊。MCP 零 env，**不必** export `LARK_CHAT_ID`。

### 在飞书里建群

1. 飞书 App → **创建群聊**（名称自定，如「AI 对话」）
2. 群设置 → **添加成员** → 搜索并加入你的**机器人**（名称与开发者后台应用一致）
3. 在群里**随便发一条消息**，确认会话已激活

> bot 不在群里 = `watch` 永远收不到消息。`session(list)` / `session(find)` 只返回 bot **已加入**的群。

### 接入 MCP 之后（推荐）

配好 MCP 后不必记 `chat_id`，用工具即可：

| 工具 | 作用 |
|------|------|
| `session create name=群名` | 自动建群、拉入你与 bot、绑定监听（**最省事**） |
| `session find query=群名` | 搜已有群 → 再 `watch(chat_id=返回的 chatId)` |
| `session list` | 列出 bot 所在群 |

本节也可跳过，MCP 配好后直接 `session(create)` 即可。

---

## 第四步：装 MCP 并验收

**安装、MCP 配置、四工具、watch 循环、单实例** — 一律见 [README.md](../README.md)。

### 跑通 checklist

```
□ git clone && npm install && npm test
□ Cursor 配 mcp.json（server.mjs 绝对路径）→ 重载 → 批准 → 4 工具
□ Agent：session(create) 或 session(find) + watch
□ 手机飞书发消息 → Agent stream append + close 回复
```

要点：`watch` 超时（`timeout: true`）立即再调；全机只一个 `server.mjs`。

---

## 常见问题

| 现象 | 处理 |
|------|------|
| `identities.bot` 非 `ready` | 重做 `lark-cli auth login`，核对 `config` 绑定的应用 |
| 收不到消息 | 后台是否订阅 `im.message.receive_v1` 并**发布**；bot 是否在群内 |
| `watch 需要 chat_id` | `session(create)` 或 `session(find)` 后 `watch(chat_id=...)` |
| `watch` 超时但有新消息 | 另一 MCP 实例占事件总线；只留一个 `server.mjs` |
| MCP 未加载 | Cursor Settings → MCP → 批准；或 `agent mcp enable lark-chat-mcp` |
| `progress done=true` 报错 | watch 已开卡；用同一 `stream_id` 做 `stream append` + `close` |

```bash
lark-cli auth status --json
lark-cli event status --json
```

---
