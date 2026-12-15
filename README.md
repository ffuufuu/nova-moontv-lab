# Nova 影库

<div align="center">
  <img src="public/logo.png" alt="Nova 影库" width="120">
</div>

> 🎬 **Nova 影库** 是基于 [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus)（CC BY-NC-SA 4.0）二次开发的影视聚合播放器。它在原版基础上裁掉了漫画、电子书这类用不上的模块，把力气放在多源聚合搜索、播放稳定性、画质/声音处理和双线路部署上。

> ⚠️ 本仓库是个人自用的定制分支，**不持续跟随上游更新**，当前停在 `v1.7.1`。不提供公开服务、不分发镜像、不接受功能请求。

<div align="center">

![Version](https://img.shields.io/badge/version-1.7.1-2ea043)
![Next.js](https://img.shields.io/badge/Next.js-14-000?logo=nextdotjs)
![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3-38bdf8?logo=tailwindcss)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![Docker](https://img.shields.io/badge/Docker-ready-blue?logo=docker)
![Cloudflare](https://img.shields.io/badge/Cloudflare_Workers-D1-F38020?logo=cloudflare)
![License](https://img.shields.io/badge/License-CC_BY--NC--SA_4.0-lightgrey)

</div>

---

## 🗺 目录

- [这是什么](#这是什么)
- [相对上游做了什么](#相对上游做了什么)
- [功能特性](#功能特性)
- [技术栈](#技术栈)
- [两条线路](#两条线路)
- [部署](#部署)
- [数据迁移：VPS → Cloudflare](#数据迁移vps--cloudflare)
- [版本策略](#版本策略)
- [文档索引](#文档索引)
- [环境变量](#环境变量)
- [常见问题](#常见问题)
- [安全与隐私提醒](#安全与隐私提醒)
- [License](#license)
- [致谢](#致谢)

---

## 这是什么

一台跑在自己服务器上的影视聚合站，接第三方采集站的接口做聚合搜索，点开就能在线看。

在上游 MoonTVPlus 的基础上按自己的使用习惯做了大幅裁剪：删掉用不上的模块，把搜索和播放的坑逐个填平，品牌改成「Nova 影库」，并配了一套自己的版本体系与上游同步工具链（现已冻结，见[版本策略](#版本策略)）。


## 🎉 相对上游做了什么

上游是「什么都能装」的全家桶，这里是按自己的用法重造了一遍。相对上游基线 `v227.1.0` 改了 **258 个文件（+20940 / −38876 行）**，自 `v1.0.0` 起累计 **106 个提交、16 个版本**（`v1.0.0` → `v1.7.1`）。

一句话概括：删掉用不上的模块，把搜索和播放的坑逐个填平，再补一套自己的工程体系与安全加固。

### 🗑 删掉的

| 模块 | 现状 |
|---|---|
| 漫画、电子书 | 浏览页、阅读器、TTS 与对应接口整块删除，残留的死文件已清掉 |
| 音乐库独立页面 | 专辑/歌单页面不再对外，只保留观影室的「一起听歌」与后台音乐源配置 |
| 原版 CI | 上游自带的多条自动构建流水线改为仅手动触发 |

**其它上游模块都还在**，别被以前的文档带偏：私人影库（OpenList / Emby / 小雅）、网盘、磁力、OPDS、Telegram 机器人、豆瓣评论、AI 评论、ACG/盘搜、TVBox、直播、弹幕（走公网接口）——入口都在，按需在后台开。

### ✨ 自己加的

#### 播放体验

- **全屏选集抽屉**（`src/components/FullscreenEpisodeDrawer.tsx`）：用 `createPortal` 挂到全屏元素上，解决全屏 API 下页面其他 DOM 会被排除的问题
- **播放与体验默认值**：后台统一配置 17 项播放/搜索默认值，站点启动时下发到客户端本地，本机已设置的项不受影响
- **播放器下方工具条开关**：后台可控制那排外部打开按钮的显隐
- **换源三件套**：连续 2 次致命错误自动换源、记住上次成功的源（`moontv:lastGoodSource`）、换源后集号对齐不再跳集
- **短剧竖屏模式**：短剧自动进入竖屏播放
- **画质面板**：播放器设置里的「画面」页，玻璃卡片分五块——画质增强（关 / 轻 / 标准 / 强）、网络自适应开关、画面风格（原色 / 清晰 / 影院 / 鲜艳 / 柔和 / HDR感 六档）、画面比例（原始 / 去黑边 / 铺满）、手动微调（亮度 / 对比度 / 饱和度，−30 ~ +30，叠加在风格档之上）。另有「按住看原画」临时露出原始视频做对比
- **网络自适应**：只看「前方缓冲秒数」，不读源也不测速。连续 6 秒低于 2 秒自动降一档增强，连续 10 秒高于 10 秒再升回，20 秒冷却、只压不升过你手选的档，状态行显示「标准→轻」
- **画质增强链**（`src/lib/cas-sharpen.ts`）：WebGL2 单 pass，顺序是去块 → 降噪 → 亮度锐化 → 双尺度结构 → 影调曲线 → 调色。输出保持视频原生分辨率不放大，手机也能开；只把已有的边缘做实，不无中生有补细节
- **画质链的降级与自愈**：帧耗时超预算自动关掉增强；跨域读不到帧自动退回 CSS 调色；手机切后台时 WebGL 上下文会被系统回收，丢失后所有绘制静默无效、画面永远停在最后一帧——现在监听 `webglcontextlost` 判断画面已死并静默重建整条链，外加 2.5 秒帧循环守护和回到前台的一次检查，不再需要退出重进或手动关画质；与 Anime4K 超分互斥
- **声音面板**：人声增强（中频 +6dB + 压缩器）、音量增益（原声 / +6dB / +12dB，末端挂限幅器防破音）、音画同步（音频延后 0～2000ms，音频快于画面时用）。实现是 Web Audio，而 `createMediaElementSource` 一旦调用就不可回退——所以只在 `AudioContext` 确认 `running` 之后才接管音频，跑不起来就放弃这一轮、等下一次点击再试，否则会没声音同时画面全黑（12-14 踩过）
- **品牌统一**：站点名、AI 人设、邮件模板等全部改为「Nova 影库」

#### 版本体系

- **单一真值版本号**：`src/lib/version.ts` / `VERSION.txt` / `package.json` 三处由构建期校验，一次上线一个版本（功能 minor+1、纯修 patch+1、架构 major+1）
- **项目纪事**：`PROJECT-HISTORY.md` 记每次上线的版本、提交、构建号与实测数据，连踩过的坑都逐条编号（目前 24 条）

#### 双线路部署

- **Kvrocks 主站**：Docker 双容器（core + kvrocks），三条命令起站，数据全在卷里，容器随便重建
- **Cloudflare Workers 备用线路**：`wrangler.toml` + `cloudflare-worker.ts` + `.github/workflows/auto-deploy.yml`（推 `main` 自动构建部署，发布源是公开仓 `nova-moontv-lab`），OpenNext 打包，免费版可跑，静态资源走 Assets、数据存 D1
- **D1 数据同步**：`scripts/d1-export.py` / `scripts/d1-sync.py`，VPS → Cloudflare 单向灌数据，幂等、只搬四类、带结构兜底

#### 上游同步工具链（历史保留）

- `sync/` + `.github/workflows/upstream-watch.yml`：比对上游，有更新且不冲突就推分支开 PR，冲突则开 issue，**绝不直接动 main**（仓库已冻结，自动巡检 2026-12-14 起停用，只在 Actions 里手动 Run）；`upstream-sync.sh --apply` 做白名单路径三方合并，冲突整体回滚
- 现已在 `v1.7.1` 冻结，只留安全补丁与救火两条通道，见「[版本策略](#版本策略)」

#### 安全加固

- **Turnstile**：登录、注册双开关，Cloudflare 侧零代码
- **WAF 自定义规则 5 条**（免费版上限）：扫描器 IP 拦截、敏感路径 / 工具 UA / 异常方法合并拦截、外站 referer 访问 API 走质询、`cf.threat_score` 评分兜底
- **方法白名单修事故**：规则最初只放行 GET/POST/HEAD/OPTIONS，把删除播放记录的 `DELETE` 挡成 403，扩到 GET/POST/HEAD/OPTIONS/DELETE/PUT/PATCH 后恢复
- **关闭 `workers.dev` 泛域名与预览 URL**：只走自有域名路由，`wrangler.toml` 里写死，防止每次部署被重新打开
- **Worker 实时问题告警**：运行时报错直接发邮件，不用等「某天想起来打开看看」
- **去掉技术栈指纹**：响应头移除 `x-powered-by`

### ⚡ 搜索与稳定性（实测数据）

| 改动 | 位置 | 效果 |
|---|---|---|
| 单源搜索超时 20s → 8s，脚本源 6s | `src/app/api/search/route.ts` | 一个慢源不再拖住整次搜索 |
| 搜索结果按源截断 | 同上 | 单次响应 1.03MB → 302KB |
| 死源降权与冷却 | `src/lib/source-health.ts` | 连续 3 次失败的源冷却 10 分钟 |
| 源健康分持久化（kvrocks） | 同上 | 重启容器不丢冷却状态 |
| 搜索结果共享缓存（5 分钟 / 50 条 LRU） | `src/lib/search-result-cache.ts` | 重复搜索 0.04s 返回（首次 2–3s） |
| 源排序按「权重 × 健康分 × 耗时 EMA」 | `src/lib/source-health.ts` | 快的、稳的源先返回结果 |
| 豆瓣 4s 超时 + 上次好数据兜底 | `src/app/api/douban*/route.ts` | 首页不再因为豆瓣抽风整块空白 |
| 播放缓冲上调 + HLS 重试加密 | `src/app/play/page.tsx` | 卡顿明显减少 |
| 连续 2 次致命错误自动换源 | 同上 | 单源挂掉自动切到下一个 |
| 记住上次播放成功的源 | 同上（localStorage `moontv:lastGoodSource`） | 同一部片下次直接走好用的源 |
| 换源集号对齐 | 同上 | 换源后不再跳集错位 |
| 海报/封面本地磁盘缓存 | `src/app/api/image-proxy/route.ts` | 10 张海报 6.22s → 0.10s（第二次全命中） |

## ✨ 功能特性

- 🔍 **多源聚合搜索**：接多个苹果CMS 采集站，一次搜索返回全源结果，默认按「标题 + 类型 + 年份」聚合成一张卡，卡内列多源
- ▶️ **在线播放**：ArtPlayer + HLS.js，支持换源、选集、倍速、画面比例
- 🎚 **画质 / 声音面板**：六档画面风格 + 手动微调 + 网络自适应；人声增强、音量增益、音画同步
- 📑 **全屏选集抽屉**：腾讯视频式的右侧抽屉，4 列方块网格，按 50 集分段标签
- 📱 **短剧竖屏模式**：短剧自动进入竖屏播放
- 🎭 **观影室**：多人同步观影、进度同步
- 🙋 **求片**：提交想看的片子，后台处理
- ❤️ **收藏 / 继续观看**：进度多端同步
- 📺 **电视直播 / 网络直播**：分组浏览、自动测速
- 🏆 **豆瓣榜单 / 追番订阅**
- 📡 **TVBox 订阅**：`/api/tvbox` 输出订阅配置（token 保护）
- 👤 **注册体系**：邀请码、扫码登录、OIDC、Turnstile 人机验证
- ⚙️ **后台管理**：站点配置、视频源配置、用户管理、播放与体验默认值、AI 设定（AI 问片开关与模型）
- 🗓 **番剧时刻表**：AniList / Bangumi / YUC 三种数据源可选，按周展示当季新番更新时间
- 🏷 **版本号展示**：用户菜单底部显示 `v1.7.1`（原「上游更新看板」已下线，见下方说明）

### 注意：部署后项目为空壳项目，无内置播放源和直播源，需要自行收集

<details>
  <summary>点击查看项目截图</summary>
  <img src="docs/screenshots/screenshot1.png" alt="项目截图" style="max-width:600px">
  <img src="docs/screenshots/screenshot2.png" alt="项目截图" style="max-width:600px">
  <img src="docs/screenshots/screenshot3.png" alt="项目截图" style="max-width:600px">
</details>

### 请不要在 B站、小红书、微信公众号、抖音、今日头条或其他中国大陆社交平台发布视频或文章宣传本项目

## 技术栈

| 分类 | 主要依赖 |
|---|---|
| 框架 | [Next.js 14](https://nextjs.org/) · App Router |
| 语言 | TypeScript 5 |
| 样式 | [Tailwind CSS 3](https://tailwindcss.com/) |
| 播放器 | [ArtPlayer](https://github.com/zhw2590582/ArtPlayer) · [HLS.js](https://github.com/video-dev/hls.js/) |
| 存储 | Kvrocks（主站）· Cloudflare D1（备用） |
| 部署 | Docker · Cloudflare Workers（`@opennextjs/cloudflare`）· EdgeOne Pages（上游自带，未验证） |
| CI | GitHub Actions |

## 两条线路

同一份代码，两套部署，各有各的定位。域名均为私有资产，此处不列出。

| 线路 | 存储 | 定位 | 实测首页 TTFB |
|---|---|---|---|
| **主站** | Kvrocks | 日常使用，性能优先 | **约 0.10s** |
| **备用** | Cloudflare D1 | 免服务器、异地访问、灾备 | **约 0.84s** |

备用线路走 Cloudflare Workers 免费版，不花一分钱，代价是慢。两边用同一套 SQL 迁移脚本同步数据，具体数字和取舍见「[方式二](#方式二cloudflare-workers--d1备用)」。

## 部署

镜像由 GitHub Actions 构建后推送到 GHCR。两条线路可以同时存在，互不影响。

### 方式一：Docker + Kvrocks（主站）

三条命令起站，完整流程见 **[docs/server-deploy.md](docs/server-deploy.md)**（装机、反向代理、备份、回滚、排错都在里面）。

```bash
mkdir -p /opt/moontvplus && cd /opt/moontvplus
curl -fsSL https://raw.githubusercontent.com/ffuufuu/nova-moontv-lab/main/docker-compose.yml -o docker-compose.yml
printf 'USERNAME=你的账号\nPASSWORD=你的密码\n' > .env && docker compose up -d
```

- 两个容器：`moontv-core`（3000）+ `moontv-kvrocks`（6666，不对外暴露）
- **数据全在 `kvrocks-data` 卷里**，应用容器随便重建，这个卷不能删
- **`USERNAME` 建站时定死，之后别改**：改了等于换了个新站长，旧播放记录看不见
- 升级：先 `docker tag ... rollback-prev` 留回滚点，再 `pull` + `up -d --force-recreate`
- 封面缓存 `./upstream/image-cache` 可整目录删除，会自动重建

### 方式二：Cloudflare Workers + D1（备用）

免费版就能跑，不需要服务器。整站打成一个 Worker，静态资源走 Assets，数据存 D1。

六步上线，完整流程见 **[docs/cloudflare-deploy.md](docs/cloudflare-deploy.md)**（建库、Token 权限、Secrets、建表、报错对照、验收清单都在里面）。

1. D1 → Create database，名字用 `moontv`（要和 `wrangler.toml` 里的 `database_name` 一致）
2. 把库的 `database_id` 写回 `wrangler.toml`（当前仓库里那份就是线上在用的）
3. Secrets 分两套，别混：**装机**（跑 `Deploy to Cloudflare`）要 6 个——`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`USERNAME`、`PASSWORD`、`NEXT_PUBLIC_STORAGE_TYPE=d1`、`D1_DATABASE_ID`；**日常部署**只要 `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`。要双仓同步再各加一个 `PRIVATE_SYNC_TOKEN` / `PUBLIC_SYNC_TOKEN`
4. 新库先手动跑一次 `Deploy to Cloudflare`（装机专用：跑完 16 个迁移、把站长补进 `users` 表），确认能登录；这一步只做一次
5. 之后日常只推 `main`，由 `自动部署（main 分支）` 构建部署；**别再用 `Deploy to Cloudflare`**，它会按当次 Secrets 重算 `wrangler.toml` 的 `[vars]`，上次填了这次没填的项会从线上消失（站点名、公告、TVBox token 这类）
6. Worker → Settings → Domains & Routes，绑自定义域名

- `D1_DATABASE_ID` **必须放 Secrets，不能放 Variables**，放错直接 `exit 1`
- 迁移必须全跑（16 个），少 `015_add_line_and_is_invalid.sql` 就写不进播放记录
- **别用后台自带的「数据导入」**，它在 Workers 上先清库再重建，失败还报成功

## 数据迁移：VPS → Cloudflare

从 Kvrocks 直接导成 SQL 灌进 D1，绕开应用内导入。仓库内脚本：

```bash
# 在 VPS 上执行：从 kvrocks 导出可直接灌 D1 的 SQL
bash scripts/d1-export.sh                 # 输出到 /opt/backup/moontv/d1-seed-<时间>.sql
python3 scripts/d1-export.py out.sql      # 或指定输出路径
```

灌进 D1 两种方式，选一个：

```bash
# A. 本地跑（推荐，全量）
npx wrangler d1 execute moontvplus --remote --file=d1-seed.sql

# B. D1 控制台 → 概览 → Import into database，直接上传 .sql 文件
```

**全自动同步**（配一次，之后每天自动推）：

```bash
bash scripts/d1-sync.sh --setup   # 交互式填 Token / Account ID / Database ID
```

填完立刻同步一次，并把 `45 4 * * *` 写进 crontab。之后每天 04:45 自动把 VPS 最新数据推到 D1，日志在 `/var/log/moontv-d1-sync.log`。

**特性**：

- **幂等**：`INSERT OR REPLACE` / `INSERT OR IGNORE`，重复跑只会更新，不会重复
- **只搬四类**：用户、播放记录、搜索历史、片头片尾配置。站点配置（源列表、站点名、公告）不搬
- **单向**：VPS 是主库，Cloudflare 侧新产生的记录会被覆盖
- **结构兜底**：同步前先跑几条 `ALTER TABLE` 补列，重复执行报错自动忽略

## 版本策略

**本仓库已冻结在 `v1.7.1`，不再跟随上游更新。** 最后一次同步的是上游 `v227.2.0`（`a9f08797`），只吃了两个主题：时刻表多数据源、bangumi-proxy 脚本改按需加载；上游的 tvbox 家族整体跳过。

冻结不代表放弃维护，只保留两条窄通道：

1. **安全补丁**：Next.js / OpenNext / 依赖出现 CVE 时，只升依赖，不动业务代码
2. **救火型修复**：某个采集站接口变了、播放源批量失效，从上游 cherry-pick 单个 commit

冻结期间怎么部署：

- **日常**：改完推 `main`，`自动部署（main 分支）` 自动构建部署（`.md` 与 `docs/` 的改动不触发）
- **手工兜底**：`NEXT_PUBLIC_STORAGE_TYPE=d1 pnpm build:cloudflare` → `wrangler deploy`
- **回退**：Actions → `版本管理（回退 / 重建）`。勾 `list-only` 先看「最近 10 个线上版本 + 最近 10 次提交」；填 `version-id` 只切流量（秒级）；填 `commit` 按那次提交重新构建部署（真正的回代码）

三个容易忘的前提（踩过两次，别再踩）：

- 构建必须带 `NEXT_PUBLIC_STORAGE_TYPE=d1`，否则 `getStorage()` 被摇树成 `null`，全站 500
- `wrangler.toml` 里必须显式写 `workers_dev = false` / `preview_urls = false`，否则每次部署都会把关掉的泛域名重新打开
- 部署完跑一遍回归：`/login` 200、`/probe.txt` 200、`DELETE /api/playrecords` 401（不是 403）
- 站长账号密码只放加密变量（`wrangler secret put`），`wrangler.toml` 里不写真实值；带 `--keep-vars` 只保加密变量，别指望它保住明文变量

想解冻就看 `PROJECT-HISTORY.md` 里的冻结章节，里面有当时的完整上下文和恢复步骤。

**历史工具链仍然保留**（`sync/` + `.github/workflows/upstream-watch.yml`）：检测、三方合并、重打版本号，`bash sync/upstream-sync.sh --apply` 加白名单路径三方合并，冲突整体回滚。白名单在 `sync/sync-paths.conf`。

## 文档索引

| 文件 | 内容 |
|---|---|
| `PROJECT-HISTORY.md` | **项目纪事**：定位、时间线、每个版本的改动与实测数据、版本号规则、部署回滚、踩过的坑、待办 |
| `docs/handover.md` | **交接说明**：现状快照、基线数据、否决清单、工具链速查、接手第一小时 |
| `docs/server-deploy.md` | **服务器部署手册**：Docker + Kvrocks 从零装机、反向代理、备份回滚、多机共用仓库 |
| `docs/cloudflare-deploy.md` | **Cloudflare 部署教程**：D1 方案细节、成本对照、验收清单、一页速查 |
| `docs/decisions.md` | 已否决的优化方向与理由 |
| `sync/README.md` | 上游同步工具链说明：检测、打补丁、三方合并、重打版本号 |
| `sync/upstream-state.json` | 当前同步基线，站内面板与 Actions 都读这份 |
| `migrations/` | D1 表结构，共 16 个文件，**Cloudflare 上必须全跑** |
| `SOURCE_SCRIPT.md` | 自定义采集脚本源的写法 |

## 环境变量

主站（Docker）主要用这些：

| 变量 | 说明 |
|---|---|
| `STORAGE_TYPE` | 存储类型，Docker 用 `kvrocks`，Cloudflare 用 `d1` |
| `KVROCKS_URL` | Kvrocks 连接地址（仅 Docker） |
| `NEXT_PUBLIC_STORAGE_TYPE` | 前端可见的存储类型，必须与 `STORAGE_TYPE` 一致 |
| `USERNAME` | 站长用户名（站长走环境变量校验，不入库）；Workers 上用 `wrangler secret put USERNAME` 设加密变量 |
| `PASSWORD` | 站点访问密码；Workers 上用 `wrangler secret put PASSWORD` 设加密变量 |
| `NEXT_PUBLIC_SITE_NAME` | 站点名称 |
| `ENABLE_TVBOX_SUBSCRIBE` | 是否开启 TVBox 订阅输出 |
| `TVBOX_SUBSCRIBE_TOKEN` | TVBox 订阅令牌 |
| `IMAGE_CACHE_DIR` | 封面缓存目录，默认 `/app/upstream/image-cache` |
| `MAX_PLAY_RECORDS_PER_USER` | 每人播放记录上限，默认 100 |
| `DATA_MIGRATION_CHUNK_SIZE` | 导入分批大小，默认 10 |

Cloudflare 侧额外需要 `D1_DATABASE_ID`（GitHub Secrets），见上方部署章节。

## 常见问题

**Q：改了 Kvrocks 里的配置，页面上没变化？**
`src/lib/config.ts` 有进程级缓存 `cachedConfig`，直接改库不会立即生效，需要 `docker restart moontv-core`；通过后台页面保存会主动刷新缓存。

**Q：Cloudflare 上封面图裂了？**
`api/image-proxy` 依赖本地磁盘缓存（`fs/promises`），Worker 没有持久文件系统，会降级为直连原图或被缓存层拦截。这是已知限制，不影响播放。

**Q：用户菜单里那个「上游更新看板」哪去了？**
下线了。它读的是宿主机卷里的 `upstream/report.json`（Docker 时代由 `upstream-check` 脚本写），Cloudflare 上永远是「还没生成报告」，点了「立即检查」也只是往一个不存在的目录写文件。仓库早已冻结、不再跟上游合并，2026-12-14 把面板、接口、更新提示一并删掉，只留版本号。

**Q：为什么 Cloudflare 线路的搜索有时候很慢甚至超时？**
免费版每次调用只有 10ms CPU 额度，多源并发搜索容易撞墙。主站没这个限制。

**Q：`workers.dev` 域名打不开？**
国内访问质量差，绑自定义域名。

## 安全与隐私提醒

### 请设置密码保护并关闭公网注册

为了安全和避免潜在的法律风险，部署时**强烈建议关闭公网注册**：

### 部署要求

1. **设置环境变量 `PASSWORD`**：为实例设置强密码，别用默认值
2. **仅供个人使用**：请勿将实例链接公开分享或传播
3. **遵守当地法律**：请确保使用行为符合当地法律法规

### 重要声明

- 本项目仅供学习和个人使用
- 站点仅提供影视信息的聚合搜索，所有内容均来自第三方站点，不存储任何视频资源，不对内容的准确性与合法性负责
- 请勿将部署的实例用于商业用途或公开服务
- 如因公开分享导致的任何法律问题，需自行承担责任
- 本项目不在中国大陆地区提供服务。如有该项目在向中国大陆地区提供服务，属个人行为。在该地区使用所产生的法律风险及责任，属于使用者个人行为，与本项目无关，须自行承担全部责任。特此声明

## License

基于 [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus) 修改，许可证沿用上游 `LICENSE` 文件：[**CC BY-NC-SA 4.0**](LICENSE)（署名 — 非商业性使用 — 相同方式共享）。上游的版权声明与致谢一并保留。

> 说明：上游 README 的徽章写的是 MIT，但其仓库内的 `LICENSE` 文件实际为 CC BY-NC-SA 4.0。法律上以 `LICENSE` 文件为准，本仓库按上游 LICENSE 原文沿用，未做改动。

[CC BY-NC-SA 4.0](LICENSE) © 2025 MoonTV & Contributors © 2025-2026 Nova 影库 & Contributors

## 致谢

- [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus) — 本仓库的上游，CC BY-NC-SA 4.0 授权。
- [MoonTV](https://github.com/MoonTechLab/LunaTV) — 再往上一层的起点，站在巨人的肩膀上。
- [OpenNext](https://opennext.js.org/) — 让 Next.js 跑在 Cloudflare Workers 上。
- [Cloudflare Workers](https://workers.cloudflare.com/) / [D1](https://developers.cloudflare.com/d1/) — 备用线路免服务器方案。
- [ArtPlayer](https://github.com/zhw2590582/ArtPlayer) — 网页播放器。
- [HLS.js](https://github.com/video-dev/hls.js/) — HLS 流媒体播放支持。
- 感谢所有提供免费影视接口的站点。