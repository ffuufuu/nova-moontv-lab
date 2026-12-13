# Cloudflare Workers 部署手册（Nova 影库）

> 这份是**逐步骤操作手册**，精确到点哪个按钮、填什么、怎么验证、报错怎么修。
> 上游 MoonTVPlus 的 README 也有一节 Cloudflare 部署，但它推荐 Upstash、也不写建表，照它走会在我们这套上翻车。**以这份为准**。

> **2026-12-13 现状补充（先看这段，再往下走）**
>
> - **日常更新不再用这份文档**。现在 `main` 一push，公开仓 `nova-moontv-lab` 的「自动部署（main 分支）」会自己构建+部署；私有仓 `nova-moontv` 只做镜像、不部署。本文档里的 `Deploy to Cloudflare` 是**从零重装/手工兜底**用的，手动触发、不自动跑。
> - 仓库名对不上时按这个规则换：**部署相关一律在公开仓 `nova-moontv-lab` 配置**（Secrets 也配在它上面）；私有仓只保留代码。
> - 下文出现的 `ffuufuu/nova-moontv`，做“从零重装”时替换成你实际要部署的那个仓库即可，其余步骤不变。
> - 两仓同步由 `mirror-to-private.yml` / `mirror-to-public.yml` 负责，往任一仓提交都会对齐 `main`。

## 两种用法

- **从零重装**：按第一到第七节顺序走一遍，约 40 分钟
- **已经装好了**：直接跳第九节「验收清单」，逐项核对，哪项不过回对应章节

---

## 一、这套东西由什么组成

```
GitHub Actions（构建 + 部署）
        │
        ├── pnpm install / @opennextjs/cloudflare build
        │        └── 产物 .open-next/（9.5 MiB 未压缩 / 2.37 MiB gzip）
        │
        ├── wrangler d1 execute（跑 15 个迁移建表）
        │        └── Cloudflare D1（moontvplus）
        │
        └── wrangler deploy
                 └── Cloudflare Worker（moontv-plus）
                          ├── 静态资源 → Workers Assets（229 个文件）
                          ├── 页面/接口 → Next.js on Worker
                          └── 定时任务 → cron 0 1 * * *
```

三个 Cloudflare 侧的东西：

| 东西 | 名字 | 作用 |
|---|---|---|
| D1 数据库 | `moontvplus` | 用户、播放记录、收藏、配置 |
| Worker | `moontv-plus` | 整个站点 |
| Durable Object | `WatchRoomHub` | 观影室（在 wrangler.toml 里声明，deploy 时自动建） |

## 二、开始前需要准备的

- Cloudflare 账号（免费版够）
- 仓库已 fork / 已是自己的（`ffuufuu/nova-moontv`）
- 能进 GitHub 仓库的 Settings
- 站长用户名和密码（自己想好，后面要填进 Secrets）

**不需要**：服务器、Node、wrangler、Upstash 账号。全部在网页上完成。

---

## 三、第一步：建 D1 数据库

**路径**：Cloudflare Dashboard → 左侧「存储和数据库」→「D1 SQLite 数据库」→「创建数据库」

- 名字填 `moontvplus`（要和 `wrangler.toml` 里的 `database_name` 一致，不一致也能跑，但迁移步骤会按 toml 里的名字去找库）
- 如果你看到「位置 / Location」选项：**选亚太（APAC）或东南亚**，别选北美

> ⚠️ **这条很关键**：D1 的位置在创建时定死，之后不能迁移。建在北美的话，每次查询都要跨太平洋一个来回，光网络就是 150ms 起步 —— 这是后面首页 0.84 秒的主要来源之一。
>
> **怎么查位置**：进 D1 → 概览，页面上会显示区域（Region / Location）。如果显示的是北美（Northern America / ENAM / WNAM），位置就已经定死了，想换只能新建一个库重新灌数据。

建完在概览页记下两个东西：

- **Database ID**（一串 UUID，`xxxxxxxx-xxxx-...`）—— 后面填 `D1_DATABASE_ID`
- **Database Name**（`moontvplus`）

## 四、第二步：创建 API Token

**路径**：右上角头像 →「Manage Account」（或"个人资料"）→ 左侧「API Tokens」→「Create Token」→ 找到模板 **Edit Cloudflare Workers** →「Use template」→「Continue」→「Create Token」→ 复制

这串 token **只显示一次**，当场存好。

模板自带的权限够用（含 Workers Scripts:Edit、D1:Edit）。如果要自己配权限，最少要这三项：

| 权限 | 级别 |
|---|---|
| Account · Cloudflare Workers Scripts | Edit |
| Account · D1 | Edit |
| Account · Account Settings | Read |

**Account ID 在哪**：Dashboard 右侧栏的「账户 ID」，或浏览器地址 `dash.cloudflare.com/` 后面那 32 位。

## 五、第三步：填 GitHub Secrets

**路径**：仓库 → Settings → Secrets and variables → Actions → 「New repository secret」

### 必须填的 6 个

| 名称 | 填什么 | 备注 |
|---|---|---|
| `CLOUDFLARE_API_TOKEN` | 第二步复制的 token | |
| `CLOUDFLARE_ACCOUNT_ID` | 32 位账户 ID | |
| `USERNAME` | 站长用户名 | 决定你登录后的身份，注册库里要有同名记录（第六节有说明） |
| `PASSWORD` | 站长密码 | |
| `NEXT_PUBLIC_STORAGE_TYPE` | `d1` | **必须是 d1**，填 upstash 会走另一条路径 |
| `D1_DATABASE_ID` | 第三步记下的 Database ID | **必须放 Secrets，不能放 Variables** |

> ⚠️ `D1_DATABASE_ID` 放错位置（放进了 Variables）是最常见的翻车点。工作流读的是 `secrets.D1_DATABASE_ID`，放 Variables 里读不到，直接 `exit 1`，日志里只有一句「Process completed with exit code 1」。

### 建议填的（站点表现相关）

| 名称 | 说明 |
|---|---|
| `NEXT_PUBLIC_SITE_NAME` | 站点名，不填就是默认 |
| `INIT_CONFIG` | 站点初始配置 JSON（源列表等）。不填站点起来是空壳，没有播放源 |
| `ENABLE_TVBOX_SUBSCRIBE` | `true` 开 TVBox 订阅输出 |
| `TVBOX_SUBSCRIBE_TOKEN` | 订阅 token |

`INIT_CONFIG` 的具体格式见 `docs/handover.md`，或者从主站后台「配置」页导出。

### 可选的其他

工作流会把下面这些逐个往 `wrangler.toml` 的 `[vars]` 里写（没填的就跳过，不会报错）：`NEXT_PUBLIC_SEARCH_MAX_PAGE`、`NEXT_PUBLIC_DOUBAN_PROXY*`、`NEXT_PUBLIC_FLUID_SEARCH`、`NEXT_PUBLIC_ENABLE_SOURCE_SEARCH`、`TMDB_API_KEY`、`ANNOUNCEMENT`、`SITE_BASE`、`WATCH_ROOM_ENABLED` 等。

也可以用一个 `VARS`（Secret 或 Variable 都行）批量传，每行一个 `KEY=VALUE`：

```
ENABLE_TVBOX_SUBSCRIBE=true
WATCH_ROOM_ENABLED=false
```

## 六、第四步：建表

### 方式 A：交给工作流（推荐）

工作流里的 `Run D1 Database Migrations` 步骤会**自动遍历 `migrations/*.sql` 全部 15 个文件**执行，单条失败会打警告并继续（已执行过的迁移重复跑会报 duplicate，属正常）。

所以这一节你什么都不用做 —— 但要确认这一步骤在日志里**真的跑完了 15 个文件**，见第七节。

### 方式 B：手工建（工作流没跑的时候）

D1 控制台里逐个粘贴 `migrations/` 下的 15 个文件。**一个都不能漏**，尤其 `015_add_line_and_is_invalid.sql`。

漏了会怎样：播放能看，但进度留不住、首页「继续观看」永远空、手机端「显示一下就没了」。

### 建完必须确认的两件事

**① 两列在不在**

```sql
SELECT sql FROM sqlite_master WHERE name = 'play_records';
```

返回的建表语句里要有 `line TEXT`。没有就补：

```sql
ALTER TABLE play_records ADD COLUMN line TEXT;
ALTER TABLE favorites ADD COLUMN is_invalid INTEGER DEFAULT 0;
```

**② 站长在不在 users 表**

```sql
SELECT username, role FROM users WHERE role = 'owner';
```

应该有你的站长用户名。空的话补：

```sql
INSERT OR IGNORE INTO users (username, password_hash, role, created_at, banned)
VALUES ('你的站长用户名', '', 'owner', 0, 0);
```

> 为什么要这样：`play_records` / `favorites` / `skip_configs` / `search_history` 四张表都带 `FOREIGN KEY (username) REFERENCES users(username)`。D1 **默认强制外键**，而站长是走环境变量校验登录的，`users` 表里原本没有这行 —— 写入全部 FK 失败，表现和「缺列」一模一样。
>
> 工作流里的 `Ensure owner user row (D1 foreign key target)` 步骤会自动补这行，手工建库的话要自己做一次。

## 七、第五步：触发部署

**路径**：仓库 → Actions → 左侧 `Deploy to Cloudflare` → 右侧「Run workflow」→ 选 `main` →「Run workflow」

工作流只有手动触发（`workflow_dispatch`），推代码不会自动部署。

### 九个步骤，各自该看到什么

日志里按顺序：

| # | 步骤名 | 正常输出 | 出错信号 |
|---|---|---|---|
| 1 | Checkout source code | — | — |
| 2 | Setup pnpm / Setup Node.js | Node 24 | — |
| 3 | Install dependencies | 1 分钟左右完成 | 卡住不动 = 网络问题 |
| 4 | Set environment variables | — | — |
| 5 | **Preflight check (secrets)** | 三个「已设置」+ storage type 打印 | 出现 `❌ 未设置` → 去补 Secrets |
| 6 | **Configure D1 Database** | `D1 Database ID replaced successfully` | `d1 but D1_DATABASE_ID secret not set` = 没填或填错位置 |
| 7 | Update wrangler.toml | 结尾打印完整 toml，末尾是 `[vars]` 段 | 出现 `⚠️ 跳过已存在的键` 是正常的（防重复） |
| 8 | Build for Cloudflare | 2-4 分钟，最后有 `.open-next` 产物 | 报 `Could not resolve` = 依赖问题 |
| 9 | Run D1 Database Migrations | 15 个 `Executing migration:` | 一条都没打印 = 存储类型不是 d1 |
| 10 | **Ensure owner user row** | `✅ 站长行就绪: 你的用户名` | 权限不足 |
| 11 | Deploy to Cloudflare | 结尾给出 Worker URL | — |

**判断成功的标志**：日志最后有

```
Deployed moontv-plus triggers
https://moontv-plus.<你的子域>.workers.dev
```

### 耗时参考

- 全程 3-5 分钟
- 如果 **30 秒内就红了**，基本可以断定是第 5 或第 6 步（密钥问题），根本不是代码问题

## 八、第六步：首次访问与登录

1. 打开日志给的 `https://xxx.workers.dev`（或已绑的域名）
2. 会跳到 `/login`
3. 用你填进 Secrets 的 `USERNAME` / `PASSWORD` 登录
4. 登录成功后进首页

**第一次进来是空壳**：没有播放源，首页没海报。要配 `INIT_CONFIG` 或者进后台「视频源配置」手动加源。

### 常见现象：登录后首页什么都没有

不是坏了，是没数据。分三种情况：

| 现象 | 原因 |
|---|---|
| 首页完全空白、没有海报 | 没配 `INIT_CONFIG`，没有源 |
| 有海报，但「继续观看」一直空 | 播放记录没写进去 → 回第六节查 `line` 列和站长行 |
| 播放能看，进度一闪就没 | 同上，写入失败 |

## 九、第七步：绑自定义域名

**路径**：Workers & Pages → `moontv-plus` → Settings → Domains & Routes → 「Add custom domain」

前提：这个域名已经在你 Cloudflare 账号下（同账号会自动加 CNAME，不需要手动配 DNS）。

**为什么必须绑**：`workers.dev` 这个域在国内访问质量很差，时好时坏。绑了自己的域名才有稳定入口。

绑完顺手做两件事：

1. 同一个页面确认「Always Use HTTPS」是开的（省一次跳转往返）
2. 如果域名解析是「仅 DNS」（灰云），要改成「已代理」（橙云），否则不走 Cloudflare 边缘

## 十、验收清单

装完逐项打勾，哪项不过回对应章节。

### 基础

- [ ] 能打开首页，不是 502 / 522
- [ ] 登录页能正常渲染（不是白屏）
- [ ] 用站长账号能登进去
- [ ] 首页有海报（说明 `INIT_CONFIG` 或后台源已配）
- [ ] 浏览器地址栏是自定义域名，不是 `workers.dev`

### 数据（最容易漏）

- [ ] `SELECT sql FROM sqlite_master WHERE name='play_records'` 里有 `line TEXT`
- [ ] `SELECT username, role FROM users WHERE role='owner'` 有你
- [ ] 播放一部剧 20 秒，回首页刷新，「继续观看」出现
- [ ] **再刷新一次**，「继续观看」还在（这一步才验证写入成功，不是前端缓存）
- [ ] `SELECT COUNT(*) FROM play_records` 数字不为 0

### 功能

- [ ] 搜索能出结果（可能慢，但要有结果）
- [ ] 点进详情页，选集列表正常
- [ ] 播放能起播
- [ ] 换源能用
- [ ] 收藏能加、刷新后还在
- [ ] 后台能进，能改站点配置并保存成功
- [ ] 手机浏览器访问正常，底部导航正常

### 已知不可用（不用试）

- [ ] ~~版本面板的「检测上游更新」~~ —— 读本地 `upstream/report.json`，Worker 上没有
- [ ] ~~封面图走 `image-proxy` 本地缓存~~ —— 依赖 `fs/promises`，Worker 无持久磁盘
- [ ] ~~离线下载~~ —— 依赖本地目录
- [ ] ~~后台「数据导入」~~ —— 会清库，别点

## 十一、报错对照表

| 日志/现象 | 原因 | 修法 |
|---|---|---|
| 30 秒内 `Process completed with exit code 1`，annotation 只有这一句 | 密钥缺失，多半是 `D1_DATABASE_ID` 放进了 Variables | 挪到 Secrets |
| `Storage type is d1 but D1_DATABASE_ID secret not set` | 同上 | 同上 |
| `Cannot overwrite a value (at line N)` / TOML 解析失败 | `wrangler.toml` 里同一个键被写了两次 | 工作流已加去重守卫；还报的话手工删掉重复行 |
| `no such column: line` | 漏跑 `015_add_line_and_is_invalid.sql` | `ALTER TABLE play_records ADD COLUMN line TEXT;` |
| `no such column: is_invalid` | 同上 | `ALTER TABLE favorites ADD COLUMN is_invalid INTEGER DEFAULT 0;` |
| `FOREIGN KEY constraint failed` | 站长不在 `users` 表 | 第六节第 ② 条 |
| `D1_ERROR: no such table: xxx` | 库名不对，或迁移跑到了另一个库 | 核对 `wrangler.toml` 的 `database_name` 和 D1 实际库名 |
| 播放记录写完就消失，`COUNT(*)` 一直是 0 | 缺列 + 外键，两个都要修 | 第六节两条都做 |
| 部署成功但页面 500 | 多半是 `image-proxy` 或版本面板的 `fs` 调用 | 见「已知不可用」 |
| `workers.dev` 打不开 | 国内访问质量问题 | 绑自定义域名 |
| 首页要 1 秒以上 | 免费版 + 境外节点，见第十二节 | 这是天花板，优化不出质变 |

## 十二、性能和限制（如实说明）

同一份代码分别打两条线路，从国内实测：

| 请求 | Cloudflare 免费版 | VPS |
|---|---|---|
| 首页跳转 | 0.84s | 0.10s |
| 登录页（SSR 22KB HTML） | 1.50s | 0.09s |
| 空接口（直接返回 401） | 0.58s | — |

两个原因，都不是配置能解决的：

1. **请求可能被调度到境外节点**。免费版按网络出口自动选机房，实测有落到 `SJC`（圣何塞）的情况。想自查落在哪：F12 → Network → 任一请求 → Response Headers → `cf-ray` 末尾三字母（`HKG` 香港 / `SIN` 新加坡 / `NRT` 东京 / `LAX` 洛杉矶 / `SJC` 圣何塞）
2. **页面是 Worker 现场 SSR 生成**，不是常驻进程直接吐缓存
3. **D1 每次查询一次往返**，首页十几次查询会叠加。库建在北美的话这条会被放大

Cloudflare 免费额度：

| 项 | 额度 | 我们用了多少 |
|---|---|---|
| Workers 请求 | 10 万次/天 | 个人站远不到 |
| Worker 单次 CPU | 10ms | 搜索时容易撞墙 |
| Worker 体积 | 未压缩 64 MiB | 9.5 MiB |
| 静态资源 | 2 万文件/单文件 25 MiB | 229 个文件 |

**结论**：免费版的定位是「不花钱能跑」，不是「和 VPS 一样快」。主站留 VPS，这条线当灾备和异地入口。

## 十三、日常维护

### 改了代码要重新上线

1. 推代码到 `main`
2. Actions → `Deploy to Cloudflare` → Run workflow
3. 等 3-5 分钟

工作流不会自动触发，别指望推代码就上线。

### 改站点配置

两种方式：

- 后台页面改（推荐，会主动刷新进程内缓存）
- 改 `INIT_CONFIG` secret 后重新部署

### 改 D1 里的数据

D1 控制台直接执行 SQL，或者用仓库里的脚本：

```bash
# 从 VPS 导一份最新数据，生成 SQL
bash scripts/d1-export.sh

# 灌进 D1（本地有 node 环境）
npx wrangler d1 execute moontvplus --remote --file=d1-seed.sql
```

或者上传文件：D1 → 概览 → Import into database。

### 全自动同步

```bash
bash scripts/d1-sync.sh --setup   # 填 Token / Account ID / Database ID，之后每天 04:45 自动推
```

详见 README 的「数据迁移」一节。

### 看运行时日志

Workers & Pages → `moontv-plus` → Logs → 实时日志。**排查写入失败就看这里**，`D1Storage.setPlayRecord error:` 后面会带 SQL 报错原文。

## 十四、和上游教程的差异（收藏夹里的那条不算数）

你按上游 README 那节走的，会和这套有几个不同，列出来免得对不上：

| 项 | 上游 README | 我们这套 |
|---|---|---|
| 存储 | 推荐 Upstash Redis | **D1**（少注册一个账号，额度更宽） |
| 建表 | **没写这一步** | 工作流自动跑 15 个迁移，手工建库必须自己跑 |
| 站长记录 | 没提 | 必须有 `users` 行，否则外键全挂 |
| 变量去重 | 没处理 | 已有同名键会跳过，不会 TOML 重复 |
| 库名 | 硬编码 | 从 `wrangler.toml` 动态读 |
| 上线检查 | 无 | 有 Preflight，开跑先打印密钥状态 |

**一句话**：上游那节是「能跑起来的参考」，这份是「跑起来之后还能用的手册」。
