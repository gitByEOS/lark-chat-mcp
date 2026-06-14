# lark-chat-mcp 使用指南

本文档面向**第一次接入**的开发者，从飞书应用配置、建会话、到 Cursor 里跑通全链路。不依赖任何既有测试群，所有 ID 需在你自己的环境里重新获取。

## 这个项目做什么

**让飞书成为你和 AI 对话的延伸**——双向同步，1:1，无 Agent 名前缀：

| 方向 | 行为 |
|------|------|
| 飞书 → AI | 你在飞书发的消息，通过 `lark_chat_watch` 进入 AI 输入 |
| AI → 飞书 | AI 的完整回复，通过 `lark_chat_send` 原文同步到飞书 |

```
手机飞书（你）
    ↕ lark-cli（收事件 / 发消息）
lark-chat-mcp
    ↕ MCP stdio 或 stdin/stdout 管道
Cursor / Claude / 自建脚本
```

两种运行模式：

| 模式 | 入口 | 适用 |
|------|------|------|
| **MCP** | `server.mjs` | Cursor、Claude Desktop 等 MCP 客户端 |
| **CLI 管道** | `cli-bridge.mjs` | 自建脚本，stdin 发、stdout 收 |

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

记下两个 ID，后面建群会用到：

```bash
lark-cli auth status --json
# identities.user.openId     → ou_xxxxxxxx（你的 open_id）
# appId                      → cli_xxxxxxxx（机器人 app_id）
```

认证细节见 [docs/lark-skills/lark-shared/SKILL.md](lark-skills/lark-shared/SKILL.md)。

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
| `im:chat:create` 或 `im:chat:create_by_user` | CLI 建群（可选） |

可用命令核对已授权 scope：

```bash
lark-cli auth scopes --json
```

### 2.3 订阅事件

「事件订阅」→ 添加 **`im.message.receive_v1`**（接收消息）。

### 2.4 发布应用

权限和事件改完后，在「版本管理与发布」中**创建版本并发布**。未发布时 `event consume` 通常收不到消息。

验证事件总线：

```bash
lark-cli event status --json
```

> **注意**：未启动 `test-proxy` / `server.mjs` 时，`status` 可能为 `not_running`——这是正常的。事件总线会在**第一个消费者**（`event consume`）启动时自动拉起，不必手动启动守护进程。

---

## 第三步：创建专属会话

旧群解散后需新建。推荐建一个**只有你和机器人**的私人群，避免群里其他人消息误入 AI 输入。

### 方式 A：飞书客户端手动建群（最简单）

1. 飞书 App → 创建群聊，命名如「AI 对话」
2. 群设置 → 添加成员 → 搜索并加入你的**机器人**
3. 群里随便发一条消息（激活会话）

### 方式 B：命令行建群

```bash
# 替换为你的 open_id 和 app_id
export MY_OPEN_ID=ou_xxxxxxxx
export BOT_APP_ID=cli_xxxxxxxx

lark-cli im +chat-create \
  --name "AI 对话" \
  --users "$MY_OPEN_ID" \
  --bots "$BOT_APP_ID" \
  --as user \
  --json
```

返回 `data.chat_id`（`oc_` 开头）即为 `LARK_CHAT_ID`，**无需再查 chat-list**：

```json
{
  "ok": true,
  "data": {
    "chat_id": "oc_xxxxxxxx",
    "name": "My-Cursor"
  }
}
```

### 获取 LARK_CHAT_ID

若手动建群、未从 create 拿到 ID：

```bash
lark-cli im +chat-list --as bot --json
# 或按群名搜索
lark-cli im +chat-search --query "AI 对话" --as bot --json
```

导出环境变量（**全程使用同一个 chat_id**）：

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
```

建议写入 `~/.bashrc` 或项目 `.env`（勿提交到 Git）。

---

## 第四步：安装项目

```bash
git clone <仓库地址> lark-chat-mcp   # 或直接进入已有目录
cd lark-chat-mcp
npm install
npm test    # 期望 5/5 通过
```

---

## 第五步：验证链路

按顺序验收，每步通过再进下一步。

### 5.1 出站：机器人能发消息

```bash
lark-cli im +messages-send \
  --chat-id "$LARK_CHAT_ID" \
  --text "lark-chat-mcp 出站测试 $(date '+%H:%M:%S')" \
  --as bot \
  --json
```

| 检查项 | 通过标准 |
|--------|----------|
| 命令返回 | `ok: true`，`message_id` 以 `om_` 开头 |
| 手机飞书 | 群里看到机器人消息 |

### 5.2 入站：飞书消息能进收件箱

**保持只有一个进程在消费事件**（`test-proxy` 与 `server.mjs` 不要同时跑）。

启动测试代理：

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
npm run test-proxy
```

stderr 应出现：

```text
Lark chat test proxy: http://127.0.0.1:11669
lark-test-proxy: inbox bridge chat=oc_xxx
[event] ready event_key=im.message.receive_v1
```

**方式 A — 手机飞书**：在群里用你的账号发 `入站测试`。

**方式 B — 命令行模拟**：

```bash
lark-cli im +messages-send \
  --chat-id "$LARK_CHAT_ID" \
  --text "入站测试 $(date '+%H:%M:%S')" \
  --as user \
  --json
```

验收（任选其一）：

```bash
# 阻塞等待一条入站（最多 30 秒）
curl -s "http://127.0.0.1:11669/chat/watch?timeout_ms=30000"

# 或只看队列状态
curl -s http://127.0.0.1:11669/chat/status
```

通过标准：返回的 `prompt` 含「【飞书消息】」和你的正文；代理 stderr 有 `lark-chat inbound: ... → inbox`。

> `senderName` 可能显示为 `ou_xxx`（open_id）而非昵称，不影响功能。

### 5.3 出站：模拟 AI 回复

```bash
curl -s -X POST http://127.0.0.1:11669/chat/send \
  -H 'Content-Type: application/json' \
  -d '{"text":"阶段四出站测试 — 完整原文同步"}'
```

手机飞书应看到**机器人**发的同正文（无 `[agent]` 前缀）。

### 5.4 可视化联调（可选）

浏览器打开项目内 `tests/test_lark.html`：

| 配置项 | 值 |
|--------|-----|
| Proxy | `http://127.0.0.1:11669` |
| chat_id | 你的 `LARK_CHAT_ID` |

侧边栏可逐项测 `/health`、`auth.status`、`/chat/watch`、`/chat/send`、E2E round-trip。

验证完成后**停掉 test-proxy**（`Ctrl+C` 或 `pkill -f lark-test-proxy`），再配置 MCP。

---

## 第六步：接入 Cursor（日常使用）

### 6.1 MCP 配置

Cursor → Settings → MCP → 添加：

```json
{
  "mcpServers": {
    "lark-chat-mcp": {
      "command": "node",
      "args": ["/绝对路径/lark-chat-mcp/server.mjs"],
      "env": {
        "LARK_CHAT_ID": "oc_xxxxxxxx",
        "LARK_AS": "bot"
      }
    }
  }
}
```

`args` 里的路径改为你本机 clone 目录的**绝对路径**。

### 6.2 告诉 Agent 怎么用

在对话里发送：

```text
接入飞书对话：
1. lark_chat_helper action=status 确认连通
2. 循环 lark_chat_watch 等待我的飞书消息
3. 每条消息处理完后用 lark_chat_send 把完整回复发到飞书
```

### 6.3 全链路验收

1. 确保 **没有** `npm run test-proxy` 在跑
2. Cursor 里 MCP 显示 `lark-chat-mcp` 已连接
3. 手机飞书发：`MCP 全链路测试`
4. Agent 被 `lark_chat_watch` 唤醒并回复
5. 手机收到 bot 的完整回复

### MCP 工具说明

| 工具 | 作用 |
|------|------|
| `lark_chat_watch` | 阻塞等待飞书新消息，返回带「【飞书消息】」的 prompt；超时返回 `timeout: true` |
| `lark_chat_send` | 把完整回复发到飞书；超过 4000 字自动分片为 `[1/n]`、`[2/n]`… |
| `lark_chat_helper` | `status` / `history` / `peek` / `clear` / `help` |

推荐循环：`watch` → 处理 → `send` → 再 `watch`。

---

## 第七步：CLI 管道模式（不用 MCP）

适合把飞书接到自建脚本或其它 CLI，不经过 Cursor。

```bash
export LARK_CHAT_ID=oc_xxxxxxxx
npm run cli-bridge
```

| 方向 | 接口 |
|------|------|
| 终端 → 飞书 | stdin 每行一条消息 |
| 飞书 → 终端 | stdout 输出 NDJSON，一行一条 |

入站示例：

```json
{"direction":"inbound","text":"你好","sender":"ou_xxx","senderId":"ou_xxx","messageId":"om_xxx","at":"2026-06-14T03:00:00.000Z"}
```

出站：在运行中的进程 stdin 输入一行文字即可。

---

## 环境变量

| 变量 | 必填 | 说明 |
|------|------|------|
| `LARK_CHAT_ID` | **是** | 飞书会话 ID（`oc_` 开头） |
| `LARK_AS` | 否 | `bot`（默认）或 `user` |
| `LARK_PEER_OPEN_ID` | 否 | 仅接收该用户消息；多人群时过滤其他人 |
| `LARK_INBOX_FILE` | 否 | 收件箱持久化路径 |
| `LARK_CLI_INJECT_PATH` | 否 | 入站消息写入 JSON 文件，供外部工具读取 |
| `LARK_CHUNK_SIZE` | 否 | 长消息分片大小，默认 4000 |
| `LARK_TEST_PROXY_PORT` | 否 | 测试代理端口，默认 11669 |

### 多人群场景

若必须在有多人的群里使用，建议设置：

```bash
export LARK_PEER_OPEN_ID=ou_xxxxxxxx   # 你的 open_id
```

只有该用户的消息会进入 inbox，其他人发言被忽略。

---

## 常见问题

| 现象 | 处理 |
|------|------|
| `LARK_CHAT_ID is required` | 未设置环境变量；MCP 配置的 `env` 里补上 `LARK_CHAT_ID` |
| `identities.bot.status` 不是 `ready` | 检查 `lark-cli config` 是否绑定正确应用 |
| `event status` 显示 `not_running` | 正常；启动 test-proxy 或 server.mjs 后会自动拉起事件总线 |
| `event consume` 收不到消息 | 后台是否订阅 `im.message.receive_v1` 并**发布**应用 |
| 有事件但 inbox 为空 | `LARK_CHAT_ID` 是否与发消息的群一致；是否设了错误的 `LARK_PEER_OPEN_ID` |
| 同一条消息进 inbox 两次 | 多个进程同时在消费事件；只保留一个 `test-proxy` 或 `server.mjs` |
| bot 回复又触发入站 | 正常会被 `markSent` 过滤；若仍出现，检查是否有第二个监听进程 |
| MCP 与 test-proxy 冲突 | 测 MCP 前先停 `npm run test-proxy` |
| 出站成功、入站失败 | 优先查事件订阅和发布；`lark-cli event status --json` 看 `received` 是否增长 |

排查命令速查：

```bash
lark-cli auth status --json
lark-cli auth scopes --json
lark-cli event status --json
lark-cli im +chat-list --as bot --json
npm test
```

---

## 项目文件索引

| 路径 | 用途 |
|------|------|
| [server.mjs](../server.mjs) | MCP 服务入口 |
| [cli-bridge.mjs](../cli-bridge.mjs) | stdin/stdout 管道 |
| [tests/lark-test-proxy.mjs](../tests/lark-test-proxy.mjs) | 浏览器联调代理 |
| [tests/test_lark.html](../tests/test_lark.html) | 可视化测试页 |
| [README.md](../README.md) | 项目概览与 API 摘要 |

---

## 推荐执行顺序（ checklist ）

```
□ lark-cli config init + auth login
□ 开发者后台：机器人 + 权限 + im.message.receive_v1 + 发布
□ 建群并拉入机器人，拿到 LARK_CHAT_ID
□ npm install && npm test
□ CLI 出站：+messages-send --as bot → 手机收到
□ npm run test-proxy → 入站 /chat/watch 有消息
□ /chat/send → 手机收到 bot 回复
□ 停 test-proxy → 配 Cursor MCP → 手机发消息 → Agent 回复
```

全部打勾即可日常使用。
