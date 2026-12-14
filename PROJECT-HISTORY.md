# Nova 影库 · 项目纪事

> 本文件是这个仓库的「档案 + 版本簿」。
> 一边记录它从哪来、被改过什么，一边定义从此以后每个版本怎么算、怎么记。
> 从 v1.3.0 起，**所有对正式站的改动都必须在这里留一行**。

---

## 一、它是什么

- 站点：**Nova 影库** — `https://主站域名`
- 底座：MoonTVPlus 自用魔改版（上游 `mtvpls/MoonTVPlus`）
- 仓库：`ffuufuu/nova-moontv`（私有，main 分支为唯一发布线）
- 部署：自有服务器 + Docker，镜像 `ghcr.io/ffuufuu/nova-moontv:latest`
- 定位：一个人的影库。要能搜、能播、别卡，界面不折腾。

---

## 二、时间线

### 2026-11-15 · 起点：从 MoonTVPlus 变成「Nova 影库」

以 `819ab24` 为基线开始改造，当天做了一串「减法和统一」：

- 品牌统一为 **Nova 影库**（含默认站点名兜底路径）；
- 砍掉用不上的模块：音乐、漫画、电子书、私人影库、AI 高级推荐、Telegram，前后端页面与 API 一并删除，后台同步移除六个配置面板，求片与追番提为一级菜单；
- 播放器改造：横屏全屏选集抽屉（控制条选集按钮 + 右侧集数网格 + 换源）、腾讯式黑块四列选集面板、选集分段标签（1–50 / 51–100…并自动定位当前段）；
- 移除播放器下方第三方打开工具条（下载 / App / PC / VLC / 观影室 / 短剧 / 快捷键），改为后台开关、默认隐藏；
- 关闭弹幕（默认不可见，设置面板与提示文案同批清理）；
- 后台设置整块接管：新增「播放与体验默认值」面板（17 项），启动时灌入本地存储；
- 版本面板改为**上游更新看板**，版本号改为自有 `1.0.0`，停用上游版本检查；
- 新增 `SYNC-NOTES.md`，记录魔改范围与上游取用流程。

### 2026-11-16 · 一堆「用起来才发现的刺」

- 搜索页记住滚动位置：从详情返回不再跳回顶部（连续 5 个提交，把「记录时机 / 恢复窗口 / 异步渲染对齐」逐个修掉）；
- 搜索接口缓存 7200s → 60s，删源改源 1 分钟内生效；
- 精确搜索默认关闭（译名不同会导致 0 结果）；
- 搜索页移除网盘 / 磁力选项卡，播放页移除 AI 生成评论；
- 上游更新看板改用 portal 渲染、报告时间改北京时间、轮询每次都刷新。

### 2026-11-17 · 仓库公开又收回

短暂开源（`10ee5ef`），随即恢复私有（`3e274f0`），README 两次同步修正。
—— 这一来一回留下了一个后遗症：服务器上的 GHCR 凭证丢了，后来拉镜像时踩了个坑（见「踩过的坑」）。

### 2026-11 中旬 · 手机端改版实验（已封存）

想做一套手机端紫蓝 UI + iframe 内嵌后台。三轮修法（`46486b7` / `dbc1817` / `1d5aad1`），桌面模拟全部通过，**真机始终「划不动」**。
最终判定做不通：整条线封存，代码归档到 `ffuufuu/moontv-apk`（目录 `nova-web-mobile-v1/`），`nova-cinema` 仓库与 `design/mobile-v1` 分支冻结，测试容器删除，服务器磁盘从 82% 清到 36%。

### 2026-11 中旬 · KVideo 试装（已删除）

把 `KuekHaoYang/KVideo` 部署到 3002 试了导源（35 个源），评估后整体删除；「用户管理是否移植」讨论到方案层，未落地。
结论：它的品牌名是构建期变量，官方镜像改不了，不适合直接接管正式站。

### 2026-11-22 · 第一批功能优化：把「慢」和「断」治掉

基线实测：搜索接口每源超时 20 秒、35 个源里 7 个已死、豆瓣请求 10 秒超时且失败即 500、播放页 7731 行单文件、缓冲档位 15/30/60/120 秒。

对应改了 7 项（`1eef8c9` + `866cedc`）：

| 编号 | 改动 |
|---|---|
| A1 | 单源搜索超时 20s → 8s（流式与非流式两处） |
| A2 | 死源降权：连续失败 3 次进 10 分钟冷却，搜索直接跳过（内存统计，不写库） |
| A4 | 搜索结果 5 分钟缓存（50 条 LRU，键含用户与搜索模式） |
| A5 | 豆瓣超时 10s → 4s，推荐接口加「上次成功结果」兜底，失败不再 500 |
| B1 | 缓冲上调（low 15→30s、medium 30→45s）+ HLS 清单/分片超时与重试参数 |
| B2 | 连续 2 次致命错误自动换源 |
| B3 | 记住上次播放成功的源（按标题存本地，进播放页优先复用） |

线上效果：`庆余年` 576 条 / 2.38s，`迪迦` 522 条 / 2.54s，缓存命中 0.034s；豆瓣推荐 200 / 10 条。

### 2026-11-22 · 第二批：流式搜索真正「秒回」

第一批之后首屏本来就快了（0.1–0.5s），真正的空档是**重复搜索还得重新等一遍全源**。所以第二批改的是缓存与排序（`0e46161` + `5d08de0`）：

- 流式（`/api/search/ws`）与非流式（`/api/search`）**共用同一份 5 分钟结果缓存**，同关键词第二次直接吐全部结果；
- 源排序从「纯按后台权重」改为「权重为主 + 健康度 + 实测耗时加分」，让最近又快又没挂的源排前面；
- 脚本源超时 20s → 6s，OpenList / Emby 20s → 10s。

线上效果：`三体` 首次首屏 0.40s / 完成 2.58s / 577 条；同一关键词再搜 **0.04s**（缓存命中）。

### 2026-11-22 · v1.3.0：版本体系与这份纪事

- 建立版本号规则与本文件（见第四节、第五节）；
- 版本号正式回到站内显示（右下角用户菜单 `v1.3.0`）；
- 关停测试站（3001），只保留正式站一条线；内存占用 690MB → 581MB。

### 2026-11-22 · 上游更新同步机制（工具链）

上游每次发版把 `main` 重写成一个 squash 提交（当前 `8a1137b v227.0.1`），没有可 cherry-pick 的逐条历史；我们与上游已差 118 个文件、−23000 行。于是做了「快照差分 + 三方合并 + 品牌重刷」的自动化：

- `sync/upstream-state.json` 记住上次同步到的上游 sha；
- `.github/workflows/upstream-watch.yml` 每天北京时间 02:00 检测，sha 变了就生成增量补丁并尝试合并；
- `sync/sync-paths.conf` 白名单：只吃 `src/lib`、`src/app/api`、`src/app/play`、`src/app/admin`，UI 外壳与被删模块永远不进；
- 干净合并 → 推 `auto/upstream-<sha>` 分支 + 开 PR；有冲突 → 开 issue 列冲突，整体回滚，**永不自动动 main**；
- 合并后 `sync/restamp.sh` 把版本号与品牌文件强制还原成我们的。

这一步不改运行代码，因此不占版本号（详见 `sync/README.md`）。

### 2026-11-22 · v1.4.0：版本面板接上同步流水线

面板本身（`VersionPanel.tsx`）早就有「风险分级」（把撞到我们改过的文件标成需手工改），问题在于喂给它的数据是假的：

- 我方版本号是宿主脚本里**硬编码的 `1.0.0`** → 面板永远显示 v1.0.0；
- 「基于上游」读的是 `/opt/upstream-check/base.txt`，跟 Actions 用的 `sync/upstream-state.json` **两套账**；
- 面板上写着「只做对比，不会自动更新」，实际上自动流水线已经在跑。

v1.4.0 把两头接上：

- `check.py` 的版本号改为解析 `src/lib/version.ts` 的 `CURRENT_VERSION`（回退 `VERSION.txt`）；
- 基线改为读 `sync/upstream-state.json`，与 Actions 同一本账（含 `synced_at`）；
- 报告新增 `sync` 段：检测节奏、最近同步的提交、该版增量补丁的文件数/高危数/可摘数；
- 面板新增「自动同步」卡：检测节奏、最近同步、该版增量统计，以及「检测记录 / 待合并 PR / 冲突 issue」三个跳转；
- 底部文案从「只做对比，不会自动更新」改为「自动检测由 Actions 每天 02:00 执行」。

### 2026-11-22 · v1.5.0：封面本地缓存 + 系统瘦身

搜索、播放都顺了之后，剩下的体感慢点是**列表里的海报**：3M 带宽下每张封面都实时回源代理。v1.5.0 给图片代理加了一层磁盘缓存：

- 缓存写在 `/app/upstream/image-cache`（复用已有的 `./upstream` bind mount，容器重建不丢）；
- 键是图片 URL 的 sha256，命中直接读盘返回（响应头 `X-Image-Cache: HIT`），完全不回源；
- 只缓存 `image/*` 且单图 ≤ 6MB 的成功响应；`?nocache=1` 可绕过缓存强制回源；
- 30 天过期；总量超 800MB 时按 mtime 从旧到新淘汰（近似 LRU，每写 200 张检查一次）；
- 命中/未命中都写长缓存头，浏览器侧依旧二次缓存，不改变任何页面布局。

附带一次系统瘦身（不改站点逻辑）：

- 删掉废弃镜像 `ghcr.io/ffuufuu/nova-cinema:latest`（1.5GB）；
- `fwupd` / `fwupd-refresh.timer` / `multipathd` 在云主机上没用，停用并 mask；
- `apt-daily-upgrade.service` 加 `MemoryMax=200M`（11-06 那次 OOM 就是它拉起来的）；
- 结果：磁盘 52% → 49%（20G → 19G），可用内存 288MB → 346MB。

**关于「搜索结果按片合并」的结论**：调研后确认这是上游自带能力——`SearchPageClient` 默认就是聚合视图，按「规范化标题 + 类型 + 年份」分组，同组多源收在一张卡里。实测 `三体` 577 条 → 289 组（最大一组 16 源）、`庆余年` 576 条 → 278 组（最大 23 源）。所以 v1.5.0 **不再重复实现**，只在此记下，避免以后重复动这块界面。

### 2026-11-22 · v1.5.1：播放页「未找到匹配结果」不再死路一条

用户自己把源加到 51 个之后，手机点进播放页出现「哎呀，出现了一些问题 / 未找到匹配结果」，页面完全看不出原因。

排查（只读，没动源配置）：

- 日志里两类失败混在一起：`无效的API来源`（`/api/detail` 返回 400）与 `详情页请求失败: 404`（源侧接口 404 → 500）；
- `api.maoyanapi.top` 这类键**已经不在当前 51 个源里**——是旧搜索结果 / 旧链接带过来的失效键；`ikunzy.com` 这类则是源还在、但它自己的详情接口 404；
- 播放页把这两种情况都吞成同一句「未找到匹配结果」，只提示「请检查网络或尝试刷新」，等于让用户自己猜。

v1.5.1 的改法（`src/app/play/page.tsx`）：

- 记录 `detailFailReason`（详情接口无返回 / 请求失败的具体原因），错误页改为「未找到匹配结果：<原因>」；
- 指定源取详情失败时**自动切源**：用片名在当前可用源里重搜，按「上次播放成功的源 → 同名的别的源 → 其他源」排序，最多验证 3 个候选（每个都真打一次详情接口，确认有集数才用），成功后 toast「原源不可用，已自动切换到「X」」；
- 切源后同步更新 `availableSources`（去重合并，保留其他源可选）和 URL 参数，避免再次刷新又回到失效键。

实测：`/play?source=api.maoyanapi.top&id=145020` 仍返回 200 正常加载，镜像内已含新文案；`/api/source-detail` 对失效键照旧 400（预期，兜底在前端）。

### 2026-11-22 · 上游发了新版（首次实战）

做 v1.5.1 时检查报告发现上游动了：`a726372 / v227.1.0`，相对基线 `8a1137b / v227.0.1` 有 **20 个提交**，是本项目自建同步机制以来**第一次真遇到上游更新**。面板会显示「未同步」，等 02:00 的 Upstream Watch 或手动跑 `sync/upstream-sync.sh` 生成增量补丁后再决定吃哪些。

### 2026-11-22 · v1.6.0：把上游 v227.1.0 真正吃进来

**同步工具先升到 v2**（`373bf58`，只动 `sync/**`，不触发构建）。v1 的「整包补丁 + `git apply -3`」实测根本跑不通：
- 补丁含 73 个文件、+6373/−1623，其中 `play/page.tsx`、`admin/page.tsx`、`search/route.ts`、`image-proxy/route.ts`、`types.ts`、`config.ts` 都是我们重写过的 → 必冲突；
- 有 24 个文件我们树里根本没有（已删模块 / 上游新增）→ `does not exist in index`，整包直接失败。

v2 的做法：
- `sync/sync-paths.conf` 加 34 条 `:!` 排除（六模块、tvbox-bridge 全家、manga/ai/emby/openlist、login/register、`admin/page.tsx` 等）；
- 新增 `sync/split_patch.py` 三分类：命中排除 → skip；我们删过 → skip；我们改过 → manual；其余 → auto 候选（上游新增文件先进候选），再做**依赖闭环**——以**上游新版本内容**为准，反复剔除 `@/` 与相对引用在 tree 和候选集里都找不到的文件，降级 manual 并写明原因；
- 产出三份补丁（全量 / `.auto` / `.manual`），`--apply` 只合 auto、`--apply-all` 连 manual，合完自动 `restamp`；报告分「可机器合 / 必须人工 / 跳过」三节。

**首次实战结果**：auto **20** / manual **20** / skip 0，断链 0，合入 +406/−385。auto 里有价值的是 `lib/utils.ts` 241 行重构、`bangumi*` 四件、`d1.db`/`postgres.db`/`db.client`、`favorites`、`playrecords`、`tvbox/config`，以及上游新增的 `favorite-title.ts`、`tv-detail-metadata.ts`、`tv-search.ts`、`tv-remote-core.ts`（对应本版头条「支持 tvbox 订阅源」和「收藏失效检测」）。

**CI 连挂两次**（`26052e7` #79 3m42s 失败、`ba66725` #80 3m19s 失败）。第一次日志能看出 `record.line` 不在 `PlayRecord` 上；补完 `line`/`is_invalid` 后第二次只给 buildx 泛化错误，Actions 日志面板是虚拟化的，拿不到具体 TS 报错。
**换打法**：服务器 `git archive HEAD` → 本地 `/tmp/build` → `pnpm install`（57s）→ `npx tsc --noEmit`，一眼看到真实错误——`Favorite` 缺 `is_invalid`（`d1.db.ts` / `postgres.db.ts` 各两处）。补上后再本地 `next build` 全量验证通过。提交 `3e723b5` → 构建 **#81 成功（8m18s）** → 镜像 `010c335167b1` → `compose up -d --force-recreate` 上线。

**验收**（登录态）：`/` 200、`/admin` 200、`/api/tvbox/config` 200（`enabled:true`、订阅地址带 token）、`/api/favorites` 200、`/api/playrecords` 200、`/api/search?q=三体` 200、`/api/detail?source=iqiyizyapi.com&id=87003` 200 且有集数、`/play` 200。
**v1.6.1 顺手修掉的面板 UI 坑**（用户拿手机截图指出「整屏全占了」）：面板用的是 `fixed inset-0 + max-w-lg + max-h-[88vh]` 的居中 modal，但手机 CSS 宽度 424px < `max-w-lg`(512px) → 实际满宽，`88vh` → 近整屏；更致命的是 `z-[100]` 低于站点顶栏/底栏的层级，面板顶部标题被「Nova 影库」导航条压住、底部压着底部 tab。改成：层级 `z-[200]`、手机端 `items-end` 底部抽屉 + `rounded-t-2xl` + `max-h-[80vh]` + 抓手条 + `env(safe-area-inset-bottom)`，桌面仍是居中卡片（`sm:` 断点恢复）。顺带把「可安全摘/需手工/建议别动」改成「可机器合/需人工/跳过」，「该版增量」也从「高危/可摘」改成「可机器合/需人工」。
**v1.6.1 只修了一半**：改完底部抽屉后用户又截图——标题仍被顶栏压住、底部「立即检查」被底部 tab 盖掉。根因是层级：`MobileHeader` 是 `z-[999]`、`MobileBottomNav` 是 `z-[600]`，面板的 `z-[200]` 排在最下面。v1.6.2 把面板提到 `z-[1000]`，同时把 `80vh` 收到 `62vh`、删掉那段占高的「流程」说明、底部按钮加安全区留白。教训：**这个站里所有自建浮层都要先查 `z-[999]`/`z-[600]` 两个已知层级，别再用 50/100 这类值**。
版本面板数据也修了：`ourVersion` 由宿主 `check.py` 读 `src/lib/version.ts`（原报告是旧值 1.5.1，重跑即 1.6.0）；同时把 `sync/upstream-state.json` restamp 到 `a726372 / v227.1.0`，并把 `check.py` 的基线优先级改成 **state.json 优先**（原来会被 `/opt/upstream-check/base*.txt` 强覆盖，导致合完还显示「未同步」）。

---

### 2026-11-23 · 把这次实战的经验落成工具（不碰业务代码）

上游 v227.1.0 那一轮暴露的问题（CI 不可观测、manual 反复判断、浮层被压、版本三处不同步）都固化成了文件：

- `sync/verify.sh`：合并闸门。`bash sync/verify.sh` 跑 `tsc --noEmit`；`--build` 加完整 `next build`；`--smoke` 用 `BASE_URL + SMOKE_USER/SMOKE_PASS` 登录后验 `/`、`/admin`、`/api/upstream/report`、`/api/tvbox/config`、`/api/favorites`、`/api/playrecords`、`/api/search` 七个点。红就别推。
- `sync/manual-backlog.md`：上游「必须人工」清单台账，每条标 `永久人工 / 待做 / 不做`，每版只追加。本次 20 条已入库，其中 `待做` 只有 3 个：`tvbox/subscribe`、`search/route`（抠 tvbox 接入）、`image-proxy`（2 行）。
- `docs/ui-rules.md`：浮层层级钉死（顶栏 999 / 底栏 600 / 自建模态 1000+）+ 移动端抽屉写法（62vh、安全区、`overscroll-contain`）+ 375/390/430 三档验收清单。
- `sync/restamp.sh` 重写：版本真值只认 `src/lib/version.ts`，`VERSION.txt` 与 `package.json` 由它派生（`--check` 会报不一致）。已用它把 1.6.3 的三处一次对齐。

实测：`verify.sh --smoke` 在服务器上跑通（登录 200 + 七个接口全 200）。

### 2026-12-04 · v1.7.0：加开一条 Cloudflare Workers 免费版线路

正式站（自有服务器 + Docker）不动，另建一条**零月租**的公共访问线，给「不想开服务器、只想看片」的场景用。

- **存储**：CF 上直接上 **D1**，不用上游推荐的 Upstash（多一个外部依赖、还要绑卡）。库名 `moontvplus`，14 个迁移跑完 25 张表；`014_add_latest_chapter_column` 在老库才是补列，新库 006 已建过，报 `duplicate column name` 属预期，可直接跳过。
- **构建**：OpenNext（`BUILD_TARGET=cloudflare`）产出 `.open-next/worker.js`，CF 侧走「连接 Git 仓库 → 自动构建」，不在本地/云主机编译（Windows 上 pnpm 软链会 `EBADF`，OpenNext 官方也明说不完全兼容 Windows）。
- **踩到的三个构建坑**（都已固化，不用再手调）：
  1. 根目录填成 `/main` → `root directory not found`，必须填 `/`；
  2. 部署命令光写 `wrangler deploy` → `sh: 1: wrangler: not found`，要 `npx --yes wrangler@latest deploy`；
  3. wrangler 4 要求 Node `>=22.12`，构建变量 `NODE_VERSION` 必须给 `22`。
- **致命坑：`NEXT_PUBLIC_STORAGE_TYPE` 必须在构建期内联。** 只加「运行时变量」没用——Next 在构建时就把 `NEXT_PUBLIC_*` 替换成字面量，取不到值就回落 `localstorage`。表现是：D1 里明明有数据、前端一条都不读；新看的进度只写进当前浏览器，换设备/换域名（`Worker 备用域名` ↔ `workers.dev`）立刻清零。修法已写进代码：`next.config.js` 里 `isCloudflare` 时强制 `process.env.NEXT_PUBLIC_STORAGE_TYPE = 'd1'`（只对 CF 构建生效，不影响 Docker 站），`wrangler.toml` 的 `[vars]` 同步补一份供 SSR / API 路由运行时读取。
- **数据迁移**：把正式站 kvrocks 的播放记录全量搬过去 —— 194 条、21 个账号（站长账号 40 条最多），生成 SQL 直接 `wrangler d1 execute --remote` 灌进 D1，`changes: 194` 校验通过。
- **访问门禁**：站点无 `PASSWORD` 环境变量时只出「安全合规配置警告」页，运行时变量配好并重新部署后放行；后台 `/admin` 在存储类型非 `localstorage` 时才显示入口。
- 站点：`xxx.workers.dev`、`Worker 备用域名`。

### 2026-12-10 · CF 线路抢救：全站 500 的根因 + AxisNow 优选把额度吃光

另一台 CF 账号（`你的邮箱`）上的第二条 CF 线路（zone `你的根域名`、Worker `moontv-plus`、自定义域 `Worker 备用域名`、D1 `moontv`）上线后全站 `Application error: a server-side exception has occurred (Digest: 182326622)`：静态资源 200，`/`、`/login`、`/register`、`/warning` 全 500。

**定位**：直接从 CF API 拉线上产物（`GET /accounts/{a}/workers/scripts/moontv-plus/content/v2`，multipart 剥边界后约 10MB）反查编译结果 —— `src/lib/db.ts` 被折叠成 `let y=null; function S(){return y||(y=null),y}`，整个包搜不到 `Using Cloudflare D1 database`。结论：**构建期没有 `NEXT_PUBLIC_STORAGE_TYPE=d1`**，`createStorage()` 被摇树成 null，`getStorage()` 永远返回 null，`loadRegistry()` 里 `getGlobalValue` 空指针 → SSR 全崩。错误栈佐证：`at o.getGlobalValue → at loadRegistry → at listEnabledSourceScripts`。

连带两个坑：Worker 上**根本没有 D1 绑定**（`wrangler.toml` 的 `database_id` 还是占位符 `REPLACE_WITH_YOUR_D1_DATABASE_ID`）；D1 库是空的，15 个迁移一个没跑。

**修复（五步，均已生效）**：

1. `wrangler d1 execute --remote --file=` 跑完 001–015（014 报 `duplicate column name: latest_chapter_id` 属幂等，跳过即可），最终 25 张表；
2. 补站长行 `站长账号 / role=owner`；
3. 用 API 给 Worker 补 `DB` 绑定 —— **PATCH settings 必须 `multipart/form-data`，JSON 一律 415**；原有 bindings（`ASSETS`、`WATCH_ROOM`、三个文本变量）必须原样带上，漏一个就把观影室弄挂；
4. `wrangler.toml` 填真实 `database_id`，`[vars]` 补 `USERNAME` / `PASSWORD`（不补的话 deploy 会把登录变量冲掉，一直跳 `/warning`）；
5. `NEXT_PUBLIC_STORAGE_TYPE=d1 BUILD_TARGET=cloudflare pnpm build:cloudflare` + `wrangler deploy`。

验收：`/login` `/register` `/warning` 200；带 cookie 的 `/` `/douban` `/search?q=流浪地球` `/admin` 全 200；Workers Logs 无 error。

---

**同一天的第二件事：AxisNow 优选把额度吃光**

- 现象：Zone 近 1 小时 6,908 次请求，其中 **`/` 返回 307 的 6,205 次（约 100 次/分钟）**；UA 是 `…Chrome/114.0.5735.199… PulseNode/1.0`，来自 15+ 个大陆 IP —— AxisNow 的拨测探针在打首页。`/` 未登录被中间件 307 跳 `/login`，**不可缓存，每次都真进 Worker**。
- 关键认知：**Cloudflare 只对进入 Worker 的请求计费，静态资源「free and unlimited」**；AxisNow 的拨测额度按它自己发起的探测次数算，跟探测 URL 指哪儿**无关**。
- 处理：仓库加 `public/probe.txt`（内容 `ok\n`，3 字节）并把拨测 URL 从 `https://Worker 备用域名/` 换成 `/probe.txt`；删掉死目标 `优选域名 A`（CNAME 无法解析、可用性 0%）；联通线从 6 个目标收到 2 个（`优选域名 C` + `优选域名 B`），其余 4 个在联通网络下只有 62–63% 可用，留着白烧探测。
- 效果：`/` 的 307 **从 326 次/分钟降到 0**；`/probe.txt` 承接 274 次/分钟且全部免费；Worker 5 分钟只被调用 19 次。当天累计 11,764 / 100,000。
- **拨测间隔改不了**：AxisNow「拨测设置 → 高级设置」里只有异常判定（500–599 / 首字节 >5000ms / TCP >5000ms / 异常超 50% / 连续 3 轮），没有间隔选项，固定「每 60 秒一轮」。所以省探测只能减目标数量。

### 2026-12-11 · 用量复核 + 补一层防护 + 副本仓库分流

第二天接着收尾：确认额度真的回到正常水位、把扫描器挡在门外、从此改在副本仓库里做实验。**全程只动 Cloudflare 面板配置和仓库结构，没碰运行代码，所以不占版本号。**

**1. 用量复核（结论：没问题）**

- 当天 UTC 累计 **678 次 / 100,000**（0.68%）。按小时看：北京 9 点 285、10 点 133、11 点 175、15 点 57、16 点 24，全部来自真人浏览。
- 构成拆解：用户自己手机 649 次（一次翻页几十个请求：`/douban`、`/search`、`/api/playrecords`、`/api/image-proxy`…）；AxisNow 拨测打 `/probe.txt` **16.5 万次、进 Worker 0 次**。对照改拨测 URL 之前一天被吃掉 6,900+，这才是该有的样子。

**2. 顺手发现的两个小问题（都不影响使用，都没处理）**

- `/api.php/provide/vod` 被一个走 Cloudflare WARP 出口（`2a06:98c0:3600::103`、UA 伪装 Chrome/122）的客户端打了约 130 次，形态像采集客户端在抓源列表。接口正常响应，不是攻击。
- `/api/tmdb/upcoming` 返回 400 二十次：后台 `SiteConfig.TMDBApiKey` 没填，接口在提示「未配置」。

**3. 补一层防护（WAF 4 条，已生效）**

起因是面板用量从 2 涨到 371。抓到两个自动化扫描器：`45.148.10.62`（荷兰 TECHOFF SRV，10 分钟 40 次 `/login` + 逐个试 `/.env.*`、`/stripe/.env`、`/config.php`）、`136.108.110.141`（美国 GCP，当天 130 次配置探测 `/yii/.env`、`/terraform/.env`、`/public/phpinfo.php`）。

用 **Rulesets API**（phase `http_request_firewall_custom`，ruleset `c257fc752ffc4812b5abf25ecbc8ad09`）建了 4 条自定义规则：

1. block `45.148.10.62`；
2. block `136.108.110.141`；
3. 合并规则：敏感路径（`/.env`、`/.git/`、`/.aws`、`.DS_Store`、`phpinfo`、`config.php`）+ 空 UA + 扫描工具 UA（`nuclei`/`sqlmap`/`masscan`/`python-requests`/`goby`/`xray`）+ 非 GET/POST/HEAD/OPTIONS 方法；
4. 外站来源访问 `/api/` 走 `managed_challenge`（`http.referer ne ""` 且不含 `Worker 备用域名` 才质询，避免外链进站被打）。

回归全过：`/login` 200、`/probe.txt` 200、Google referer 进站 200、`/.env` 403、`/api/.env` 403、`python-requests` 403、`nuclei` 403、PROPFIND 403、本站 referer 的 `/api/server-config` 200。

同时关掉 `workers.dev` 旁路与预览（`enabled:false`、`previews_enabled:false`）。关之前验证过不影响 AxisNow：真正入口是 zone 上的 Worker Route `Worker 备用域名/*`（不是 Worker Custom Domain），AxisNow 只管 DNS 调度，两条链互不相干；关完 `/login` 200、`/probe.txt` 200、路由仍在。

**放弃的**：Bot Fight Mode —— Token 没有 Bot Management 权限（API 报 Authentication error），面板入口也没找到（停在「AI 爬虫控制」页），用户放弃。

**4. 副本仓库分流（`nova-moontv-lab`）**

用户不想再在生产仓库里鼓捣实验，遂复刻一份独立仓库 `ffuufuu/nova-moontv-lab`（私有），**完整 96 个提交历史**（本地原本是浅克隆，只有 2 条记录，`--unshallow` 补齐后才推得上去）。`origin` 保持不动、作为生产基线冻结；以后改动只推 `lab`，要不要回流另议。

顺手关掉新仓库里两个会自己跑的工作流：`Build & Push Image`（一 push 就构建镜像，新仓库没配密钥必然失败）、`Upstream Watch`（每天凌晨自动查上游）。`Deploy to Cloudflare` 保留（纯手动触发），留给实验部署用。

**5. 结论：Turnstile 不用写代码**

本来准备给登录/注册加 Cloudflare Turnstile 人机验证，翻代码发现**上游早就内置了**：`src/app/login/page.tsx`、`src/app/register/page.tsx` 有组件、脚本加载和失败重置；`/api/login`、`/api/register` 有完整的 `siteverify` 服务端校验（含「Secret Key 没配就报错，不静默放行」）；后台站点设置有 5 个现成字段（登录/注册两个开关 + Site Key + Secret Key）。另外**注册邀请码也是内置的**（`RequireRegistrationInviteCode` + `RegistrationInviteCode`）。

所以这件事从「改代码 + 重新构建 + 重新部署」降级成「面板建 widget + 后台填 key」，零构建、零风险。当天晚些时候用户已自行配好：**登录和注册两个开关都打开**，Site Key `0x4AAAAAAGqo60p2jpvLP2FG`，实测验证正常通过（已完成，见 8.4 C6）。

**6. 告警已挂（Workers Observability）**

查了一遍免费版可选的通知类型（29 个），**没有「用量到 X% 提醒」**——和用量沾边的只有账单预算（账号已有一条自动创建的、发 `你的邮箱`）。所以「额度被吃光」这件事仍然没法靠告警提前知道，只能定期自查。

建了一条 `moontv-plus 实时问题告警`（类型 `workers_observability_real_time_issue`，策略 id `c6b7944a…`，同样发到 `你的邮箱`）：Worker 运行时报错 / 服务异常时会发邮件。这是「站点先出问题、然后你收到邮件」，不再是「某天想起来打开才发现」。

**7. 删掉技术栈指纹**

响应头规则（phase `http_response_headers_transform`）删掉了 `x-powered-by: Next.js`，扫描器没法一眼看出框架再挑对应漏洞。

`server: cloudflare` 删不掉：API 直接报 `'remove' is not a valid value for operation because it cannot be used on header 'server'`——Cloudflare 的保留头，改不了，也没有改的必要。

**8. 事故：自己加的 WAF 规则把 DELETE 拦死了**

当天用户点「删除播放记录」报失败。排查：删除走的是 `DELETE /api/playrecords`，而第 3 条规则里那句「非 GET/POST/HEAD/OPTIONS 方法一律拦截」把 DELETE 也当成异常方法挡了 —— `curl -X DELETE` 实测 **403**，请求根本没进 Worker。

修复：把方法白名单扩成 GET/POST/HEAD/OPTIONS/**DELETE/PUT/PATCH**（应用正常的写操作要用后三个），规则集从版本 5 升到 6。验证：`DELETE /api/playrecords` → **403 变 401**（放行到应用层，401 只是没带登录态）；`PROPFIND` 仍 403；`/login`、`/probe.txt` 200。用户复测删除正常。

**教训写进第六节第 20 条**：加方法白名单类规则前，必须先把应用实际用到的方法全列一遍。

**9. 封面缓存规则：建了，但当前不生效**

建了一条 Cache Rules（`/api/image-proxy` → 符合缓存条件、边缘/浏览器 TTL 走源站）。查流量发现这个接口**几乎没请求**：两小时内只有 2 次 401，而同期 `/douban` 有 9 次、Worker 调用 86 次。

翻 `src/lib/utils.ts` 找到原因：豆瓣封面有 5 种走法（服务器代理 / `img3` 直连 / cmliussss 腾讯·阿里 CDN / 自定义），后台若选的不是「服务器代理」，封面根本不经过 `/api/image-proxy`，缓存规则就永远等不到请求。

结论：**规则留着无害**（不匹配就不执行，不占 WAF 那 5 条名额），等哪天真觉得封面慢或图裂，把代理方式切成「服务器代理」它立刻开始干活。用户决定先不动，见 8.4 C3。

### 2026-12-11 · v1.7.1：按主题吃上游 v227.2.0（时刻表数据源 + 脚本按需加载）

按「吃上游红利」的口径走，不整包反向合，而是挑主题。上游 `a9f08797`（v227.2.0，12-02）相对我们的基线 `a7263729`（v227.1.0）改了 32 个文件，其中 **tvbox 家族整体跳过**（此前已排除，`tvbox-*`、`TVBoxBridgeAdminComponent`、`admin-video-sources` 一行没动），`UserMenu`/`admin` 这类本地改过的大文件手工合，`version.ts`/`VERSION.txt`/`changelog.ts` 保留自己的。

**主题二：时刻表数据源（anilist / yuc + 自动选择）**

- 新增 `src/lib/anilist-schedule.client.ts`（前端直接打 AniList GraphQL）、`src/lib/yuc-schedule.server.ts`（服务端抓 YUC）、`src/lib/anime-schedule-source.ts`（`resolveAnimeScheduleDataSourceSetting` / `isAnimeScheduleDataSourceSetting`）
- `BangumiScheduleTimeline.tsx`、`bangumi.client.ts` 本地没动过，整文件对齐上游；`VideoCard` 补 `posterCaption`（时刻表卡片要用，不加编不过）
- `config.ts`、`admin.types.ts` 是**叠加式**改动：新字段加在本地版本之上，原有配置项一个没覆盖

**主题一：bangumi-proxy 脚本改按需加载**

- 新增 `src/hooks/useBangumiProxyScript.ts`（带单例请求缓存）
- 之前是进页面就 `fetch('/scripts/bangumi-proxy.worker.js')`，现在点「复制脚本」才加载
- `admin/page.tsx` 有 2 处冲突，都在 import 块：按「文件里是否真用到」裁掉了上游带进来的 `getAdminVideoSources`、`isTVBoxBridgeSource`、`getWebSearchProvider`（这三个在本文件只有 import 一行）

**补漏：两处差点漏掉的**（第一次部署完才发现）

1. `src/app/api/yuc/schedule/route.ts` 是上游**新增文件**，`bangumi.client.ts` 里 `fetch('/api/yuc/schedule')` 就是打它 —— 不补，后台把数据源切成 yuc 后时刻表直接 404。
2. `src/app/api/admin/site/route.ts` 上游加了 `BangumiCustomBaseUrl` / `BangumiCustomImageBaseUrl` / `AnimeScheduleDataSource` 的入参校验与落库，不补则后台那几个开关点了不保存。

两处补完后 `tsc --noEmit` 仍只剩 `book-tts.ts:115`、`magnet-health.ts:629` 两个原有报错。

**部署侧两个新坑**

- `libbitsub` 静态资源拷贝的竞态（见第六节第 23 条），构建偶发 `errno: 0, syscall: 'unlink'`，加模块级守卫「只拷一次」后根治。
- `wrangler deploy` 如果不写 `workers_dev = false` / `preview_urls = false`，**每次部署都会把 workers.dev 泛域名和预览 URL 重新打开**（12-11 上午刚手动关过，下午部署完又被打开）。已写进 `wrangler.toml`。

**部署结果**

线上版本 `c897bc4b`（前两次 `d894ac60`、`0c0044e6` 是缺 yuc 路由 / 缺配置项的中间态）。回归：`/login` 200、`/probe.txt` 200、`/` 307 → `/login` 正常、`DELETE /api/playrecords` 401（放行到应用层）、`PROPFIND` 仍 403、`workers.dev` 000 不可达、`/api/yuc/schedule` 与 `/api/bangumi/schedule` 均已注册进产物（未登录 401）。

### 2026-12-11 · 仓库拆分：主仓库转私有，lab 作为对外公开面

出于隐私考虑，把私有域名、通知邮箱、站长账号名从 README 与纪事里全部脱敏（18 处），并用 `git filter-repo` 重写了全部 151 个提交。**重写历史不等于清除**：旧 SHA 在 GitHub 上仍可按链接读取，因为 push --force 只让提交变成不可达、不会立刻回收对象。

因此改成双仓库结构：

| 仓库 | 可见性 | 用途 |
|---|---|---|
| `ffuufuu/nova-moontv` | 私有 | 自用主仓库，保留 star 与 GHCR 镜像归属 |
| `ffuufuu/nova-moontv-lab` | 公开 | 对外展示面，历史同样干净 |

两边通过 `remote.origin.pushurl` 绑在一起：`git push origin main` 一次同时推到两个仓库，不用记两条命令。

```bash
git config --get-all remote.origin.pushurl   # 应看到两行
```

lab 上的 9 个 Actions 工作流已全部手动停用（公开仓库没有对应 secrets，跑起来只会红叉），需要时再单独开。`docker-compose.yml` 里的镜像仍是 `ghcr.io/ffuufuu/nova-moontv`，与仓库可见性无关，主站拉取不受影响。

## 三、版本记录

| 版本 | 日期 | 提交 | 构建 | 内容 |
|---|---|---|---|---|
| v1.0.0 | 2026-11-15 | `819ab24` → `3e274f0` | — | 基线魔改版：品牌统一、模块精简、播放器改造、后台接管、自有版本面板 |
| v1.1.0 | 2026-11-22 | `1eef8c9`、`866cedc` | #70、#71 | 第一批 7 项：超时收敛、死源冷却、结果缓存、豆瓣兜底、缓冲上调、自动换源、记住源 |
| v1.2.0 | 2026-11-22 | `0e46161`、`5d08de0` | #72、#73 | 第二批：流式共享缓存、健康/耗时排序、脚本源超时对齐 |
| v1.3.0 | 2026-11-22 | `0dfa50b` | #74（10m22s） | 版本体系 + 项目纪事 + 站内版本号 `v1.3.0` + 测试站下线 |
| v1.4.0 | 2026-11-22 | `46f62db` | #76（12m32s） | 版本面板接上同步流水线（真版本号、真基线、增量统计、自动检测入口） |
| v1.5.0 | 2026-11-22 | `625c178` | #77（11m37s） | 图片代理本地磁盘缓存（30 天 / 800MB LRU）+ 系统瘦身（废镜像、fwupd/multipathd、apt 内存上限） |
| v1.5.1 | 2026-11-22 | `3439376` | #78（11m59s） | 播放页指定源详情失败时自动切源 + 错误页显示真实原因 |
| v1.6.0 | 2026-11-22 | `3e723b5` | #81（8m18s） | 吸收上游 v227.1.0 的 20 个自动增量（收藏失效检测 / 番剧数据 / 工具库重构 / TVBox 订阅相关）+ 同步工具 v2 |
| v1.6.1 | 2026-11-22 | `aa5eef5` | #82（9m29s） | 版本面板从整屏 modal 改成底部抽屉（手机上不再盖满全屏、不再压住站点顶栏）+ 面板统计口径改文件级 |
| v1.6.2 | 2026-11-23 | `7a1f19a` | #83（8m21s） | 面板层级提到 `z-[1000]`（压过顶栏 999 / 底栏 600）、高度收到 62vh、底栏按钮不再被 nav 遮住 |
| v1.6.3 | 2026-11-23 | `c6e9849` | #84（11m7s） | 登录页版本号跳自己仓库、电视端文案去上游品牌；版本号改为 `version.ts` 单一真值派生 |
| v1.6.4 | 2026-11-23 | `410b21e` | #85（11m40s） | 图片代理认新番剧镜像域名 `bgm.lat` / `api.bgm.lat`（上游换镜像后封面 Referer 会被豆瓣顶掉） |
| v1.6.5 | 2026-11-23 | `33a0698` | #86（8m17s） | 换源按集号对齐、集数不够退最后一集并提示；源排序加「最近 6 小时成功过」加权 |
| v1.6.6 | 2026-11-23 | `def4323` | #87（11m47s） | 搜索响应按源截断（1.03MB→302KB、536→120 条）；源健康分持久化到 kvrocks，重启不丢；弹幕请求失败 60 秒短路 |
| v1.7.0 | 2026-12-04 | `63ffc91` | CF Git 构建 | 加开 Cloudflare Workers 免费版线路：D1 存储 + OpenNext + Git 自动构建；构建期强制注入 `NEXT_PUBLIC_STORAGE_TYPE=d1`（修掉播放记录只存本地浏览器、D1 数据读不到）；正式站 194 条观看记录迁入 D1 |
| v1.7.1 | 2026-12-11 | `a4d82da`、`7f9aa0f` | 本地 `build:cloudflare` + `wrangler deploy` | 吃上游 v227.2.0：时刻表数据源（anilist / yuc / 自动选择）+ bangumi-proxy 脚本改点击时才加载；补 yuc 服务端路由与后台新字段落库；`wrangler.toml` 固定关掉 workers.dev 与预览 URL |

> 2026-12-10 的 CF 线路修复（D1 绑定 / 迁移 / 构建期变量 / `probe.txt`）属**部署侧抢修**，没动运行代码、Docker 正式站也没受影响，按第四节规则五**不占版本号**；站内仍显示 `v1.7.0`。等下一次真改了业务代码再一起递进。

> 2026-12-11 的 WAF 自定义规则、`workers.dev` 关闭、副本仓库 `nova-moontv-lab` 同样**不占版本号**：全是 Cloudflare 面板配置与仓库结构变动，线上运行代码一行没改。

---

## 四、版本号规则（自 v1.3.0 起生效）

1. **一次上线 = 一个版本**。任何改动只要部署到正式站，就必须递增版本号，不允许「悄悄改了但版本不动」。
2. 三处必须同步：
   - `src/lib/version.ts` 的 `CURRENT_VERSION`（站内显示以此为准）
   - `VERSION.txt`
   - `package.json` 的 `version`
3. 递增方式：
   - 新功能 / 优化 → **minor +1**（`1.3.0` → `1.4.0`）
   - 纯修复（不改行为预期）→ **patch +1**（`1.3.0` → `1.3.1`）
   - 架构级 / 破坏性变更 → **major +1**（`1.3.0` → `2.0.0`）
4. 每个版本在「第三节 版本记录」追加一行：版本 / 日期 / 提交号 / 构建号 / 一句话内容。细节写进「第二节 时间线」对应的日期段落。
5. 版本号只在**真正上线后**才定稿；只在测试环境验证过、没上正式站的，不占用版本号。
6. 站内显示的 `vX.Y.Z` 必须与线上镜像对应的提交一致；发现不一致，以本文件记录为准回查。

---

## 五、部署与回滚（运维事实）

- 服务器：`45.197.146.94`（2 核 / 957MB 内存 / 4G swap / 39G 磁盘 / 3M 带宽，Ubuntu 22.04）
- 正式站目录：`/opt/moontvplus`（`docker-compose.yml`）；源码工作区：`/opt/custom-moontv`
- 容器：`moontv-core`（3000）、`moontv-kvrocks`（6666，存配置/用户/收藏）、`npm-app-1`（80/81/443，反代与证书）、`dockercopilot`
- 域名：`主站域名` → NPM 反代 → `moontv-core:3000`
- 发布链路：`git push main` → GitHub Actions「Build & Push Image」 → `docker pull ghcr.io/ffuufuu/nova-moontv:latest` → `cd /opt/moontvplus && docker compose up -d --force-recreate`
- 回滚：旧镜像保留为 `ghcr.io/ffuufuu/nova-moontv:rollback-prev`，把 compose 里的 tag 改回它再 `up -d` 即可；代码侧 `git revert <commit>` 后重新构建。
- 配置查看：`docker exec moontv-kvrocks redis-cli -p 6666 --raw GET admin:config`
- 磁盘回收：每次发版都会留下一个 1.5G 的旧镜像（untagged）。2026-11-23 一次 `docker image prune -f` 回收 5.0G（49% → 34%）。已挂 **每周 05:00**（`0 5 * * 0 /usr/local/bin/moontv-docker-prune.sh`，只清悬空镜像 + 7 天前的 builder 缓存，日志 `/var/log/moontv-docker-prune.log`）；`/opt/disk-check.sh` 每 30 分钟检查一次水位，阈值已从 85% 降到 **75%**，越过就自动 prune 并写 `/var/log/disk-alert.log`。
- 镜像保留策略：只留 `latest`（当前版本）+ `rollback-prev`（上一版本），回滚位每次发版自动前移。

---

## 六、踩过的坑（留给以后的自己）

1. **GHCR 拉取**：仓库转私有后服务器上没有登录凭证，`docker pull` 报 `lease does not exist: not found`（其实是清单可匿名读、层要凭证的混合表现）。做法：后台 `nohup docker pull` 慢慢拉，1.5G 在 3M 带宽约 25 分钟；瞬时失败先重试再判断。
2. **镜像 tag 会被误删**：清理镜像时把 `latest` 的 tag 删了，容器还在跑但 `compose up` 会去拉。补 tag：`docker tag <sha> ghcr.io/ffuufuu/nova-moontv:latest`。
3. **`src/lib/search-cache.ts` 是上游已有的分页缓存**：不要覆盖，自建缓存要另起文件（现在是 `src/lib/search-result-cache.ts`）。
4. **流式搜索有两条完成路径**：`maybeComplete()`（Emby/脚本）和 API 源的内联 `complete` 分支。加逻辑时两边都要写，否则就是「有缓存但不生效」。
5. **测试站 kvrocks 用户数据不能 `GET`+`SET` 复制**：`user:*` 是 hash，必须 `DUMP`/`RESTORE`，否则登录报 `WRONGTYPE`。
6. **手机端 iframe 内嵌后台**：桌面模拟通过不代表真机能滚，三次都栽在这里，已封存。
7. **豆瓣 `81.70.124.99:443` 会偶发 ConnectTimeout**：首页 Hero 空白的根因，已用 4s 超时 + 兜底解决。
8. **Actions 构建失败的具体 TS 报错在页面里拿不到**：日志面板虚拟化，annotation 只给 buildx 的 `exit code: 1`。**唯一可靠打法**是 `git archive HEAD` 拿回本地，`pnpm install --frozen-lockfile --ignore-scripts` + `npx tsc --noEmit`，再 `next build` 全量验证；别在页面上反复猜。
9. **上游合并后 `sync/*` 必须先提交再跑脚本**：`git reset --hard` 会把 sftp 上传未提交的 `sync/*` 一起回滚，导致脚本“莫名其妙变回旧版”。
10. **基线有两份来源会打架**：`check.py` 原先被 `/opt/upstream-check/base.txt`、`base-version.txt` 强覆盖；现在已改为 `sync/upstream-state.json` 优先，两个 txt 只做兜底。合并后记得同步 state.json。
11. **`package.json` 的 version 还没跟上 1.6.0**（仍是 1.5.1，`version.ts`/`VERSION.txt` 已是 1.6.0）。因为改它就会触发一次构建，先留到下一次真实改动一起推，别单独为它跑一次 CI。
12. **`workers.dev` 在云主机上不通**（curl 30 秒超时），CF 线路的一切自测都走自定义域 `Worker 备用域名`。反过来，`/accounts/{a}/workers/scripts/{name}/content/v2` 拉下来的线上产物是「线上到底编译出了什么」的唯一可靠证据 —— 比反复重新构建去猜快得多（这次就是靠它一眼看出 `getStorage()` 被摇成 null）。
13. **改 Worker 绑定必须 `multipart/form-data`**：`PATCH /workers/scripts/{name}/settings` 用 JSON 会 415；而且要把原有 bindings 全部带上（`ASSETS`、`WATCH_ROOM` 漏了就是白屏 / 观影室挂），文本变量也一并原样回填。
14. **新增的静态文件要放进 `public/` 再 build**，别只往 `.open-next/assets/` 里拷 —— 后者是产物目录，下一次构建就被覆盖；`probe.txt` 一丢，AxisNow 拨测全 404，优选直接判全挂。
15. **`npx wrangler` 会间歇性 `not found`**（npx 缓存被清），装全局最稳：`npm i -g wrangler@4.60.0`，可执行文件在 `~/.npm-global/bin/wrangler`。
16. **浅克隆推不动新仓库**：本地工作目录是 `--depth` 克隆（有 `.git/shallow`、`rev-list` 只有 2 条），`git push` 到新建仓库直接报 `remote: fatal: did not receive expected object …` + `remote unpack failed: index-pack failed`。先 `git fetch --unshallow origin` 补全（96 条提交）再推，别急着怀疑网络。
17. **WAF 自定义规则必须走 Rulesets API**：`PUT /zones/{zone}/rulesets/phases/http_request_firewall_custom/entrypoint`。旧版 `/zones/{zone}/firewall/access_rules/rules` 即使 Token 有完整 Zone 权限也一律报 Authentication error。免费版上限 **5 条**，把「路径 + UA + 方法」合并成一条能省名额。
18. **XHR 接口不能用 WAF 质询**：登录是页面里 `fetch('/api/login')` 发出的，撞上 Managed Challenge 会直接拿到 403，登录当场就废。给人机验证只能走应用层（Turnstile 之类），别指望 WAF。
19. **Bot Fight Mode 要 Bot Management 权限**：普通 API Token 调 `PUT /zones/{zone}/bot_management` 报 Authentication error；面板入口在「安全性 → 安全规则 → 机器人 → 机器人攻击模式」，不在「AI 爬虫控制」那一页，按后者去找一定找不到。
20. **加「方法白名单」类 WAF 规则前，先把应用实际用到的方法列一遍**：`2026-12-11` 那条规则只放行 GET/POST/HEAD/OPTIONS，结果 `DELETE /api/playrecords`（删除播放记录）被 403 挡死，前端只报「删除失败」，日志里看不出原因。教训是**别按「浏览器正常只发这四种方法」想当然**，现代应用大量使用 DELETE/PUT/PATCH。查法：`grep -rn "method: 'DELETE'\|method: 'PUT'\|method: 'PATCH'" src/`，再叠加接口文件里 `export async function DELETE/PUT/PATCH`。
21. **Cache Rules 建了不等于生效**：要看目标路径是否真的有流量。`/api/image-proxy` 这条规则建好后两小时只等来 2 次 401，因为豆瓣封面走哪种代理由后台配置决定（5 种走法，见 `src/lib/utils.ts` 的 `buildDoubanImageUrl`），选了 `img3`/第三方 CDN 就完全绕开该接口。**先查流量、再判断规则有没有意义**。
22. **`server` 响应头删不掉**：Transform Rules 对它执行 `remove` 会报 `'remove' is not a valid value ... on header 'server'`，属 Cloudflare 保留头。删 `x-powered-by` 仍然有效，别在这上面浪费时间。
23. **`wrangler deploy` 会把关掉的 workers.dev 重新打开**：`wrangler.toml` 里没写 `workers_dev` / `preview_urls` 时，wrangler 按默认值 `true` 处理，每次部署后泛域名 `*.workers.dev` 和预览 URL 又活过来（12-11 一天内踩了两次）。必须在 `wrangler.toml` 里显式写 `workers_dev = false` 与 `preview_urls = false`，别只在面板里关。
24. **`next.config.js` 的 `webpack()` 对客户端会被调用两次**（现代 JS + 旧版 JS），在里面用 `fs.cpSync` 往 `public/` 覆盖拷贝会两个进程互相 unlink 对方刚写的文件，报 `Error: , Success ... errno: 0, syscall: 'unlink'`，而且是**偶发**——同一份代码上次能编过。解法是模块级标记「只拷一次」（`libbitsub` 已加）。同理，构建失败时先看是不是并行拷贝/并发写，而不是先怀疑代码。

---

## 七、封存区（不要再动）

- `ffuufuu/nova-cinema`、分支 `design/mobile-v1`（HEAD `1d5aad1`）：手机端紫蓝 UI 实验，真机划不动，冻结。
- `ffuufuu/moontv-apk`（main `8450127`，目录 `nova-web-mobile-v1/`）：上述实验的归档。
- 测试站 `/opt/nova-test`：2026-11-22 关停，只留数据卷，不再新起。

---

## 八、还欠着的

### 8.1 仍未解决（按优先级）

- ~~**A1 登录限流**~~：**2026-11-24 用户明确否决（「不弄」「次次说」），不再提议**。现状记录：登录接口无失败计数/封禁，站长账号为弱口令，公网可达；用户接受该风险，此事封存，除非用户主动要求；
- **A2 备份演练 + 异地**：已有每日自动备份（`/opt/moontv-backup.sh` 每天 04:30 打包 kvrocks 卷到 `/opt/backup/moontv`），但**没验证过恢复流程**，也没有异地副本，机器挂了备份一起没。
- **上游本次 20 个 manual 文件还没吃**：`play/page.tsx`（+925/−109）、`admin/page.tsx`（+231/−326）、`search/ws/route.ts`（+100/−2）、`source-detail`（+58/−96）、`tvbox/subscribe`（+100/−89）、`types.ts`（+23）等。本版红利是 TVBox 订阅源，但 tvbox-bridge 家族被我们整体排除，要不要引入需要拍板；`play/page.tsx` 是我们重写过的（v1.5.1 自动切源），**不建议盲目合并**。

### 8.2 候选清单（2026-11-22 与用户过过一遍，用户说「先这样」，都还没动）

加固 / 运维：

| 编号 | 内容 | 备注 |
|---|---|---|
| A1 | ~~登录失败限流 + 封禁 + 换强口令~~ | **已否决（2026-11-24），不要再做也不要再提** |
| A2 | 备份解包验证 + 每周同步异地一份 | 出事救命 |
| A3 | 告警：容器挂/磁盘满/带宽打满 推 Telegram 或邮件 | 需要先搭 bot |
| A4 | 日志轮转（容器日志 + `/var/log` logrotate） | 防半年后撑爆盘 |
| A5 | 源体检日报：每天探 35 个源，输出死/慢/正常报表挂面板 | 可替代 A3 的一部分 |

功能：

| 编号 | 内容 | 评估 |
|---|---|---|
| B1 | 追剧提醒：记住看到第几集，新集上线首页提示 | 最像正经产品，改动中等 |
| B2 | 自建片单 / 收藏集，可排序、可分享链接 | 改动小 |
| B3 | 「今晚看什么」：观看记录 + 豆瓣评分算一条首页推荐 | 有 `smart-recommendations` 底子 |
| B4 | PWA：手机加桌面图标、秒开、离线壳 | 改动小，手机体感明显 |
| B5 | 拼音/首字母搜索（`qyn` → 庆余年）+ 别名映射 | 改动小 |
| B6 | 观影统计：本月看了几部 / 多少小时 / 最爱源 | 纯展示，不动布局 |
| B7 | TV 端遥控器适配 + Android TV 构建 | 改动大，看电视频次低时不值 |
| B8 | 一键分享某部片的短链 | 改动小 |

用户当时的倾向：~~先 A1~~ + A2，功能上优先 **B1**，顺手 **B4 + B2**；不建议 B7，A3 若嫌搭 bot 麻烦先用 A5 替代。

2026-11-24 补充：**A1 已被用户否决**（见 `docs/decisions.md`）。此后提议运维项直接从 **A2** 起，A1 永不再出现在建议里。

### 8.3 已关闭（不用再想）

- ~~海报图实时走外网代理~~：v1.5.0 已加本地磁盘缓存（10 张 6.22s → 0.10s）；
- ~~搜索结果同片多源重复~~：上游自带聚合视图，实测 `三体` 577 条 → 289 组，无需再实现；
- ~~服务器层小优化~~：v1.5.0 已删废镜像（回收 7.46GB）、停用 `fwupd`/`multipathd`、`apt-daily-upgrade` 加 `MemoryMax=200M`。

### 8.4 CF 线路待办（2026-12-11 新增，全部未动）

| 编号 | 内容 | 现状 / 做法 |
|---|---|---|
| C1 | 联通专用优选域名 | 联通比电信/移动慢 100ms 左右，根因是公共优选池基本按电信/移动测；且站点无 AAAA 记录，联通 IPv6 优先却解析不到 v6。方案：在自己的联通网络跑 CloudflareSpeedTest 选最优 CF IP，DNS 加**仅 DNS（灰云）**的 A 记录（如 `备用优选子域`），再加进 AxisNow 联通规则、挪掉 `优选域名 C`。**先 v4**，v6 等联通手机实测明显更快再补 AAAA。等用户回传实测 IP |
| C2 | 播放页超分模块按需加载 | `src/app/play/page.tsx:17` 静态引入 `@/lib/anime4k`，编译后单 chunk **3.4MB**（`84d931df…js`）。超分依赖 WebGPU，多数手机浏览器不支持且默认关闭，等于每个进播放页的人都白下 3.4MB。改 `await import()` 按需加载即可，**收益最大，风险最低** |
| C3 | 封面代理加边缘缓存 | **规则已建，暂不生效**：Cache Rules 已把 `/api/image-proxy` 设为可缓存（走源站 TTL），但站点当前没把封面走这个接口（豆瓣封面 5 种走法，见 `buildDoubanImageUrl`），两小时只有 2 次 401。规则留着无害；等封面真的慢/图裂，把后台「豆瓣图片代理方式」切成「服务器代理」即刻生效 |
| C4 | 清静态垃圾 | `public/screenshot1/2/3.png` 共 18.1MB（只有 README 引用，站点页面不用）、`music/effects/*.wav` 约 2MB（音乐模块已删）。挪走前先改 README 引用，部署包能小 18MB，对访问速度影响不大，属清理 |
| C5 | 搜索缓存改 Cache API | v1.2.0 的结果缓存是进程内存，Workers 上 isolate 随时回收，命中率低。换 Cache API 才能跨 isolate 生效 |
| C6 | ~~Turnstile 上线（零代码）~~ | **✅ 2026-12-11 已完成**。后台内置，未改一行代码：CF 建 widget（托管式）→ 站点后台「站点设置」填 Site Key `0x4AAAAAAGqo60p2jpvLP2FG` + Secret Key → **登录和注册两个开关都打开**，实测验证正常通过 |
| C7 | 最后 1 条 WAF 名额 | 可选：挡 `/api.php/provide/vod`（有人在用 WARP 出口采集）。自己也要用这个接口就别挡 |
| C8 | 实验部署隔离（硬约束） | lab 仓库若要上线，必须换 Worker 名（如 `moontv-lab`）+ 独立域名（`实验子域` 之类），**绝不能接 `Worker 备用域名/*` 这条路由**——一个域名同时只能一个 Worker 响应，接上去就把线上顶掉 |

> 只做了评估、没动代码的四项（C2–C5）都需要重新 `pnpm build:cloudflare` + `wrangler deploy`（约 10 分钟）并跑一遍全站回归，用户尚未拍板。

> 2026-12-11 当天已完成：C6 邀请码之外的部分——**告警已挂**（Workers 实时问题 → 邮件）、**指纹头已删**（`x-powered-by`）、**WAF 第 5 条已上**（`cf.threat_score gt 20`，并顺手修掉 DELETE 被误拦），详见第二节 12-11 段。**C6 的邀请码开关用户决定暂不开**；C7 的最后一条名额已被 `cf.threat_score` 用掉，不再有名额。

## 2026-12-12 隐私收尾（脱敏终验）

- **内容级**：`wrangler.toml` 的 `USERNAME`/`PASSWORD`、`sync/verify.sh` 的冒烟账号、文档里的订阅 token 与实验子域，全部换成占位符；真实值只留在 CF 面板，部署走 `wrangler deploy --keep-vars`。
- **元数据级**：提交作者/提交者邮箱统一为 `ffuufuu@users.noreply.github.com`，个人邮箱与主机名邮箱已清。
- **历史级**：多轮 `git filter-repo` 重写后，全历史扫描个人邮箱、两处域名、订阅 token、站长账号密码，命中数均为 0。
- **公开面**：`nova-moontv-lab` 为全新仓库，旧库改名转私有后已删除，旧提交按 SHA 访问一律 404。9 个工作流仍为禁用，secret scanning 与 push protection 已开。
- **结论**：主库私有自用、lab 公开展示，两边 HEAD 一致（标签 `v1.7.1`），站点未受影响。

## 2026-12-12 恢复「AI 设定」面板 + 账号密码转加密变量

- 后台 AI 配置面板在两笔「精简」提交里被摘掉（`chore(精简)` / `fix(精简)`），`AIConfigComponent` 成了没人渲染的死代码，界面上自然找不到 AI 问片开关。本次把「AI 设定」折叠页挂回去，插在原占位注释 `{/* AI配置标签 */}` 处。
- 部署踩坑：`wrangler deploy --keep-vars` 只保**加密变量**，明文 `USERNAME`/`PASSWORD` 会被 `wrangler.toml` 的占位符覆盖，后台直接登不上。改为 `wrangler secret put` 设加密变量，并从 `wrangler.toml` 删掉这两个键。
- 回归：`/login` 200、首页 307、`/api/ai/chat` 401（路由在）、绑定清单含 `DB`(D1) + `WATCH_ROOM`(Durable Object) + 两个 secret。

## 2026-12-12 画质锐化（WebGL2，手机可用）

- **背景**：原版超分走 `anime4k-webgpu`，每帧把视频从硬解直通拷进 GPU 纹理再跑多层 CNN，手机上打破零拷贝、发热掉帧，且对真人片有油画感。用户诉求是「手机和电脑都真正跑得动」。
- **新增** `src/lib/cas-sharpen.ts`：WebGL2 单 fragment pass 的对比度自适应锐化。输出尺寸 = 视频原生尺寸（不放大），平坦区几乎不动、细节区才加压，末尾夹回局部极值防白边。帧循环优先用 `requestVideoFrameCallback`，回退 rAF。
- **自动降级**：单帧上传+绘制耗时 EMA 超过 13ms 连续 90 帧 → 自动关闭并提示「设备性能不足」；跨域读帧抛 SecurityError → 自动关闭并提示「该片源不支持锐化」，原始 video 恢复显示。
- **交互**：播放器设置新增「画质锐化」开关与「锐化强度」（轻 0.2 / 标准 0.35 / 强 0.55），状态存 `enable_sharpen` / `sharpen_strength`；与 Anime4K 超分互斥，开一个自动关另一个；换集重建播放器后自动重新挂载。
- **定位说明**：锐化不增加信息，只提高边缘对比度，主观更「实」。真糊（1080p 标称但码率 1–1.5Mbps）靠它救不回来，仍以换更高码率源为主。
- 回归：构建通过（`.open-next` 产物含锐化代码），部署版本 `b360c9a8-32bd-483e-8b15-aeedd3fb6e46`，`/login` 200、首页 307、绑定清单 9 项含 USERNAME/PASSWORD secret。

## 2026-12-12 画质六件套（码率路由 / 起播档位 / 风格 / 去块 / 指标 / 雷达）

- **源画质雷达**：新增 `/api/source-probe`（nodejs runtime）。服务端拉 m3u8，解析 `#EXT-X-STREAM-INF` 的 `BANDWIDTH` / `AVERAGE-BANDWIDTH` / `RESOLUTION` / `CODECS`，相对 URI 会补全成绝对地址；支持批量（≤20 个、并发 4）。安全上只放行 http/https、拒绝 localhost 与私网/环回/CGNAT 地址、8 秒超时、512KB 截断，避免变成开放代理。
- **播放页接入**：设置里新增「源画质雷达」，打开后列出当前集所有直链源的真实码率并排序，标「虚标」（1080p < 2.5Mbps、720p < 1.2Mbps）、「非直链」、「正在播放」，底部两键「重新体检」「切到最高码率」。
- **起播档位**：hls.js 加 `capLevelToPlayerSize: false` 与 `abrEwmaDefaultEstimate: 4Mbps`；`MANIFEST_PARSED` 里按 `bitrate × 编码加权`（HEVC 1.15、AV1 1.2，且需 `MediaSource.isTypeSupported` 验证）选出最佳档并设 `startLevel`，只影响起播，后续仍走 ABR。
- **画质风格**：`原色 / 清晰 / 影院` 三档纯 CSS filter（对比度、饱和、亮度微调），同时作用在 video 与叠加画布上，切换零成本。
- **深度去块**：锐化 shader 增加 `uDeblock`，前置一遍 8 邻域双边平滑（`exp(-d²·60)`，只平滑颜色相近的像素），压掉低码率 8×8 块效应后再锐化；默认关闭。
- **实时画质指标**：角标显示 `1920×1080 | 4.2Mbps | 60fps | 掉0`，码率优先取 `hls.levels[currentLevel].bitrate`，单码率清单退回服务端探测值。
- **锐化改为默认关闭**：不再读 `enable_sharpen` 自动开启，只在本次会话手动开过才在换集后自动重挂（`sharpenSessionRef`），刷新页面即回到关闭状态。
- **回归**：构建通过；部署版本 `4b4a7a91-9558-4e69-9e24-c7a3c05e0971`；`/api/source-probe` 未登录 401（鉴权后才可达）；m3u8 解析用 5 档测试清单验证（最高档 6.22Mbps 识别正确）。

### 画质雷达修正（同日）

- **问题**：首版雷达把几个采集源全测成 `8.4Mbps / 800p`——`8.4Mbps` 恰好是 `8388608` bit，采集站普遍把 `BANDWIDTH` 写成这个占位值，直接读属性等于抄假数据。
- **改法**：清单里的 `BANDWIDTH` 只当线索，真正取值改为**实测**——挑最高档的媒体清单，取前 3 个分片，`HEAD` 拿 `Content-Length`（拿不到再用 `Range: bytes=0-0` 读 `Content-Range` 总长），用 `字节数×8 / 累计时长` 算真实码率。本地用公开测试流验证：声明 6.22Mbps，实测 6.67Mbps，误差 7%。
- **展示**：实测值正常显示并标绿色「实测」；测不出来的显示灰色「标称 x.xMbps」；「虚标」判定只在实测值上生效，避免拿假数据判假。
- **顺带修的 UI**：设置项去掉 `tooltip`（移动端会把提示文字和标题挤在一行、溢出屏幕）；雷达入口不再回写「正在探测」到菜单右侧；面板底部留出导航栏高度，按钮不再被挡住。

## 2026-12-12 画质面板改版（腾讯视频式档位）

- **按用户意见调整**：撤掉「实时画质指标」角标与「源画质雷达」面板（雷达能力保留在服务端，供档位计算使用），菜单里散落的六项收敛成一个「画质」入口。
- **新面板**：右侧抽屉式卡片，三块——清晰度（自动 / 4K / 1080P / 720P / 480P）、画面风格（原色 / 清晰 / 影院）、锐化（关 / 轻 / 标准 / 强），外加深度去块开关。
- **清晰度行为**：优先切当前源内部的多码率档（`hls.currentLevel`）；当前源没有该档时，自动换到探测结果里该分辨率码率最高的源（`handleSourceChange`，进度会保留）。每张卡显示该档「几个源可用 + 最高码率」，无可用源置灰。
- **顺手修的 bug**：上一轮删探测代码时把 `MANIFEST_PARSED` 的 `});` 一起切掉了，导致构建报 `Expression expected`，已补回。
- 回归：构建通过，部署版本 `b7adc2c6-a36e-4b84-a2d4-73a06a0b2658`。

## 2026-12-12 画质处理链重做为单 pass（方案 B）

- **问题**：腾讯式档位面板里「清晰度」依赖多码率源实测，采集站大量单码率清单，档位经常只剩「检测中」，面板半空壳。用户要求「先出方案」，并选了**方案 B：把去块、亮度锐化、双尺度结构对比、风格调色合并进一个 WebGL2 pass**，而不是串多个 pass。
- **重写** `src/lib/cas-sharpen.ts`：单 fragment shader 内依次执行 ① 去块（8 邻域双边）② 亮度锐化 ③ 双尺度结构对比（细尺度 + 粗尺度加权）④ 影调曲线 ⑤ 风格调色。参数化 `QualityPreset {strength, deblock, clarity, denoise}` 与 `StylePreset {contrast, saturation, warm, lift, highlight}`，controller 暴露 `stop / setQuality / setStyle / getAverageCost`。
- **面板收敛**：删掉清晰度档位整套逻辑（含客户端探测调用、`applyQualityLevel`、`currentHeight`），改为「画质档（关/轻/标准/强）+ 画面风格（原色/清晰/影院）+ 按住看原画 + 状态行」。`source-probe` 服务端保留，客户端封装 `src/lib/source-probe.ts` 变成暂时无人调用。
- 部署 `78b3ea09-d983-48fc-b07d-a2254a342da9`（提交 `12411e2`）。

### 画面风格扩到 6 档（同日）

- 用户连问两轮「再给几个」，最终定 **鲜艳 / 柔和 / HDR感**。
- shader 新增 `uLift`（gamma 式提暗部）与 `uHighlight`（软肩压高光），执行顺序调整为**影调先于调色**，避免提亮后饱和度失真；HDR 档与画质档内部联动（strength×0.82、clarity×0.7、deblock+0.18），避免叠加过冲。
- 部署 `05df851b-4974-4835-99a5-6bccd7a04185`（提交 `de51fcd`）。

## 2026-12-12 S级 + A级功能落地

用户选定「S级 2+3、A级考虑、B级 2 3」，先问「网站能原生支持吗」——逐项判断后确认：云主机无 ffmpeg、跨域直链读不到帧、iOS 原生全屏下 CSS 失效、Worker 边缘测速不代表用户链路。随后「弄吧，你自己看着办」，落地以下项：

- **人声增强 + 音量增益**：新增 `src/lib/audio-enhance.ts`，链路 `MediaElementSource → 90Hz 高通 → 2.6kHz 峰值(+6dB) → 压缩器 → 增益`。`createMediaElementSource` 对同一元素只能调一次，按 `WeakMap` 缓存，换集复用。
- **视频降噪**：shader 加 `uDenoise`（比去块更宽 σ 的双边），跑在去块之前，画质档内置 0.12 / 0.26 / 0.42。
- **画面比例三档**：`objectFit` 取 contain / cover / fill，视频元素与渲染画布同步改，存 `aspect_mode`。
- **倍速细分**：加 1.75x；播放器就绪时强制 `preservesPitch = true` 并挂 `ratechange` 兜底，避免变调。
- **面板拆页签**：「画面 / 声音」两页，画质档、风格、比例在画面页，人声增强、音量增益在声音页。
- 未做：智能跳片头（采集源分片哈希不稳定）、自动选最优源（CORS + 测速不代表用户链路）。
- 部署 `2e10351a-7b40-4a18-8c44-b576d943d629`（提交 `1b0af20`）。

## 2026-12-12 面板形态反复五轮，最终回到玻璃网格浮层

这一轮全是交互形态的来回，代码净变化很小，记录下来避免以后重走：

1. 用户嫌面板铺满全屏（`fixed inset-0`）→ 改播放器下方卡片 → 用户「横屏不显示」→ 改播放器内浮层 + 全屏 `createPortal` 到 `document.fullscreenElement`。
2. 用户要求「弄成第二张照片里原生那种」→ 理解为仿原生外观，改成纯黑列表 + 二级选择 + 绿色对勾（提交 `9f18dee`，部署 `f3937921`）。
3. 用户澄清意图是「和原来的完美结合在一起」→ 把画质/风格/比例/对比原画/人声增强/音量增益全部并入 ArtPlayer `setting` 的原生 `selector`，删掉自建浮层（提交 `d233cef`，部署 `c9549d48`）。
4. 用户看后「还是喜欢原来那种」→ **两次 `git revert`**（先撤 `d233cef` 再撤 `9f18dee`）回到玻璃网格面板，提交 `a3dec6f`，部署 `68fac0b3-8c0c-4324-b82a-c4fe6b1cd269`。
5. 当前形态：播放器容器内 `absolute right-2 top-1/2 -translate-y-1/2 w-[240px]` 玻璃卡片，`bg-black/78 backdrop-blur-md`，选中态实心 `bg-emerald-500`，全屏时 portal 到全屏元素。

**教训**：这类面板外观不要自作主张改结构，先确认「是要换皮还是要换位置还是并进原生菜单」。

## 2026-12-12 音画同步 + 音量增益扩到 +12dB

- **音画同步**：`0–2000ms`，步进 100ms，存 `audio_offset`。实现是 Web Audio `DelayNode`（`createDelay(2.5)`）串在链路中，**只能让音频延后**；音频快于画面时浏览器侧做不了负延迟，界面已注明。
- **增益**：原声 / +6dB / +12dB，`MAX_GAIN = 4.0`；链路末尾加限幅器（threshold −3、knee 0、ratio 20、attack 0.002、release 0.12），防止 +12dB 削顶。
- 顺带确认「播完自动连播下一集」站内本来就有（`video:ended` 跳下一集并跳过被过滤集数，观影室房员禁用），无需改动。
- 部署 `46e06737-2877-42ec-8ed7-94f7b62fad55`（提交 `7ea144d`）。

## 2026-12-13 选集视图模式持久化 + 跟随个人习惯

- **问题**：用户点「网格视图」，刷新或重进播放页又变回列表。
- **根因**：`src/components/EpisodeSelector.tsx` 里 `episodeViewMode` 初值硬编码 `'grid'`，切换只改内存；另有一条 `useEffect` 在 `hasRichEpisodeNames` 为真且用户未手动切过时强制切 `'list'`，把刚切好的网格又盖回去。
- **改法一（提交 `1eeae79`，部署 `011d12a7`）**：初值从 `localStorage.episode_view_mode` 读；`userSetViewModeRef` 初始化为「本地已有偏好」；切换时写回。无分集名（弹幕 + TMDB 两路都空）时仍强制网格，避免列表里全是「第x集」占位。
- **改法二（提交 `5057b13`，部署 `3e651d1b`）**：用户要求「跟随个人习惯、各人不同」，因此不新增后台开关，改把 `episode_view_mode` 加进本地设置云同步白名单（`src/lib/local-settings-sync.ts`），换设备登录可一并恢复；并在 `applyRemotePayloadCore` 末尾广播 `moontv-local-settings-applied` 事件，选集面板监听后即时重读，不必刷新。
- **保持原状**：后台「播放与体验默认值 → 禁用集数标题获取」（`DisableEpisodeTitleFetch`）与用户菜单同名开关、单剧「手动矫正标题 → 保持数字网格」均未动。这三个是「不要标题只留网格」，优先级高于视图偏好；关着时标题照抓，视图偏好完全独立。

## 待办：卡死自动换源（failover，方案已定，未开工）

用户诉求：某些源会卡住不播放（源问题或网络问题），不会自动切到能用的源。已确认「换源后进度丢失 / 设置失效 / 列表太长 / 字幕弹幕丢失」均不是痛点，只有卡死不自愈这一项。

- **判定条件**（三条同时满足）：播放中（非暂停、非拖动、非后台）+ `video.currentTime` 连续 **8～10 秒**不推进 + `readyState < 3`；辅助参考 hls 的 `ERROR` / `BUFFER_STALLED`、`waiting` 事件。
- **分级动作**：第一轮只 `startLoad()` / `recoverMediaError()`，不换源（多数卡顿能自愈）；无效后再卡 5 秒才真正换源。
- **保留状态**：进度、倍速、音量、画质档与风格、音画偏移、全屏（切换在同一播放器内完成，不退出全屏）。
- **护栏**：切换后 20 秒冷却；单集最多自动切 2 次，之后提示「该集所有源都不稳定，是否重试」交用户决定；本次会话内记住坏源、选源跳过。
- **注意事项**：多源同上游时换源无效，应提示「多个源均无响应，可能是网络问题」；判据用「推进速度」而非绝对时间，慢但能走的不算卡。
- **建议路径**：先只做检测 + 轻提示（「这个源卡住了，换源？」+ 一键切换 / 忽略）跑几天校准阈值，再开自动（设置里加开关，默认开）。用户当前指示：**先记着，暂不开工**。

## 2026-12-13 画质手动微调 + 网络自适应降档

- **手动微调（B级2）**：画面面板新增亮度 / 对比 / 饱和三个滑块，范围 −30～+30、步进 5，存 `picture_tune`（JSON）。实现是在风格档之上做乘法叠加：`contrast × (1+tune)`、`saturation × (1+tune)`、新增 shader uniform `uBrightness` 乘在影调之后、调色之前。CSS 兜底路径同样叠加，所以 WebGL 不可用或用「关档 + 原色」时滑块也有效果。
- **联动**：微调非零即视为需要处理链（`needPictureChain`），避免「档位关着拖滑块没反应」；点「重置」清空并落盘，若此时档位与风格都回到默认则顺手收掉处理链省电。
- **网络自适应（A级2）**：只读「前方缓冲秒数」，不读源、不测速，hls.js / 原生 HLS / 直链通用。连续 6 秒缓冲 < 2 秒 → 自动降一档增强；连续 10 秒缓冲 > 10 秒 → 升回用户选的档；中间区间清零做滞回，防阈值边上横跳。两道护栏：20 秒冷却、用户选的档是天花板（只往下压，不往上越）。
- **不改源**：自适应只改 shader 参数，不换源、不黑屏；关开关立即把实际档位拉回用户选的那档。状态行显示成 `1080P · 标准→轻 · 处理中 3.1ms`，降档/回升会弹一次 notice。
- 开关存 `adaptive_quality`，默认开。
- 部署 `942e1cf8-bfd7-43ba-ade6-d41f2e93da72`（提交 `1e1bbe4`），`/login` 200。

## 2026-12-13 CI 迁移：公开仓部署 + 私有仓镜像

- **背景**：Cloudflare 的「连接到仓库」对私有仓反复报「由于发生内部错误，无法提交表单」，冒烟几轮无解。改为走 GitHub Actions。
- **架构调整**：`nova-moontv-lab`（公开）成为唯一改动入口与部署源；`nova-moontv`（私有）降级为镜像。
  - `.github/workflows/auto-deploy.yml` 加 `if: github.repository == 'ffuufuu/nova-moontv-lab'`，私有仓只跳过不部署，避免同一提交被两边各部署一次。
  - 新增 `.github/workflows/mirror-to-private.yml`：公开仓 push 后把同一提交推回私有仓，保证两边 HEAD 一致；同样用仓库名判断，私有仓内不执行。
- **踩到两个坑**：
  1. `PRIVATE_SYNC_TOKEN` 带尾随换行 → `fatal: credential url cannot be parsed`，工作流里用 `tr -d '\r\n[:space:]'` 清掉。
  2. `actions/checkout` 会写死 `http.https://github.com/.extraheader`，优先级高于 URL 里的凭据，导致拿公开仓的工作流令牌去推私有仓、报 `Repository not found`。推之前必须 `git config --local --unset-all http.https://github.com/.extraheader`。
- **仓库密钥**（公开仓）：`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`、`PRIVATE_SYNC_TOKEN`。私有仓原有的部署密钥保留但已不触发部署。
- **验证**：公开仓 Actions 构建 3 分 16 秒成功，部署版本 `c00b46db-d13d-4c33-82d5-a5470570ee52`；私有仓对应工作流显示 skipped；两边 HEAD 均为 `651a9bc`；`/login` 200。
- **待改进**：`PRIVATE_SYNC_TOKEN` 目前复用 gh CLI 的 OAuth 令牌（`gho_`），作用域覆盖账号下所有仓库，建议后续换成只对 `nova-moontv` 有 Contents 读写权限的细粒度 PAT。
- **反向同步（同日补）**：新增 `.github/workflows/mirror-to-public.yml`，私有仓被直接改动时把 `main` 快进推回公开仓，两个仓从此双向自动对齐。私有仓密钥 `PUBLIC_SYNC_TOKEN`，只做快进、分叉直接报红不强推。

## 2026-12-13 部署文档对齐新架构（本条为当前停止点）

- **`docs/cloudflare-deploy.md` 按「从零装机」重写定位**：日常更新不再走它，`main` 一 push 自动部署；文档只管新账号/新库/新 Worker 的装机全流程。
  - 明确两条工作流分工：`Deploy to Cloudflare`＝装机专用（建 15 张表、补站长行、改库 ID、写 `[vars]`，手动触发）；`自动部署（main 分支）`＝日常更新（只构建+部署，只认两个 CF 密钥，不碰库和配置）。
  - 第一节补「两个 GitHub 仓」对照表（部署仓公开、镜像仓私有）。
  - 第五节 Secrets 加分工说明：装机要全 6 个，日常只要 `CLOUDFLARE_API_TOKEN` + `CLOUDFLARE_ACCOUNT_ID`。
  - 第七节改为「装机这一把必须手动」，并解释新库直接上自动部署会因缺表/缺站长行导致一登录就写不进去。
  - **新增“装机后把真实 Database ID 写回仓库 `wrangler.toml`”一节**：工作流只在构建临时目录替换 ID，不提交回仓库，不写回会导致后续自动部署连错库。
  - 第十三节日常维护从「去点 Run workflow」改为 push 自动部署，并警告手动跑装机工作流会按 Secrets 重写 `[vars]`、空值会覆盖线上配置。
- **`docs/server-deploy.md` 小修**：版本 1.7.0 → 1.7.1；补镜像构建时机（仅代码改动触发，纯文档不构建，产出 `latest` + `:<sha>`）；注明两仓各产一份镜像（`nova-moontv:latest` / `nova-moontv-lab:latest`），挑一个用到底别混用；升级章节补 `docker compose pull` 显示 `Image is up to date` 即镜像未重建的判别方法。其余章节原样。
- **当前状态**：线上版本 `dbe789de-81cb-4050-836b-26e62ad647bd`，`/login` 200；两仓 `main` 同步在 `fd4f3d2` 之后的文档提交；用户决定“先这样，停”。
- **遗留待办**：
  1. 卡死自动换源（failover）：方案已定（见上节），一行代码未写。
  2. 工作流瘦身：用户已把所有工作流全启用，私有仓的 `Build & Push Image`（三条）与公开仓重复构建同一份代码，私有仓计费；建议只留公开仓那套，未执行。
  3. `PRIVATE_SYNC_TOKEN` / `PUBLIC_SYNC_TOKEN` 目前复用 gh CLI 的 `gho_` 令牌，作用域过宽，建议换细粒度 PAT。
  4. 画质面板「深度去块」是否恢复为独立开关或滑块（用户提过，选项 A 开关 / B 滑块，尚未选）。

## 2026-12-13 播放卡死自动换源（S1 落地，当天已整体回退，见 2026-12-14 章节）

- **诉求**：某些源直接卡住不播放（源问题或网络问题），播放器不会自己切到能用的源；此前只做了方案，这次落地。
- **判定**：每秒读一次 `video.currentTime`。播放中（非暂停、非拖动、非房员）+ `readyState < 3` + 连续 8 秒推进不到 0.2 秒 → 判为卡住。
- **两层动作**：
  1. 第一次卡 8 秒：只自救，`hls.startLoad(-1)`，有 `video.error` 时再 `recoverMediaError()`，不换源，提示「网络不稳，正在重试当前源」。
  2. 自救后仍卡 5 秒：才调 `tryAutoFailover` 换源，提示「当前源无响应，已自动切换备用源」。
- **护栏**：起播/换源后 12 秒宽限期；换源后 20 秒冷却；本集最多自动切 2 次；本次会话内卡过的源进黑名单不再切回；无其它源时提示手动换源；观影室房员（`playSync.shouldDisableControls`）完全不参与。
- **复用**：原先 HLS 连续 2 次 fatal 的那段“随便找一条别的源”逻辑改为走同一个 `tryAutoFailover`，现在也会计入次数、进黑名单、遵守冷却。
- **保留状态**：走的是既有 `handleSourceChange`，进度、倍速、音量、画质档与风格、音画偏移、全屏都由原流程延续。
- **相关状态**：`hlsInstanceRef`（自救用）、`badSourceSetRef`、`autoFailoverCountRef`、`lastFailoverAtRef`、`failoverGraceUntilRef`、`stallTicksRef`、`stallRecoverTriedRef`。
- 本地构建通过；自动部署成功，版本 `da66feb9-a626-4493-bedf-6ef187efb639`；`/login` 200。

## 2026-12-14 卡死问题真相：与换源无关，是画质画布 + 音频上下文

- **经过**：用户反馈「播放卡住、必须退出重进」，一度怀疑自动换源（S1）。S1 已 `git revert`（提交 `66904fa`），回退后仍复现 → 归因不成立。随后又加过一版「卡死自救（原地重载 + 重建 HLS 内核）」，用户明确不要，已 `git revert`（提交 `3c0273b`）；核对 `git diff 1e1bbe4 HEAD -- src/` 为空，`src` 回到加 S1 之前完全一致的状态（部署 `0feb5b69`）。
- **真因（用户自查确认）**：①画质处理链的 WebGL 上下文在手机切后台时被系统回收，丢失后所有绘制调用静默无效，canvas 永远停在最后一帧，而底下 video 其实在播——表现为「画面冻住」，手动关画质即恢复；②声音增强的 AudioContext 被系统 suspend 后，原代码的 `statechange` 处理器要求「video 未暂停」才 `resume()`，而 suspend 往往连带把 video 卡成 paused → 死锁，只有把音量增益调回「原声」触发一次 `apply()` 才恢复。
- **修复 1（画质，提交 `a8b02df`）**：`cas-sharpen.ts` 监听 canvas 的 `webglcontextlost` / `webglcontextrestored`（lost 时 `preventDefault`），上下文丢失即判定画面已死；新增 `getLastDrawAt()` / `isContextLost()`，`drawFrame` 在上下文丢失时不再刷新绘制时间；页面侧加「帧循环守护」——画质开着、视频在播、画面 2.5 秒没更新就静默重建整条链（2.5 秒冷却、`initPictureChain(true)` 不再弹提示），并监听 `visibilitychange`，回到前台 0.7 秒内补一次检查。
- **修复 2（音频，提交 `0f31921`，仅缓解未根治）**：`audio-enhance.ts` 的恢复逻辑改为无条件 `resume`（只在页面可见时执行），新增 `visibilitychange` 触发恢复、`apply()` 对任意非 `running` 状态都尝试 `resume`；控制器新增 `nudge()`，页面每 4 秒 + 回到前台各调一次，且仅在 `audioEnhancerReadyRef` 为真时执行。部署 `4b7e4df3-bbeb-4efc-a610-ed153dbd874e`。
- **修复 3（音频，提交 `c6913b1`，根治）**：真因是 `createMediaElementSource` 不可逆——页面一加载就按上次存的 +6dB 建图，而此时无用户手势，`AudioContext` 停在 `suspended`，于是音频进死上下文：没声音，同时 video 解码被拖停、`requestVideoFrameCallback` 不回调，画质画布收不到帧表现为全黑。改成「**先确认 `state === 'running'` 才允许接管音频**」：建图后先 `resume()`，跑不起来就 `close()` 并放弃这一轮（完全不碰音频），等下一次真实手势再试；页面加载阶段不再强上，改为首次 `pointerdown` / `touchend` 补启用。部署 `dc894ac1-c254-4096-b6c5-d3877bc08716`，用户确认恢复正常。
- **经验（以后新增功能的硬约束）**：凡是接管媒体元素的 API（`createMediaElementSource`、`captureStream` 等）都不可回退——失败只能刷新页面。必须先在用户手势内确认相关上下文真的 running 再接管；WebGL 画质链则可退（撤画布即恢复），两者的容错设计不能套用。
- **状态**：画质修复 `f0ac0502-6671-44cd-a47f-80a518abec36`；音频根治 `dc894ac1-c254-4096-b6c5-d3877bc08716`；两仓 `main` 同步在 `c6913b1`。

## 2026-12-14 全仓体检（清理 + 文档纠偏）

- **背景**：播放问题闭环后，用户要求把仓库“彻彻底底”查一遍，凡与现状不符、有坑的都修。
- **死代码**：`src/lib/book-tts.ts`、`book-tts-cache.client.ts`、`book-tts-progress.client.ts` 全仓零引用（电子书模块已删），删除；`src/app/play/page.tsx` 里 `import { } from '@/lib/source-probe'` 空导入块删掉。`npx tsc --noEmit` 现在 **0 报错**（此前剩 2 个）。
- **真类型错误**：`src/lib/magnet-health.ts` HTTP scrape 那段 `Array.from(infoHashRaw)` 元素类型是 `unknown`，改为使用处收窄 `infoHashRaw as unknown as Uint8Array`（Buffer 走的是 cloudflare shim，没有索引签名）。注意同文件 UDP 分支里还有一份同名 `infoHashRaw` 要走 `.copy()`，只能改 HTTP 那一处。
- **静态资源**：`public/music/effects/*.wav` 14 个共 7.1MB，全仓（含 watch-room/music 页）零引用，删除，`public` 45MB → 38MB。
- **未用依赖**：`@headlessui/react`、`@vidstack/react`、`vidstack`、`framer-motion`、`swiper`、`zod`、`media-icons`、`edge-tts-universal` 全仓无引用，移除并更新 lockfile；重新构建通过。
- **PWA 坑（最隐蔽的一处）**：`public/sw.js` 在 `.gitignore` 里（next-pwa 生成物），但 Edge/OpenNext 构建跳过 next-pwa → 线上根本没有 `/sw.js`；而旧版站点（Docker/早期 CF 构建）给浏览器装过带过期 precache 清单的 `/sw.js`，这些客户端会一直被喂旧 chunk，表现就是「更新了还是旧界面」。处理：写一份自杀式 `sw.js`（清所有 cache + `unregister()`）并强制入库；同时把它加进 middleware 免登录白名单，否则拉脚本被 302 成登录页 HTML，旧 SW 既更新不了也注销不掉。验收：`/sw.js` 200 且内容为收尾脚本。
- **CI**：`upstream-watch.yml` 原为每日 18:00 UTC 跑，仓库已冻结，改为只留 `workflow_dispatch`，`sync/README.md` 同步口径。
- **README 纠偏（重要）**：原「删掉的」表几乎全错——私人影库（`/tv/private` + OpenList/Emby/小雅）、网盘、磁力、OPDS、Telegram、豆瓣评论、AI 评论、ACG/盘搜、TVBox、直播、弹幕全都在跑。改成只列真正下线的（漫画、电子书、音乐库独立页面、原版 CI），并明确写「其余上游模块都还在」。
- **核对无误**：Worker 加密变量 `USERNAME` / `PASSWORD` 已就位；D1 `moontv` 26 张表齐全；`wrangler.toml` 的 `workers_dev/preview_urls=false`、`[vars]` 在文件末尾、cron `0 1 * * *` 均正确；仓库无明文密钥。
- **未处理（记在这，别忘）**：①GitHub 报 361 条依赖漏洞（13 critical），生产依赖子集未评估，升级要单独一轮；②`docker-build.yml` 在公开仓也构建 `nova-moontv-lab` 镜像，但 `docker-compose.yml` 只拉私有仓 `nova-moontv:latest`，公开仓那份是白烧；③备份「每天在跑但没演练过恢复」；④`public/screenshot1-3.png` 13MB 只有 README 用，可挪出 public。
- **状态**：提交 `6f60337`、`f401ef3`（middleware 白名单）、`76205d2`（sw.js 入库），线上部署成功，`/login` 与 `/sw.js` 均 200。

## 2026-12-14 「上游更新看板」下线

- **用户提问**：菜单里点开「上游更新看板」只显示「还没生成报告。点下面的『立即检查』拉一次」，是不是已经过时。
- **核实**：是，而且是彻底死的。面板读 `/app/upstream/report.json`（Docker 时代由宿主机 `upstream-check` 脚本写、只读卷挂进容器），Cloudflare 上没有这个文件也没有可写目录；「立即检查」是往 `/app/upstream/request` 写时间戳，Worker 上直接失败。另有一层假象：`checkForUpdates()` 早被改成硬编码 `NO_UPDATE`，所以登录/注册页那个「已是最新」绿勾永远不会变，头像上的更新红点也永远不会亮。
- **处理**：整条链路删干净——`VersionPanel.tsx`、`UpdateNotification.tsx`、`VersionCheckProvider.tsx`、`/api/upstream/report`、`lib/version_check.ts`；`UserMenu` 的版本入口改为纯展示 `v1.7.1`；登录/注册页的「有新版本/已是最新」徽标移除（只留版本号，点了仍跳仓库）。
- **文档**：README 的「版本面板」两条改写，Q&A「Cloudflare 上能不能检测上游更新」换成「看板哪去了」；`docs/cloudflare-deploy.md` 的已知不可用清单同步。
- **状态**：tsc 0 报错、构建通过，部署 `4b7df37a-ce27-4cec-8b43-7a27760839c3`，`/login` 200、页面已无「已是最新」字样。想找回旧面板看 `git show 32d7eba^:src/components/VersionPanel.tsx`。

## 2026-12-14 弹幕源自建 + 站内弹幕池加过又删

- **起因**：上游公共弹幕源 `mtvpls-danmu.netlify.app` 免费额度耗尽，返回 503 `usage_exceeded`，播放页一条弹幕都拉不到。
- **弹幕源**：把 `mtvpls/danmu_api`（AGPL-3.0，直抓爱优腾芒哔咪）部署到自有 Cloudflare Worker，绑自定义域 `danmu.799744.xyz`（`workers.dev` 国内不可达）。Workers 本身无状态，剧集映射只存进程内存，搜到 `animeId` 再取 `bangumi` 就 404——补了一个 KV 冒充 Upstash Redis REST 的 shim（`danmu-cache.799744.xyz`），`UPSTASH_REDIS_REST_URL` 指过去后才打通。实测「仙逆」→ `animeId 245754` → 129 集 → 真实 XML。额度门槛在 KV 写（1000/天），一次搜索写一次，约 400–600 次搜索后当天降级，超限是拒绝不扣钱。
- **弹幕池（已删）**：顺着「能不能发弹幕、点赞」做了 D1 版站内池——`danmaku_posts` / `danmaku_likes` 两张表、`/api/danmaku/pool` 收发、`/api/danmaku/pool/like` 点赞、播放页两个浮层（发弹幕、弹幕列表）。功能其实跑通了，但前端一直报「发送失败」：根因是 artplayer 的 `art.notice.show` 是**字符串属性**，被写成函数调用，成功分支里这行抛 TypeError，被外层 catch 吞成失败提示——库里早已写入。修好后用户仍决定不要，`7aa8f3c` 整体删除（组件、接口、两张表、菜单入口全清），播放页回到上游原版形态（`emitter: false`，无 `lockTime` / `beforeEmit`）。
- **顺手纠正**：`lib/danmaku/config.ts` 与 `lib/config.ts` 的内置源还指向那个挂掉的 netlify 地址，改成 `https://danmu.799744.xyz/87654321`，新装实例（含 Docker/服务器部署）开箱可用；`docs/server-deploy.md` 弹幕章节按「浏览器端 / 转发接口 / 弹幕源」三层重写，并写明后台配置不随镜像迁移。
- **教训**：artplayer 的 `notice.show` 只能赋值；插件无公开 `add()`，自建上屏只能赌内部 `danmuku.emit`；自动部署流程补了 D1 迁移步骤后新表才会自动建。
