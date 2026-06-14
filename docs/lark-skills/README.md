# Agent Skills 总览

本文档目录 `docs/skills/` 包含 27 个飞书（Lark）相关 Agent Skill 及中文选型指南，供 Agent 与开发者查阅。

## 概述

这些 Skill 均基于 **lark-cli** 命令行工具，教 AI Agent 如何通过 CLI 完成飞书各产品域的操作。每个 Skill 对应一份 `SKILL.md` 及若干 reference 文档，存放在 `docs/skills/<skill-name>/` 下。

**统一前置条件：**

- 安装 `lark-cli` 并完成配置（`lark-cli config init`）
- 绝大多数 Skill 开始前需先阅读 [`lark-shared`](./lark-shared/SKILL.md)（认证、身份切换、权限处理）
- 用户资源类操作默认使用 `--as user`；应用级自动化使用 `--as bot`

## 技能分类

| 分类 | 技能 | 数量 |
|------|------|------|
| [基础与工具](./01-基础与工具.md) | lark-shared、lark-openapi-explorer、lark-skill-maker、lark-event | 4 |
| [沟通协作](./02-沟通协作.md) | lark-im、lark-mail、lark-contact | 3 |
| [文档与知识](./03-文档与知识.md) | lark-doc、lark-drive、lark-markdown、lark-wiki、lark-whiteboard、lark-slides | 6 |
| [表格与数据](./04-表格与数据.md) | lark-base、lark-sheets | 2 |
| [日历与会议](./05-日历与会议.md) | lark-calendar、lark-vc、lark-vc-agent、lark-minutes、lark-note | 5 |
| [任务与组织](./06-任务与组织.md) | lark-task、lark-approval、lark-okr、lark-attendance | 4 |
| [应用开发](./07-应用开发.md) | lark-apps | 1 |
| [组合工作流](./08-组合工作流.md) | lark-workflow-meeting-summary、lark-workflow-standup-report | 2 |

## 全量技能清单

| 技能名 | 中文名称 | 一句话说明 | 版本 |
|--------|----------|------------|------|
| lark-shared | 共享基础 | lark-cli 认证、身份、权限与全局规则 | 1.0.0 |
| lark-openapi-explorer | OpenAPI 探索 | 从官方文档库挖掘未封装的飞书 API | 1.0.0 |
| lark-skill-maker | Skill 制作器 | 将飞书 API 封装为可复用 Skill | 1.0.0 |
| lark-event | 实时事件 | 订阅并消费飞书实时事件流（NDJSON） | 1.0.0 |
| lark-im | 即时通讯 | 收发消息、群聊、表情、文件、置顶等 | 1.0.0 |
| lark-mail | 邮箱 | 起草/发送/搜索邮件、文件夹、标签、规则 | 1.0.0 |
| lark-contact | 通讯录 | 姓名/open_id 互查、个人状态 | 1.0.0 |
| lark-doc | 云文档 | 读取/创建/编辑 Docx/Wiki 文档（v2 API） | 2.0.0 |
| lark-drive | 云空间 | 上传下载、导入、搜索、评论、版本管理 | 1.0.0 |
| lark-markdown | Markdown 文件 | Drive 中原生 .md 文件的读写与 diff | 1.2.1 |
| lark-wiki | 知识库 | 知识空间、节点、成员管理 | 1.0.1 |
| lark-whiteboard | 画板 | 查看/导出/编辑云文档画板 | 1.0.0 |
| lark-slides | 幻灯片 | 创建/编辑飞书演示文稿 | 1.0.0 |
| lark-base | 多维表格 | Base 表、字段、记录、视图、仪表盘等 | 1.2.2 |
| lark-sheets | 电子表格 | 工作表、单元格、图表、透视表等 | 2.0.0 |
| lark-calendar | 日历 | 日程、会议室、忙闲、RSVP | 1.0.0 |
| lark-vc | 视频会议（会后） | 历史会议搜索、纪要、妙记、参会人 | 1.0.0 |
| lark-vc-agent | 视频会议（会中） | 机器人代入会、会中实时事件 | 1.0.0 |
| lark-minutes | 妙记 | 妙记搜索、上传、下载、说话人替换 | 1.0.0 |
| lark-note | 会议纪要直查 | 已知 note_id 时查纪要详情与逐字稿 | 1.0.0 |
| lark-task | 任务 | 待办、清单、子任务、智能体 | 1.0.0 |
| lark-approval | 审批 | 待办/已办审批、同意/拒绝/转交 | 1.1.0 |
| lark-okr | OKR | 目标、关键结果、进展记录 | 1.0.0 |
| lark-attendance | 考勤 | 查询自己的打卡记录 | 1.0.0 |
| lark-apps | 妙搭应用 | 本地/云端/HTML 应用开发与部署 | 1.0.0 |
| lark-workflow-meeting-summary | 会议纪要工作流 | 汇总时间范围内会议并生成报告 | 1.0.0 |
| lark-workflow-standup-report | 日程待办工作流 | 生成指定日期的日程与待办摘要 | 1.0.0 |

## 快速选型指南

### 按用户意图选 Skill

```
用户想做什么？
│
├─ 发消息 / 查聊天记录 / 建群          → lark-im
├─ 写邮件 / 查收件箱                   → lark-mail
├─ 找人（姓名 ↔ open_id）             → lark-contact
│
├─ 读/写飞书文档                       → lark-doc
├─ 云盘文件 / 导入 / 搜索              → lark-drive
├─ 原生 .md 文件                       → lark-markdown
├─ 知识库节点 / 空间                   → lark-wiki
├─ 画板                                → lark-whiteboard
├─ PPT / 幻灯片                        → lark-slides
│
├─ 多维表格 / Base                     → lark-base
├─ 电子表格 / Sheets                   → lark-sheets
│
├─ 约会议 / 查日程 / 订会议室           → lark-calendar
├─ 查已结束会议 / 纪要 / 妙记           → lark-vc
├─ 机器人入会 / 会中动态               → lark-vc-agent
├─ 妙记列表 / 上传音视频               → lark-minutes
├─ 已知 note_id 查纪要                 → lark-note
│
├─ 飞书任务 / 待办清单                 → lark-task（≠ 妙记待办、≠ 审批待办）
├─ 审批待办 / 同意拒绝                 → lark-approval
├─ OKR                                 → lark-okr
├─ 考勤打卡                            → lark-attendance
│
├─ 开发/部署妙搭应用                   → lark-apps
├─ 整理周报会议纪要                    → lark-workflow-meeting-summary
├─ 今天日程+待办摘要                   → lark-workflow-standup-report
│
├─ 实时事件监听（机器人）              → lark-event
├─ 现有 Skill 无法满足                 → lark-openapi-explorer
└─ 封装新 Skill                        → lark-skill-maker
```

### 常见歧义路由

| 用户说 | 正确 Skill | 错误选择 |
|--------|-----------|----------|
| 待办 / todo | 先判断语境 | 不要一律走 lark-task |
| 妙记里的待办 | lark-minutes | ❌ lark-task |
| 审批待办 | lark-approval | ❌ lark-task |
| 飞书任务 / 任务清单 | lark-task | — |
| 昨天的会议 | lark-vc | ❌ lark-calendar（会漏即时会议） |
| 未来日程 / 约会议 | lark-calendar | — |
| 本地 Excel 导入 Base | lark-drive `+import` | ❌ 直接 lark-base |
| 本地 .md 导入 docx | lark-drive `+import` | ❌ lark-markdown |
| wiki URL 解包底层类型 | lark-drive `+inspect` | — |

## 技能依赖关系

```mermaid
graph TD
    shared[lark-shared<br/>共享基础]
    
    shared --> im[lark-im]
    shared --> mail[lark-mail]
    shared --> contact[lark-contact]
    shared --> doc[lark-doc]
    shared --> drive[lark-drive]
    shared --> base[lark-base]
    shared --> sheets[lark-sheets]
    shared --> calendar[lark-calendar]
    shared --> task[lark-task]
    shared --> vc[lark-vc]
    
    contact --> im
    contact --> calendar
    
    doc --> sheets
    doc --> base
    doc --> note[lark-note]
    doc --> whiteboard[lark-whiteboard]
    
    drive --> doc
    drive --> markdown[lark-markdown]
    drive --> wiki[lark-wiki]
    drive --> base
    
    vc --> minutes[lark-minutes]
    vc --> note
    vc --> vcagent[lark-vc-agent]
    
    calendar --> standup[lark-workflow-standup-report]
    task --> standup
    
    vc --> meeting[lark-workflow-meeting-summary]
    
    openapi[lark-openapi-explorer] --> shared
    skillmaker[lark-skill-maker] --> shared
    skillmaker --> openapi
```

## 目录结构

```
docs/skills/
├── README.md              # 本文件（选型总览）
├── 01-基础与工具.md … 08-组合工作流.md   # 中文分类指南
├── lark-shared/           # 各 Skill 目录
│   ├── SKILL.md
│   └── references/
├── lark-im/
└── …（共 27 个 lark-* 目录）
```

| 类型 | 路径 |
|------|------|
| Skill 主文件 | `docs/skills/<name>/SKILL.md` |
| 命令参考 | `docs/skills/<name>/references/` |
| 场景/路由文档 | `docs/skills/<name>/scenes/` 或 `routes/` |

## 分类详解

各分类的详细中文说明见：

- [01 - 基础与工具](./01-基础与工具.md)
- [02 - 沟通协作](./02-沟通协作.md)
- [03 - 文档与知识](./03-文档与知识.md)
- [04 - 表格与数据](./04-表格与数据.md)
- [05 - 日历与会议](./05-日历与会议.md)
- [06 - 任务与组织](./06-任务与组织.md)
- [07 - 应用开发](./07-应用开发.md)
- [08 - 组合工作流](./08-组合工作流.md)
