# Cloudflare 部署教程（Nova 影库）

> 适用：本仓库 `ffuufuu/nova-moontv`（MoonTVPlus 深度魔改版，当前 v1.6.6）。
> 目标：把现在的 VPS 站点原样搬到 Cloudflare，**月成本 0 元**。
> 参考：上游 [MoonTVPlus README](https://github.com/mtvpls/MoonTVPlus) 的「Cloudflare Workers 部署」章节，但存储换成 D1（比 Upstash 少注册一个账号，也更省）。

---

## 一、这套东西由什么组成

上游给的骨架是 OpenNext 把 Next.js 编成一个 Worker，我们仓库里这套配置**一直都在**（v1.6.0 合并上游时自动带过来的）：

| 文件 | 作用 |
|---|---|
| `package.json` 的 `build:cloudflare` | `BUILD_TARGET=cloudflare` + `@opennextjs/cloudflare build`，产出 `.open-next/worker.js` |
| `cloudflare-worker.ts` | 自定义入口：OpenNext 只导出 fetch，这里补上观影室的 Durable Object 和定时任务 `scheduled` |
| `wrangler.toml` | 部署定义：Worker 名、D1 绑定、DO 绑定、cron、`[vars]` |
| `open-next.config.ts` | 转换配置：`nodejs_compat`、middleware 走 edge、缓存/队列用 dummy |
| `.github/workflows/cloudflare-deploy.yml` | 一键部署，手动触发，自动处理 D1 绑定与变量追加 |

运行形态：

```
浏览器 → Cloudflare Worker（跑 Next 服务端）
           ├─ D1（SQLite）：用户、收藏、播放记录、源配置
           ├─ Durable Object（WatchRoomHub）：观影室 WebSocket
           ├─ Assets：/play 的 27 个脚本等静态文件
           └─ Cron（0 1 * * *）：定时任务
```

**没有的东西**：没有 Docker、没有 kvrocks、没有 NPM 反代、没有 2 核 957MB 的机器。服务器那台可以退租。

## 二、成本对照

| 项目 | 现在（VPS） | Cloudflare 方案 |
|---|---|---|
| 机器 | 一台 VPS，2 核 / 957MB | 无 |
| 月费 | 服务器租金 | **¥0** |
| 存储 | kvrocks 容器 | D1 免费额度（5 GB、日读 500 万行） |
| 流量 | 走服务器带宽，图片/页面都吃 | 走 CF 边缘，免费 |
| 运维 | 手动 prune、备份、磁盘告警 | 基本不用管 |

免费版硬额度（决定能用多久）：

- **每天 10 万请求**（超过当天直接 1027 错误）
- **每个请求 10 毫秒 CPU 时间**（不是等待时间，只算 JS 计算）
- 静态资源单版本 20,000 个文件、单文件 25 MiB（我们 229 个文件，够）
- Worker 体积：2026 年 9 月起只看未压缩大小，上限 64 MiB。**我们实测 9.5 MiB**，余量 85%
- Durable Object：免费版只能用 SQLite 版，我们 `wrangler.toml` 里写的正是 `new_sqlite_classes`

## 三、动手前必须知道的 3 处「我们的代码和上游不一样」

这三处是 v1.5.0 之后我们自己加的，**上游没有**，直接部署会出问题：

1. **图片代理写磁盘** — `src/app/api/image-proxy/route.ts` 用 `fs/promises` 把封面缓存在 `/app/upstream/image-cache`。CF 没有磁盘 → 封面接口 500，首页一片空白。
2. **版本面板读磁盘** — `src/app/api/upstream/report/route.ts` 读 `upstream/report.json`、写 `upstream/request`。CF 上 → 版本面板报错。
3. **离线下载走本地目录** — 默认就是关闭（`NEXT_PUBLIC_ENABLE_OFFLINE_DOWNLOAD` 未设），不配就行，不用改。

前两处要先做成「CF 模式下自动降级」，代码量约 20 行，见第九节。**不降级也能跑，但首页封面和版本面板会坏**，别急着上生产。

## 四、部署步骤

### 步骤 1：建 D1 数据库

1. 登录 [Cloudflare Dashboard](https://dash.cloudflare.com/)（免费账号即可）
2. 左侧 **Storage & Databases → D1 SQL Database → Create**
3. 名字填 `moontvplus`，区域选默认（Auto）
4. 创建完在数据库详情页复制 **Database ID**（一串 UUID），后面要用

### 步骤 2：建 API Token

1. 右上角头像 → **My Profile → API Tokens → Create Token**
2. 选模板 **Edit Cloudflare Workers**（自带 `Workers Scripts:Edit`）
3. 再手动加一条权限：**Account → D1 → Edit**（不加这条 workflow 改不了库绑定）
4. 生成后复制 token（只显示一次）
5. **Account ID**：Dashboard 首页右侧栏最下面的 `Account ID`，或 Workers & Pages 页面右下角

### 步骤 3：填 GitHub Secrets

进仓库 `Settings → Secrets and variables → Actions → New repository secret`。

**必填（缺一个就部署失败）**

| Secret | 值 |
|---|---|
| `CLOUDFLARE_API_TOKEN` | 步骤 2 的 token |
| `CLOUDFLARE_ACCOUNT_ID` | 步骤 2 的 Account ID |
| `USERNAME` | 站长账号，现在生产用的是 `站长账号` |
| `PASSWORD` | 站长密码，自己设一个强口令 |
| `NEXT_PUBLIC_STORAGE_TYPE` | **`d1`**（不能填 kvrocks） |
| `D1_DATABASE_ID` | 步骤 1 的 Database ID |
| `NEXT_PUBLIC_SITE_NAME` | `Nova 影库` |
| `CRON_PASSWORD` | 定时任务接口口令，随便一串（如 `nova-cron-2026`） |

**强烈建议填（不填也能跑，但会丢配置）**

| Secret | 值 | 说明 |
|---|---|---|
| `INIT_CONFIG` | 51 个源的 JSON（见下方生成方法） | 一次性种子，首次启动写进 D1 |
| `NEXT_PUBLIC_SEARCH_MAX_PAGE` | `5` | 和现在一致 |
| `NEXT_PUBLIC_FLUID_SEARCH` | `true` | 边收边渲染 |
| `NEXT_PUBLIC_DOUBAN_PROXY_TYPE` | `cmliussss-cdn-tencent` | 和现在一致 |
| `NEXT_PUBLIC_DOUBAN_IMAGE_PROXY_TYPE` | `cmliussss-cdn-tencent` | 和现在一致 |
| `ENABLE_TVBOX_SUBSCRIBE` | `true` | 保住 TVBox 订阅 |
| `TVBOX_SUBSCRIBE_TOKEN` | `<订阅token>` | 同上 |
| `WATCH_ROOM_ENABLED` | `true` | 观影室在 CF 上靠 DO 能跑 |

**不用填**：`UPSTASH_URL`、`UPSTASH_TOKEN`、`KVROCKS_URL`、`REDIS_URL`、`TMDB_API_KEY`（我们生产环境本来就没配 TMDB）。

**INIT_CONFIG 怎么生成**

在现在的服务器上跑：

```bash
docker exec moontv-kvrocks redis-cli -p 6666 --raw GET admin:config \
  | python3 -c "import sys,json;sys.stdout.write(json.load(sys.stdin)['ConfigFile'])" \
  > /tmp/init-config.json

wc -c /tmp/init-config.json   # 预期 1.6 万字节左右
```

把 `/tmp/init-config.json` 的**全部内容**（一整段 JSON，别加换行别加引号）粘进 `INIT_CONFIG`。GitHub 单个 secret 上限 48 KB，1.6 万字节放得下。

> 这块是「只补缺不全盖」：`configSelfCheck` 只在 D1 里缺字段时用 ConfigFile 回填，后台以后改源/删源不会每次冷启动被拽回来，可以放心改。

### 步骤 4：改 Worker 名（建议）

`wrangler.toml` 第 1 行：

```toml
name = "moontv-plus"    →    name = "nova-moontv"
```

不改也能部署，只是 CF 上会叫 `moontv-plus`，和别人的示例实例重名不好认。

### 步骤 5：建表（关键，上游 README 没写这步）

D1 是空库，**必须先建表**，否则部署后所有接口 500。

在任意一台有 Node 的机器上（本地电脑或服务器都行，服务器没有 node 就用本地）：

```bash
# 先设好这两个环境变量
export CLOUDFLARE_API_TOKEN="步骤2的token"
export CLOUDFLARE_ACCOUNT_ID="步骤2的AccountID"

# 在仓库根目录依次执行 14 个迁移文件
for f in migrations/*.sql; do
  echo "== $f"
  npx wrangler@latest d1 execute moontvplus --remote --file="$f"
done
```

全部 `✅ Executed` 即完成，最后一条 `014_ensure_legacy_columns.sql` 是补列，正常输出。

> 没有 Node 环境时的替代：CF 控制台 → D1 → `moontvplus` → **Console**，把 14 个 sql 文件按序号逐个粘贴执行。麻烦但不依赖本地环境。
>
> 更省心的做法：在 `.github/workflows/cloudflare-deploy.yml` 里加一步「Apply D1 migrations」，每次部署前自动跑。需要我加的话说一声。

### 步骤 6：触发部署

1. 仓库 **Actions → Deploy to Cloudflare → Run workflow**，分支 `main`
2. 等待约 8–12 分钟（构建 + 上传 60 MB 静态资源）
3. 成功后页面会给一个 `https://nova-moontv.<你的账号>.workers.dev` 地址

失败常见原因：`D1_DATABASE_ID` 没填（workflow 会 `exit 1` 并提示）；Token 少了 D1 Edit 权限；`NEXT_PUBLIC_STORAGE_TYPE` 填成 kvrocks。

### 步骤 7：首次访问与登录

1. 打开 `*.workers.dev` 地址
2. 用 `USERNAME` / `PASSWORD` 登录（这两个值就是站长账号，不落 D1 的 users 表也认）
3. 进后台 → 源管理，确认 51 个源在（INIT_CONFIG 生效的话这里应该有）
4. 随便搜一部片子，看有没有结果

### 步骤 8：绑自定义域名

`workers.dev` 这个默认域名在国内不稳定，**必须绑自己的域名**。

1. 域名要已托管在 Cloudflare（同一个账号下）
2. Worker → **Settings → Domains & Routes → Add → Custom Domain**
3. 填 `cf.<你的子域>` 之类的新子域名（**先别用 `主站域名`**，那个还指着现在的 VPS，等验收完再决定切不切）
4. 等证书签发（几十秒到几分钟）

## 五、验收清单

上线后照着打勾，一项不过就别切主域名：

- [ ] 首页能打开，登录框正常
- [ ] 首页封面图能显示（**重点**，这里最容易挂）
- [ ] 搜索有结果，51 个源都在
- [ ] 点进详情页，剧集列表正常
- [ ] 播放页能起播（视频是直连源站，不走 CF）
- [ ] 换源按钮能用
- [ ] 收藏 / 播放记录能存能读（说明 D1 正常）
- [ ] 后台能进，源管理能保存
- [ ] 观影室能建房间（DO 正常）
- [ ] 手机 4G 下打开首页，记一下秒数（这是决定切不切的唯一硬指标）
- [ ] 版本面板——CF 上预计**不可用**，属于预期内

## 六、和现有站的关系

推荐**并行跑两周**，不急着退服务器：

1. 现在：`主站域名` → VPS（生产，继续用）
2. 新增：`cf.<你的子域>` → CF Worker（灰度，自己先用）
3. 两周后比较：打开速度、封面加载、搜索命中率、有没有莫名报错
4. 决定切换：把 `主站域名` 的 DNS 从 VPS 改到 Worker（NPM 那边不动，留着当退路）
5. 真要退服务器：先确认备份、TVBox 订阅链接、任何硬编码 `45.197.146.94` 的地方都改完

**退服务器前必须确认的**：弹幕走的是内置公网 `https://mtvpls-danmu.netlify.app/87654321`，不依赖我们机器（现在也没部署弹幕后端），CF 上一样能用。TVBox 订阅、观影室都在 Worker 侧，不依赖 VPS。

## 七、免费额度怎么算会不会爆

一天 10 万请求，粗算：

- 一次首页 ≈ 1 个页面请求 + N 张封面请求（封面走 `/api/image-proxy` 的话每张算 1 个）
- 一次搜索 ≈ 2 个请求（页面 + 接口）
- 播放页视频**不占**请求（直连源站）

假设一天 300 次访问、每次 20 张图 ≈ 6000 请求，离 10 万还很远。真正容易撞的是 **CPU 10 毫秒**：搜索接口一次要解析几十个源返回的 JSON 再排序，Node 上要几十毫秒，压到 10 毫秒里偏紧。如果 CF 上搜索频繁报 1102（Exceeded CPU），两个办法：把 `NEXT_PUBLIC_SEARCH_MAX_PAGE` 调小，或者升到付费版（$5/月，30 毫秒）。

## 八、常见坑

| 现象 | 原因 | 处理 |
|---|---|---|
| workflow 报 `D1_DATABASE_ID secret not set` | 没填或填成空字符串 | 重新填 |
| 部署成功但所有页面 500 | 没建表 | 回步骤 5 |
| 首页封面全空白 | 图片代理在写磁盘 | 打第九节的补丁 |
| 版本面板转圈/报错 | 读 report.json | 正常，CF 上不可用 |
| 搜索结果为空 | INIT_CONFIG 没生效 | 后台看源管理，手动补源或重填 secret |
| 登录后又跳回登录页 | cookie 域名不匹配 | 用绑好的自定义域名访问，别用 workers.dev 混着登 |
| 后台保存配置无效 | INIT_CONFIG 覆盖？ | 不会，只在首次初始化时用 |

## 九、需要先打的补丁（约 20 行）

**1）图片代理在 CF 下降级**

`src/app/api/image-proxy/route.ts`，把磁盘缓存层用开关包起来：

```ts
const isCloudflare = process.env.BUILD_TARGET === 'cloudflare';
// 读缓存：isCloudflare 时直接跳过，返回 null 走网络路径
// 写缓存：isCloudflare 时直接跳过
```

好处是 CF 边缘本来就会按响应头 `Cache-Control: public, max-age=15720000` 缓存，磁盘那层在 CF 上纯属多余，去掉反而更快。

**2）版本面板在 CF 下返回不可用**

`src/app/api/upstream/report/route.ts`：GET 时若 `BUILD_TARGET === 'cloudflare'`，直接 `NextResponse.json({ available: false, message: 'Cloudflare 环境不支持本地上游检查' })`；POST 同理直接返回 200，不写文件。

**3）离线下载保持关闭**

什么都不用改，只要别设 `NEXT_PUBLIC_ENABLE_OFFLINE_DOWNLOAD=true`。

## 十、一页速查

```bash
# 生成 INIT_CONFIG
docker exec moontv-kvrocks redis-cli -p 6666 --raw GET admin:config \
  | python3 -c "import sys,json;sys.stdout.write(json.load(sys.stdin)['ConfigFile'])" > /tmp/init-config.json

# 建表
export CLOUDFLARE_API_TOKEN=xxx CLOUDFLARE_ACCOUNT_ID=xxx
for f in migrations/*.sql; do npx wrangler@latest d1 execute moontvplus --remote --file="$f"; done

# 本地预演（不联网，验证能不能编译）
pnpm build:cloudflare
npx wrangler@latest deploy --dry-run
```

---

*最后更新：2026-12-04 · 基于 v1.6.6（`d23021b`）*


---

## 十一、上线后踩到的坑（2026-12 实测记录）

部署跑通不等于功能跑通。以下四条是上线后真实遇到的，按当时的排查顺序记着。

### 1. 播放记录一闪就没：表缺列

`setPlayRecord` 的 INSERT 里写了 `line` 列，`setFavorite` 写了 `is_invalid` 列，但 `001_initial_schema.sql` 建表时没有这两列，直到 `015_add_line_and_is_invalid.sql` 才补。漏跑 015 的表现：播放正常，但进度留不住、首页「继续观看」永远空、手机端「显示一下就没了」。

```sql
ALTER TABLE play_records ADD COLUMN line TEXT;
ALTER TABLE favorites ADD COLUMN is_invalid INTEGER DEFAULT 0;
```

### 2. 写入被外键拦死：站长不在 users 表

`play_records` / `favorites` / `skip_configs` / `search_history` 四张表都带
`FOREIGN KEY (username) REFERENCES users(username) ON DELETE CASCADE`。
D1 默认强制外键（等同每个事务都开着 `PRAGMA foreign_keys = on`，只能用 `defer_foreign_keys` 临时绕过）。
而站长是走环境变量校验登录的，`users` 表里原本没有这行，`config.ts` 的初始化逻辑还显式把站长排除在外 —— 写入必然 FK 失败。

```sql
INSERT OR IGNORE INTO users (username, password_hash, role, created_at, banned)
VALUES ('你的站长用户名', '', 'owner', 0, 0);
```

工作流里的 `Ensure owner user row (D1 foreign key target)` 步骤就是自动做这件事。

### 3. 后台「数据导入」不可用

导入逻辑在一个请求里先 `clearAllData()` 清空整库、删掉所有 V2 用户，再按用户分批重建全部数据。每个用户的导入外面包了 `try/catch`，失败只 `console.error` 然后 `return false` —— **最终照样返回「数据导入成功」**。在 Workers 上，一个请求干这么多活，基本等于清库。

要迁数据走 `scripts/d1-export.py` 直接生成 SQL 灌库，别走应用内导入。

### 4. 性能：免费版比 VPS 慢 8–16 倍

同一份代码分别打两条线路，从国内实测：

| 请求 | Cloudflare 免费版 | VPS |
|---|---|---|
| 首页跳转 | 0.84s | 0.10s |
| 登录页（SSR 22KB） | 1.50s | 0.09s |
| 空接口（直接 401） | 0.58s | — |

两个原因：① 免费版按网络出口自动选机房，实测有落到 `SJC`（圣何塞）的情况，跨太平洋一个来回 150ms+；② 页面是 Worker 现场 SSR，不是常驻进程直接吐缓存。

**这不是配置问题，优化不出来**。免费版的定位是「不花钱能跑」，主站还得留在 VPS。

### 顺带结论

- `workers.dev` 域名国内访问质量差，务必绑自定义域名
- `api/image-proxy` 依赖本地磁盘（`fs/promises`），Worker 没有持久文件系统，封面会降级为直连原图，已知限制
- 版本面板的「检测上游更新」读 `upstream/report.json`，Worker 上没有这个文件，CF 侧不可用
