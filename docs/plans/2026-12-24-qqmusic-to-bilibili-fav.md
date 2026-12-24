# QQ 音乐歌单转 Bilibili 收藏夹实现计划

## 1. 目标与核心流程

构建一个本地运行的 Web 应用，完成从 **QQ 音乐歌单** 到 **Bilibili 收藏夹** 的全流程迁移：

1. **双端扫码登录与大模型配置**
   - **QQ 音乐扫码登录**：基于 `ptlogin` 纯 HTTP 协议（参考 `D:\wwwwwwwwwwj\qq-music-api`）完成二维码生成、扫码状态轮询、OAuth 换取 `QQLogin` 凭证，以及 Android `QIMEI`/`GetSession` 引导与本地持久化（复用设备指纹避免触发 `20279` 设备上限）。
   - **Bilibili 扫码登录**：基于 B 站 Web 端扫码登录协议（参考 `D:\wwwwwwwwwwj\bilibili-api-collect-mirror`）完成二维码生成、轮询登录、提取 `SESSDATA` / `bili_jct` / `DedeUserID` 等 Cookie，并自动获取 `buvid3` / `buvid4`（防搜索 `-412` 风控）与 WBI 密钥。
   - **大模型 API 配置**：以 DeepSeek 为默认示例，支持配置 `base_url`、`api_key`、`model`、系统提示词（默认预填用户指定的完整提示词并支持重置）、每批匹配歌曲数、每首候选视频数，提供连通性测试与本地配置持久化。
2. **获取并单选 QQ 音乐歌单**
   - 合并拉取登录用户的 **自建歌单**（含「我喜欢」`dirId=201`，`GetPlaylistByUin`）与 **收藏歌单**（`CgiGetPlaylistFavInfo` 分页），按歌单 ID 去重并分类展示。
   - 支持单选目标歌单并预览歌单曲目列表（自有/私密/我喜欢走 `CgiGetDiss` 分页，收藏/官方/公开歌单走已认证 `uniform_get_Dissinfo` 分页）。
3. **B 站搜索 + 大模型智能选曲与对比**
   - 逐首使用 WBI 签名的 `/x/web-interface/wbi/search/type`（`search_type=video`）搜索候选视频（带请求节流与 HTML 标签清洗），收集标题、`bvid`、`aid`、点赞数、播放数、收藏数、UP 主与时长。
   - 按批次将歌曲与候选视频发送给用户配置的 OpenAI 兼容大模型，严格使用用户指定的 JSON 提示词；解析 JSON 并校验 `bvid` 归属（防模型幻觉）。
   - 通过 SSE 实时回传进度，最终输出完整的**搜索结果对比视图**（总曲目、已搜到、未搜到筛选；左右原曲与 B 站视频指标对比；支持查看候选列表手动替换、勾选导入项及对未匹配曲目修改关键词重搜）。
4. **创建 Bilibili 收藏夹并批量加入**
   - 默认以选中的 QQ 音乐歌单名作为收藏夹标题（自动提示并安全截断 B 站 20 字限制，支持用户自定义名称、简介、公开/私密，亦可选择导入已有收藏夹）。
   - 调用 `/x/v3/fav/folder/add` 创建收藏夹，随后按节流策略调用 `/x/v3/fav/resource/deal`（使用 `aid`、`type=2`、`add_media_ids`、`csrf=bili_jct`）逐首加入收藏夹，优雅处理「已收藏 `11201`」与「限流 `-799` 重试」，通过 SSE 展示导入结果并支持失败项重试与直达收藏夹。

---

## 2. 技术架构

| 层级 | 选型 | 说明 |
|---|---|---|
| 前端构建 | `vite@8` + `@vitejs/plugin-vue` | 满足 `vite@8 + vue3 + unocss` 要求，开发态 `/api` 代理到后端 |
| 前端框架 | `vue@3` (`<script setup lang="ts">`) | TypeScript 严格类型 + 响应式组合式 API |
| 样式方案 | `unocss` (`presetWind3` + `presetIcons` + `@iconify-json/lucide`) | 原子化样式 + 零额外依赖 SVG 图标 |
| 后端服务 | `hono` + `@hono/node-server` + `tsx` | 轻量 TypeScript API 服务（端口 `3001`），负责 Cookie/Header 代理、WBI 签名、SSE 推流与本地 `.data/` 持久化 |
| 二维码生成 | `qrcode` | 将 B 站扫码 URL 生成 Data URL 返回前端渲染 |
| 类型共享 | `shared/types.ts` | 前后端共享完整的 DTO、SSE 事件与配置类型 |

---

## 3. 目录结构规划

```text
QQMusic2BilibiliMusic/
├── docs/plans/
│   └── 2026-12-24-qqmusic-to-bilibili-fav.md
├── shared/
│   └── types.ts                         # 前后端共享接口与 SSE 事件类型
├── server/
│   ├── index.ts                         # Hono 服务入口与静态托管
│   ├── services/
│   │   ├── storage/
│   │   │   └── store.ts                 # .data/ 本地持久化（会话、设备、LLM配置）
│   │   ├── qqmusic/
│   │   │   ├── androidDevice.ts         # Android 设备指纹、QIMEI 加密、hash33
│   │   │   ├── bootstrap.ts             # ensureQimei & GetSession 引导
│   │   │   ├── musicuProtocol.ts        # musicu.fcg 认证请求封装
│   │   │   ├── ptlogin.ts               # QQ 纯 HTTP 扫码登录与凭证换取
│   │   │   ├── playlistService.ts       # 用户信息、自建/收藏歌单、分页歌曲拉取
│   │   │   └── index.ts                 # QQ 音乐模块统一导出与会话管理
│   │   ├── bilibili/
│   │   │   ├── wbi.ts                   # WBI mixin_key 与 w_rid 签名
│   │   │   ├── client.ts                # B站 Cookie/UA/Referer/buvid3 管理与请求封装
│   │   │   ├── authService.ts           # 二维码生成、轮询、用户信息 /nav
│   │   │   ├── searchService.ts         # WBI 视频搜索、标题清洗、可选精准点赞补全
│   │   │   ├── favService.ts            # 收藏夹列表、新建收藏夹、批量加入与限流重试
│   │   │   └── index.ts                 # B站模块统一导出
│   │   └── llm/
│   │       └── matcher.ts               # OpenAI 兼容 API 调用、默认提示词、批次匹配与 JSON 校验
│   └── routes/
│       ├── qqmusic.ts                   # /api/qq/*
│       ├── bilibili.ts                  # /api/bili/*
│       ├── llm.ts                       # /api/llm/*
│       └── transfer.ts                  # /api/transfer/match (SSE), /api/transfer/import (SSE), 单首重搜
├── src/
│   ├── main.ts
│   ├── App.vue
│   ├── styles/main.css
│   ├── api/client.ts                    # Fetch + SSE 流式客户端封装
│   ├── composables/
│   │   ├── useAuthAndConfig.ts          # QQ/B站登录轮询与大模型配置状态
│   │   └── useTransferFlow.ts           # 歌单选择、SSE匹配对比与收藏夹导入状态
│   └── components/
│       ├── AccountConfigPanel.vue       # QQ扫码 + B站扫码 + 大模型配置卡片区
│       ├── QrLoginModal.vue             # 通用扫码登录弹窗（支持过期一键刷新）
│       ├── PlaylistSelector.vue         # QQ 歌单单选列表 + 右侧歌曲预览
│       ├── MatchComparisonPanel.vue     # 匹配进度、统计筛选、原曲 vs B站视频对比表 & 候选切换
│       └── FavImportPanel.vue           # 收藏夹创建参数配置、SSE 导入进度与结果展示
├── tests/
│   └── core.test.ts                     # 核心纯逻辑定向单元测试（WBI、hash33、标题清洗、LLM JSON 校验）
├── index.html
├── package.json
├── tsconfig.json
├── tsconfig.server.json
├── uno.config.ts
└── vite.config.ts
```

---

## 4. API 契约概览

- **QQ 音乐 (`/api/qq/*`)**
  - `GET /api/qq/status`：当前登录态与用户资料
  - `POST /api/qq/qr/create`：生成 QQ 登录二维码（`qrId`, `imageDataUrl`, `expiresIn`）
  - `GET /api/qq/qr/poll?qrId=...`：轮询扫码状态（`waiting` / `scanned` / `confirmed` / `expired`）
  - `POST /api/qq/logout`：清除本地 QQ 登录凭证
  - `GET /api/qq/playlists`：获取全部自建（含我喜欢）与收藏歌单
  - `GET /api/qq/playlists/:id/songs?source=created|favorited&dirId=...`：分页拉取歌单完整歌曲列表
- **Bilibili (`/api/bili/*`)**
  - `GET /api/bili/status`：当前登录态与用户资料
  - `POST /api/bili/qr/create`：生成 B 站登录二维码（`qrcodeKey`, `imageDataUrl`, `url`）
  - `GET /api/bili/qr/poll?qrcodeKey=...`：轮询扫码状态并持久化 Cookie + `buvid3/4`
  - `POST /api/bili/logout`：清除本地 B 站凭证
  - `GET /api/bili/folders`：获取当前用户的收藏夹列表
- **大模型配置 (`/api/llm/*`)**
  - `GET /api/llm/config`：读取配置（回显 `baseUrl`, `model`, `systemPrompt`, `batchSize`, `candidateLimit`, `enrichLikes`, 本地保存的 `apiKey` 状态）
  - `PUT /api/llm/config`：保存配置
  - `POST /api/llm/test`：测试模型 API 连通性
- **迁移流程 (`/api/transfer/*`)**
  - `POST /api/transfer/match`（SSE 流）：接收歌单曲目与当前模型配置 → 逐首搜索 B 站候选 → 分批调用大模型筛选 → 流式推送 `progress` / `song_searched` / `batch_matched` / `complete` / `error`
  - `POST /api/transfer/research-song`：对单首曲目使用自定义关键词重新搜索 B 站候选（可选同时让大模型重选）
  - `POST /api/transfer/import`（SSE 流）：创建目标收藏夹（或复用指定 `mediaId`）→ 逐首调用 `/x/v3/fav/resource/deal` 加入视频 → 流式推送 `folder_ready` / `item_progress` / `complete` / `error`

---

## 5. 子代理并行执行分工

在主代理完成基础工程脚手架、依赖安装及 `shared/types.ts` + `server/services/storage/store.ts` 共享契约后，并行调度 3 个子代理：

1. **Subagent A（`QQMusic Backend Engineer`）**：负责 `server/services/qqmusic/*` 与 `server/routes/qqmusic.ts`，完整实现 QQ 扫码、设备引导、歌单与歌曲分页拉取。
2. **Subagent B（`Bilibili & LLM Backend Engineer`）**：负责 `server/services/bilibili/*`、`server/services/llm/matcher.ts`、`server/routes/{bilibili,llm,transfer}.ts` 与 `server/index.ts`，实现 B 站扫码/WBI/搜索/收藏夹、大模型匹配校验及 SSE 迁移接口。
3. **Subagent C（`Frontend UI Engineer`）**：负责 `src/*` 全部 Vue 3 + UnoCSS 页面、组件、状态与 SSE 交互体验。

最后由主代理统一检查集成点、编写 `tests/core.test.ts` 并执行定向类型检查、单元测试与生产构建验证。
