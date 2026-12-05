# Nova 影库

<div align="center">
  <img src="public/logo.png" alt="Nova 影库" width="120">
</div>

> 🎬 **Nova 影库**，基于 [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus)（MIT）深度魔改的个人影视聚合站。上游是「什么都能装」的全家桶，这里是「只留我用的」精简版：砍掉弹幕、漫画、电子书、音乐、私人影库等模块，把搜索和播放的坑逐个填平，并建立了一套自己的版本体系与上游增量同步机制。

> 本仓库为**私有仓库**，仅记录自己的改造过程与自用配置，不对外提供公开服务，也不分发镜像。

<div align="center">

![Version](https://img.shields.io/badge/version-1.7.0-2ea043)
![Next.js](https://img.shields.io/badge/Next.js-14-000?logo=nextdotjs)
![TailwindCSS](https://img.shields.io/badge/TailwindCSS-3-38bdf8?logo=tailwindcss)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)
![Docker](https://img.shields.io/badge/Docker-ready-blue?logo=docker)
![Cloudflare](https://img.shields.io/badge/Cloudflare_Workers-D1-F38020?logo=cloudflare)
![License](https://img.shields.io/badge/License-MIT-green)

</div>

---

## 目录

- [这是什么](#这是什么)
- [两条线路](#两条线路)
- [相对上游做了什么](#相对上游做了什么)
- [功能特性](#功能特性)
- [技术栈](#技术栈)
- [部署](#部署)
  - [方式一：Docker + Kvrocks（主站）](#方式一docker--kvrocks主站)
  - [方式二：Cloudflare Workers + D1（备用）](#方式二cloudflare-workers--d1备用)
- [数据迁移：VPS → Cloudflare](#数据迁移vps--cloudflare)
- [版本与上游同步](#版本与上游同步)
- [文档索引](#文档索引)
- [环境变量](#环境变量)
- [常见问题](#常见问题)
- [免责声明](#免责声明)
- [License](#license)
- [致谢](#致谢)

---

## 这是什么

一台私有服务器上跑的影视聚合站（[主站域名](https://主站域名)）。接第三方采集站的接口做聚合搜索，点开就能在线看。

在上游 MoonTVPlus 的基础上，按自己的使用习惯做了大幅裁剪和本地化改造：删掉用不上的模块，把搜索和播放的坑逐个填平，品牌改成「Nova 影库」，并建立了一套自己的版本体系 + 上游增量同步机制。

## 两条线路

同一份代码，两套部署，各有各的定位。

| 线路 | 地址 | 存储 | 定位 | 实测首页 TTFB |
|---|---|---|---|---|
| **主站** | `主站域名` | Kvrocks | 日常使用，性能优先 | **约 0.10s** |
| **备用** | `Worker备用域名` | Cloudflare D1 | 免服务器、异地访问、灾备 | **约 0.84s** |

备用线路走 Cloudflare Workers 免费版，不花一分钱，代价是慢。两边用同一套 SQL 迁移脚本同步数据，具体数字和取舍见「[方式二](#方式二cloudflare-workers--d1备用)」。

## 相对上游做了什么

### 🗑 删掉的

| 模块 | 说明 |
|---|---|
| 弹幕系统 | 后端服务、设置面板、播放器控件、提示文案全部移除（改走内置公网弹幕） |
| 豆瓣评论 / AI 评论 | 评论抓取与相似推荐整体下线 |
| 电子书、漫画、音乐 | 三个模块的页面与 API 一并删除 |
| 私人影库 | OpenList / Emby / 小雅接入移除 |
| AI 高级推荐 | 移除 |
| 网盘 / 磁力 / Emby / OPDS | 四类附加聚合移除 |
| Telegram 机器人 | 移除 |
| 原版 CI | 上游自带的多条自动构建流水线改为仅手动触发 |

### ➕ 加的

- **全屏选集抽屉**（`src/components/FullscreenEpisodeDrawer.tsx`）：用 `createPortal` 挂到全屏元素上，解决全屏 API 下页面其他 DOM 会被排除的问题
- **播放与体验默认值**：后台统一配置 17 项播放/搜索默认值，站点启动时下发到客户端本地，本机已设置的项不受影响
- **播放器下方工具条开关**：后台可控制那排外部打开按钮的显隐
- **品牌统一**：站点名、AI 人设、邮件模板等全部改为「Nova 影库」
- **版本面板**（`src/components/VersionPanel.tsx`）：含上游更新看板、自动同步节奏、该版增量统计、检测记录跳转
- **Cloudflare Workers 线路**：`wrangler.toml` + `cloudflare-worker.ts` + `.github/workflows/cloudflare-deploy.yml`，免费版可跑
- **D1 数据同步脚本**：`scripts/d1-export.py` / `scripts/d1-sync.py`，VPS → Cloudflare 单向灌数据
- **上游同步工具链**（`sync/` + `.github/workflows/upstream-watch.yml`）：检测、三方合并、重打版本号

### ⚡ 性能与稳定性（v1.1.0 之后逐版积累）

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

## 功能特性

- 🔍 **多源聚合搜索**：接多个苹果CMS 采集站，一次搜索返回全源结果，默认按「标题 + 类型 + 年份」聚合成一张卡，卡内列多源
- ▶️ **在线播放**：ArtPlayer + HLS.js，支持换源、选集、倍速、画面比例
- 📑 **全屏选集抽屉**：腾讯视频式的右侧抽屉，4 列方块网格，按 50 集分段标签
- 📱 **短剧竖屏模式**：短剧自动进入竖屏播放
- 🎭 **观影室**：多人同步观影、进度同步
- 🙋 **求片**：提交想看的片子，后台处理
- ❤️ **收藏 / 继续观看**：进度多端同步
- 📺 **电视直播 / 网络直播**：分组浏览、自动测速
- 🏆 **豆瓣榜单 / 追番订阅**
- 📡 **TVBox 订阅**：`/api/tvbox` 输出订阅配置（token 保护）
- 👤 **注册体系**：邀请码、扫码登录、OIDC
- ⚙️ **后台管理**：站点配置、视频源配置、用户管理、播放与体验默认值
- 🏷 **版本面板**：右下角用户菜单显示 `v1.7.0`，面板内含上游更新看板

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

## 部署

镜像由 GitHub Actions 构建后推送到 GHCR。两条线路可以同时存在，互不影响。

### 方式一：Docker + Kvrocks（主站）

三条命令起站，完整流程见 **[docs/server-deploy.md](docs/server-deploy.md)**（装机、反向代理、备份、回滚、排错都在里面）。

```bash
mkdir -p /opt/moontvplus && cd /opt/moontvplus
curl -fsSL https://raw.githubusercontent.com/ffuufuu/nova-moontv/main/docker-compose.yml -o docker-compose.yml
printf 'USERNAME=你的账号\nPASSWORD=你的密码\n' > .env && docker compose up -d
```

- 两个容器：`moontv-core`（3000）+ `moontv-kvrocks`（6666，不对外暴露）
- **数据全在 `kvrocks-data` 卷里**，应用容器随便重建，这个卷不能删
- **`USERNAME` 建站时定死，之后别改**：改了等于换了个新站长，旧播放记录看不见
- 升级：先 `docker tag ... rollback-prev` 留回滚点，再 `pull` + `up -d --force-recreate`
- 封面缓存 `./upstream/image-cache` 可整目录删除，会自动重建

### 方式二：Cloudflare Workers + D1（备用）

免费版就能跑，不需要服务器。整站打成一个 Worker（`@opennextjs/cloudflare`），静态资源走 Assets，数据存 D1。

**构建产物体积**：9.5 MiB 未压缩 / 2.37 MiB gzip，229 个静态文件。Cloudflare 已取消压缩体积限制，只看未压缩 64 MiB 上限，全套餐一致 —— 免费版放得下。

#### 前置条件

1. Cloudflare 账号（免费版即可）
2. 一个 D1 数据库（免费额度：每天 10 万请求、每次调用 10ms CPU）
3. 仓库已 fork 到自己的 GitHub

#### GitHub Secrets

仓库 → Settings → Secrets and variables → Actions，至少配这 6 个：

| Secret | 说明 | 示例 |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | API Token，模板选 **Edit Cloudflare Workers** | `xxxxx` |
| `CLOUDFLARE_ACCOUNT_ID` | 账户 ID（Dashboard 右侧） | `abc123...` |
| `USERNAME` | 站长账号 | `admin` |
| `PASSWORD` | 站长密码 | `your_password` |
| `NEXT_PUBLIC_STORAGE_TYPE` | 固定填 `d1` | `d1` |
| `D1_DATABASE_ID` | D1 概览页的 Database ID | `xxxx-xxxx` |

> ⚠️ `D1_DATABASE_ID` **必须放 Secrets，不能放 Variables** —— 工作流读的是 `secrets.D1_DATABASE_ID`，放错位置会直接 `exit 1`。

#### 部署步骤

1. **建库**：D1 → Create database，名字随意（工作流按 `wrangler.toml` 里的 `database_name` 读取，默认 `moontvplus`）
2. **填 Secrets**：上表 6 个
3. **建表**：在 D1 控制台依次跑完 `migrations/` 下**全部 15 个** SQL 文件
4. **触发**：Actions → `Deploy to Cloudflare` → Run workflow
5. **绑定域名**：Worker → Settings → Domains & Routes → 加自定义域名

工作流会自动做这些：校验密钥是否齐全 → 把 `D1_DATABASE_ID` 写进 `wrangler.toml` → 追加 `VARS` 里的自定义变量（已存在则跳过）→ 构建 → 跑完全部迁移 → **补一行站长记录** → `wrangler deploy`。

#### 三个必须知道的坑

这三个都是实测踩出来的，上游 README 没写：

**① 迁移必须全跑，少一个就写不进播放记录。**
`setPlayRecord` 的 INSERT 里带了 `line` 列，`setFavorite` 带了 `is_invalid` 列，而 `001_initial_schema.sql` 建表时没有它们，直到 `015_add_line_and_is_invalid.sql` 才补上。漏跑 015 的表现是：播放能看，但进度一闪就没、首页「继续观看」永远空。

**② D1 强制外键，站长必须有数据库记录。**
`play_records` / `favorites` / `skip_configs` / `search_history` 四张表都带 `FOREIGN KEY (username) REFERENCES users(username)`，D1 默认强制外键（等同每个事务都开着 `PRAGMA foreign_keys = on`）。而站长是走环境变量校验登录的，`users` 表里原本没有这行 —— 写入全部 FK 失败。工作流里的 `Ensure owner user row` 步骤就是补这个，手工建库的话执行：

```sql
INSERT OR IGNORE INTO users (username, password_hash, role, created_at, banned)
VALUES ('你的站长用户名', '', 'owner', 0, 0);
```

**③ 不要用后台自带的「数据导入」。**
它在一个请求里先清空整库再逐个用户重建，任何一条失败都被 catch 吞掉，最后照样返回「数据导入成功」，在 Workers 上基本等于清库。要迁数据用下面的 [数据迁移](#数据迁移vps--cloudflare) 脚本。

#### 实测性能（说清楚它值不值得用）

同一份代码、同一台机器分别打两条线路，从国内测：

| 请求 | Cloudflare（免费版） | VPS |
|---|---|---|
| 首页跳转 | 0.84s | 0.10s |
| 登录页（SSR 22KB HTML） | 1.50s | 0.09s |
| 空接口（直接 401） | 0.58s | — |

慢的原因不是配置问题，是两件事：

- **请求可能被调度到境外节点**。免费版按网络出口自动选就近机房，实测有落到 `SJC`（圣何塞）的情况，跨太平洋一个来回就是 150ms+
- **页面是 Worker 现场 SSR 的**。`workers.dev` 域名在国内访问质量更差，务必绑自定义域名

**结论**：免费版定位是「不花钱能跑」，不是「和 VPS 一样快」。主站继续用 VPS，这条线当灾备和异地入口。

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

## 版本与上游同步

- **版本号**：`src/lib/version.ts` 的 `CURRENT_VERSION`、`VERSION.txt`、`package.json` 三处必须一致；一次上线 = 一个版本（功能 minor+1，纯修 patch+1，架构 major+1）
- **纪事**：每次上线在 `PROJECT-HISTORY.md` 追加一行（版本 / 日期 / 提交 / 构建 / 一句话）
- **上游基线**：`sync/upstream-state.json` 记录当前同步点（当前 `v227.1.0` / `a726372`）
- **上游检测**：Actions「Upstream Watch」每天 UTC 18:00（北京 02:00）对比上游，有更新且不冲突就推 `auto/upstream-<sha>` 分支并开 PR，冲突则开 issue，**绝不直接动 main**
- **落地一次上游更新**：

```bash
bash sync/upstream-sync.sh --apply     # 白名单路径三方合并，冲突整体回滚
bash sync/restamp.sh                   # 强制还原自己的版本号/品牌
# 人工 review → 提交 → 构建 → 部署 → 在纪事补一行
```

白名单（只吃这些目录的改动）：`src/lib`、`src/app/api`、`src/app/play`、`src/app/admin`，配置在 `sync/sync-paths.conf`。

## 文档索引

| 文件 | 内容 |
|---|---|
| `PROJECT-HISTORY.md` | **项目纪事**：定位、时间线、每个版本的改动与实测数据、版本号规则、部署回滚、踩过的坑、待办 |
| `docs/handover.md` | **交接说明**：现状快照、基线数据、否决清单、工具链速查、接手第一小时。**新人先读这份** |
| `docs/server-deploy.md` | **服务器部署手册**：Docker + Kvrocks 从零装机、反向代理、备份回滚、多机共用仓库 |
| `docs/cloudflare-deploy.md` | **Cloudflare 部署教程**：D1 方案细节、成本对照、验收清单、一页速查 |
| `docs/decisions.md` | 已否决的优化方向与理由（别再提） |
| `sync/README.md` | 上游同步工具链说明：检测、打补丁、三方合并、重打版本号 |
| `sync/upstream-state.json` | 当前同步基线，站内面板与 Actions 都读这份 |
| `migrations/` | D1 表结构，共 15 个文件，**Cloudflare 上必须全跑** |
| `SOURCE_SCRIPT.md` | 自定义采集脚本源的写法 |

## 环境变量

主站（Docker）主要用这些：

| 变量 | 说明 |
|---|---|
| `STORAGE_TYPE` | 存储类型，Docker 用 `kvrocks`，Cloudflare 用 `d1` |
| `KVROCKS_URL` | Kvrocks 连接地址（仅 Docker） |
| `NEXT_PUBLIC_STORAGE_TYPE` | 前端可见的存储类型，必须与 `STORAGE_TYPE` 一致 |
| `USERNAME` | 站长用户名（站长走环境变量校验，不入库） |
| `PASSWORD` | 站点访问密码 |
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

**Q：Cloudflare 上版本面板的「检测上游更新」能用吗？**
不能。它依赖读本地 `upstream/report.json`，Worker 上没有这个文件。看版本号没问题，检测要回主站看。

**Q：为什么 Cloudflare 线路的搜索有时候很慢甚至超时？**
免费版每次调用只有 10ms CPU 额度，多源并发搜索容易撞墙。主站没这个限制。

**Q：`workers.dev` 域名打不开？**
国内访问质量差，绑自定义域名。

## 免责声明

本站仅提供影视信息的聚合搜索，所有内容均来自第三方站点，本站不存储任何视频资源，不对内容的准确性与合法性负责。

本项目仅供个人学习与自用，请勿用于公开传播、商业用途或其他违反法律法规的场景。

## License

基于 [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus)（MIT License）修改，本仓库的修改部分同样遵循 MIT。上游的版权声明与致谢予以保留。

## 致谢

- [MoonTVPlus](https://github.com/mtvpls/MoonTVPlus)
- [LunaTV](https://github.com/MoonTechLab/LunaTV)
- [OpenNext](https://opennext.js.org/) · Cloudflare Workers / D1
- ArtPlayer、HLS.js、Next.js、TailwindCSS 等开源项目
