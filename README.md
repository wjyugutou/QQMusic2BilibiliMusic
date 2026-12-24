# QQMusic2BilibiliMusic

将 **QQ 音乐歌单** 自动迁移为 **Bilibili 收藏夹** 的本地 Web 工具：支持双端扫码登录、B 站视频检索、大模型（DeepSeek 等 OpenAI 兼容 API）智能挑选高质量音乐视频、结果对比微调，以及按歌单名一键创建 B 站收藏夹并批量导入。

## 功能特性

- **QQ 音乐扫码登录**：内置 `ptlogin` 扫码流程，配合本地模拟 Android 设备信息（自动申请/缓存 `qimei` 与 `qimei36`）及 `musicu` 协议换票与凭据刷新；自动获取当前账号的**自建歌单**（含「我喜欢」）与**收藏歌单**，支持搜索筛选与曲目预览。
- **Bilibili 扫码登录**：支持 Web 端扫码登录、自动补齐 `buvid3`/`buvid4` 与 WBI 签名，降低搜索风控概率；登录状态过期可重新扫码。
- **大模型智能选曲**：支持 DeepSeek 或任意 OpenAI 兼容接口（可自定义 `Base URL`、`API Key`、`Model`、系统提示词、批次大小、每首候选视频数与精准点赞数开关），综合收藏数、点赞数、播放数与歌单/高质量分享特征选出最佳视频；解析阶段自动剔除 `<think>` 块与 Markdown 代码围栏，并校验 `bvid` 归属避免幻觉。
- **可视化对比与微调**：通过 SSE 实时展示检索与分批选曲进度；完成后清晰展示统计数据与对比表，支持「全选已匹配 / 取消全选」、手动切换候选视频、自定义关键词单首重搜（可选是否重新调用大模型）。
- **收藏夹创建与批量导入**：默认以 QQ 音乐歌单名创建新的 B 站收藏夹（超 20 字时提示并支持一键截断至 20 字，支持设置简介与公开/私密，也可切换导入到已有收藏夹）；逐首限流导入，完成后支持查看收藏夹链接与「一键重试失败项」。

## 技术栈

- **前端**：Vite 8 + Vue 3 + TypeScript + UnoCSS
- **后端**：Hono + `@hono/node-server` + TypeScript（通过 `tsx` 运行）
- **测试**：Vitest

> **为什么需要在本地启动后端？**
> QQ 音乐与 Bilibili 接口均存在浏览器 CORS 限制，且登录与操作接口需要读写 `Set-Cookie`（如 `qrsig`、`SESSDATA`、`bili_jct`、`buvid3`）、请求签名及自定义 `Referer` 头，无法在纯静态网页中直接调用。本工具在本地运行轻量 Node 后端（仅监听 `127.0.0.1`）代理请求，所有登录凭证、设备信息与 API Key 均仅保存在本地 `.data/` 目录（已加入 `.gitignore`），不会上传到任何第三方服务器。

## 环境要求

- **Node.js**：`>= 22.12.0`（Vite 8 要求 `^20.19.0 || >= 22.12.0`）
- **pnpm**：`>= 10`（项目锁文件基于 `pnpm 12`）

## 快速开始

### 1. 克隆并安装依赖

```bash
git clone <你的仓库地址>
cd QQMusic2BilibiliMusic
pnpm install
```

### 2. 启动项目

**方式一：开发模式（推荐，前后端热重载）**

```bash
pnpm dev
```

启动后访问：<http://localhost:5173>（Vite 会自动将 `/api` 代理到本地 `http://127.0.0.1:3001`）。

**方式二：生产构建后单端口运行**

```bash
pnpm build
pnpm start
```

启动后直接访问：<http://127.0.0.1:3001>（可通过环境变量 `PORT` 自定义端口，默认 `3001`）。

## 使用步骤

1. **第 1 步：账号登录与大模型配置**
   - 分别使用手机 QQ 与 Bilibili 客户端扫码登录（登录状态会持久化保存在本地 `.data/` 目录，重启无需重复扫码）。
   - 配置大模型 API（以 DeepSeek 为例：`Base URL` 填 `https://api.deepseek.com`，`Model` 填 `deepseek-chat`，填入你的 `API Key`），点击保存并可点击「测试连通性」验证。
   - 如需调整选曲偏好，可展开编辑系统提示词或点击「恢复默认提示词」。
2. **第 2 步：单选 QQ 音乐歌单**
   - 在歌单列表中浏览或搜索自建歌单（「我喜欢」及自建）与收藏歌单，单选目标歌单并预览/筛选曲目列表。
   - 确认后点击「开始 B 站搜索与大模型选曲」。
3. **第 3 步：查看搜索与选曲对比结果**
   - 等待实时搜索与分批选曲完成，查看总曲目、已匹配、未搜到统计数据及对比表格。
   - 可点击视频标题跳转 B 站试听，或点击「换候选」手动切换其他搜索结果；对未搜到或不满意的曲目可点击「重搜」修改关键词重新检索。
4. **第 4 步：创建 B 站收藏夹并批量导入**
   - 确认收藏夹名称（B 站限制最多 20 字，超长可一键截断）、简介及公开/私密设置，或切换为导入到已有收藏夹。
   - 点击开始导入，等待进度完成后可直接点击链接前往 B 站查看收藏夹；若个别曲目因网络或限流失败，可点击「一键重试失败项」。

## 配置说明

大模型与匹配参数在页面配置后会自动保存至 `.data/llm-config.json`：

| 字段 | 默认值 | 取值范围 | 说明 |
| --- | --- | --- | --- |
| `baseUrl` | `https://api.deepseek.com` | 合法 HTTP(S) URL | OpenAI 兼容接口地址，自动兼容带或不带 `/v1`、`/chat/completions` |
| `apiKey` | 空 | 字符串 | 大模型 API Key（必填后才能执行智能选曲） |
| `model` | `deepseek-chat` | 字符串 | 调用的模型名称 |
| `systemPrompt` | 内置音乐选曲提示词 | 非空字符串 | 指导模型按 JSON 返回每首歌选中的 `bvid` |
| `batchSize` | `10` | `1` ~ `30` | 每次请求交给大模型批量甄选的歌曲数量（建议 `8~15`） |
| `candidateLimit` | `8` | `3` ~ `20` | 每首歌从 B 站检索并保留的候选视频数 |
| `enrichLikes` | `false` | 布尔值 | 是否额外请求视频详情接口补全精准点赞数（更慢且更易触发风控） |

### 环境变量

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3001` | 后端监听端口（绑定地址固定为 `127.0.0.1`） |

## 常用脚本

| 命令 | 说明 |
| --- | --- |
| `pnpm dev` | 同时启动 Hono 后端（`:3001`）与 Vite 8 前端开发服务器（`:5173`） |
| `pnpm build` | 构建前端生产包至 `dist/` |
| `pnpm start` | 启动后端服务并托管已构建的 `dist/` 静态资源 |
| `pnpm run typecheck` | 运行前后端 TypeScript 类型检查（`tsc` + `vue-tsc`） |
| `pnpm test` | 运行核心逻辑单元测试（Vitest） |

## 项目结构

```text
QQMusic2BilibiliMusic/
├─ server/
│  ├─ index.ts                     # Hono 入口、路由挂载、dist 静态托管与本地监听
│  ├─ routes/
│  │  ├─ qqmusic.ts                # QQ 音乐登录、歌单与曲目接口
│  │  ├─ bilibili.ts               # Bilibili 登录与收藏夹列表接口
│  │  ├─ llm.ts                    # 大模型配置读写与连通性测试接口
│  │  └─ transfer.ts               # 搜索/选曲 SSE、单首重搜与收藏夹导入 SSE
│  └─ services/
│     ├─ qqmusic/                  # ptlogin 扫码、Android 设备与 qimei、musicu 协议、歌单拉取
│     ├─ bilibili/                 # 扫码登录、WBI 签名、buvid、视频搜索与收藏夹写入
│     ├─ llm/matcher.ts            # OpenAI 兼容调用、JSON/think 清洗与 bvid 归属校验
│     └─ storage/store.ts          # .data/ JSON 持久化读写
├─ shared/types.ts                 # 前后端共享类型与默认提示词常量
├─ src/
│  ├─ App.vue                      # 四步流程主界面
│  ├─ api/client.ts                # 前端 API 与 SSE 客户端封装
│  ├─ composables/                 # 账号/配置状态与迁移流程状态管理
│  └─ components/                  # 配置面板、扫码弹窗、歌单选择、匹配对比、导入面板
├─ tests/core.test.ts              # WBI 签名、标题清洗、LLM JSON 解析、ptlogin 工具单元测试
└─ docs/plans/                     # 实现计划与设计记录
```

## API 接口一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| `GET` | `/api/health` | 健康检查 |
| `GET` | `/api/qq/status` | 查询 QQ 音乐登录状态 |
| `POST` | `/api/qq/qr/create` | 生成 QQ 音乐登录二维码 |
| `GET` | `/api/qq/qr/poll?qrId=...` | 轮询 QQ 音乐扫码状态 |
| `POST` | `/api/qq/logout` | 退出 QQ 音乐登录 |
| `GET` | `/api/qq/playlists` | 获取自建与收藏歌单 |
| `GET` | `/api/qq/playlists/:id/songs` | 获取指定歌单曲目（支持 `source`、`dirId` 查询参数） |
| `GET` | `/api/bili/status` | 查询 B 站登录状态 |
| `POST` | `/api/bili/qr/create` | 生成 B 站登录二维码 |
| `GET` | `/api/bili/qr/poll?qrcodeKey=...` | 轮询 B 站扫码状态 |
| `POST` | `/api/bili/logout` | 退出 B 站登录 |
| `GET` | `/api/bili/folders` | 获取当前账号自建的 B 站收藏夹列表 |
| `GET` | `/api/llm/config` | 读取大模型配置 |
| `PUT` | `/api/llm/config` | 保存大模型配置 |
| `POST` | `/api/llm/test` | 测试大模型 API 连通性 |
| `POST` | `/api/transfer/match` | SSE 流式执行 B 站搜索与大模型分批选曲 |
| `POST` | `/api/transfer/research-song` | 使用自定义关键词重搜单首曲目 |
| `POST` | `/api/transfer/import` | SSE 流式创建/选择收藏夹并批量加入视频 |

## 限流与容错机制

- **B 站搜索**：默认按「歌名 + 歌手（最多前两位）」检索，若无结果自动间隔 `300ms` 后回退为仅用「歌名」检索；多首歌检索时默认间隔 `350ms`，每 15 首额外停顿 `900ms` 以降低风控概率。
- **收藏夹导入**：写入前若缺少 `aid` 会先通过 `bvid` 解析视频详情；每首视频间隔 `550ms`；遇到 B 站 `-799`（请求过于频繁）会自动等待 `2s` 并最多重试 2 次；已存在的视频（`11201`）标记为「已在收藏夹中」而非失败。
- **大模型输出容错**：自动剥离 `<think>...</think>` 与 Markdown 代码围栏，兼容顶层数组或 `{ results / data / items }` 包装对象，并确保返回的 `bvid` 属于该曲目候选列表。

## 本地持久化文件

运行时所有本地数据均位于 `.data/` 目录（已在 `.gitignore` 中忽略，请勿手动提交或外泄）：

- `.data/qq-device.json`：本地模拟 Android 设备标识及 `qimei`/`qimei36` 缓存
- `.data/qq-session.json`：QQ 音乐登录凭据与账号资料
- `.data/bili-session.json`：B 站 Cookie（含 `SESSDATA`、`bili_jct`、`buvid3`/`buvid4`）、WBI 密钥缓存与账号资料
- `.data/llm-config.json`：大模型接口地址、模型、提示词与匹配参数（含 API Key）

## 注意事项与常见问题

- **隐私与安全**：`.data/` 包含登录态与 API Key，迁移或分享项目时务必排除该目录。
- **收藏夹标题长度**：B 站限制收藏夹标题最多 20 个字符、简介最多 200 个字符；若歌单名超长，后端也会自动截断保护，前端第 4 步提供一键截断与手动编辑。
- **搜索结果为空或触发风控**：建议保持 `enrichLikes` 为关闭状态，并避免短时间内高频重复运行超大歌单；对个别未搜到或匹配不准的曲目，可在第 3 步使用「重搜」微调关键词。
- **扫码状态或接口返回 `-101` / `-111`**：表示 B 站登录态或 CSRF token 失效，回到第 1 步重新扫码登录即可。
- **端口冲突**：若 `3001` 已被占用，可通过 `PORT=3002 pnpm start` 指定其他端口；开发模式下需同步调整 `vite.config.ts` 的代理目标。
