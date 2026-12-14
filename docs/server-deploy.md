# 服务器部署手册（Nova 影库 · Docker + Kvrocks）

> 对应镜像 `ghcr.io/ffuufuu/nova-moontv`，当前版本 1.7.1
> 这份是**自己一台服务器从零装起来**的完整流程，和 `cloudflare-deploy.md` 是两条平行线路。
>
> **镜像什么时候更新**：仓库里 `Build & Push Image` 工作流在推到 `main` 且包含代码改动时自动构建，产出 `latest` 和 `:<commit sha>` 两个 tag，纯文档提交不触发。所以「代码合了但镜像还是旧的」是正常的，等 5–8 分钟或者去 Actions 手动跑一次。
>
> **两个仓各有一份镜像**，`ghcr.io/ffuufuu/nova-moontv:latest` 和 `ghcr.io/ffuufuu/nova-moontv-lab:latest`，内容一致（同一份代码），**挑一个用到底，别在两个 tag 之间来回切**，否则回滚时会拿错版本。本文档统一按 `nova-moontv:latest` 写。
>
> **和 Cloudflare 那条线完全无关**：CF 那边部署的是 Worker，服务器这边跑的是 Docker + kvrocks，数据各自独立，改一边不影响另一边。

---

## 两种用法

**A. 从零装一台新机**
从头照着走，三、四、五、六步做完就能访问，七、八步是配置和域名。

**B. 已经有站在跑，想核对或者排错**
直接跳 [九、验收清单](#九验收清单) 和 [十、报错对照表](#十报错对照表)，对着看哪里不对。

---

## 一、这套东西由什么组成

| 组件 | 作用 | 端口 | 数据 |
|---|---|---|---|
| `moontv-core` | 应用本体（Next.js + 播放器 + 后台） | 3000 | 无状态，可随时重建 |
| `moontv-kvrocks` | 数据存储（播放记录、收藏、配置、用户） | 6666，仅容器内 | 全部数据在这 |
| 反向代理（可选） | 域名 + HTTPS | 80/443 | 无 |
| `./upstream` 目录 | 封面缓存 + 上游检查报告 | — | 可删可重建 |

**关键认知：容器是可以随便删的，kvrocks 那个卷不能。**

`moontv-core` 每次升级都是换一个新容器，里面的东西全丢。所有数据都在 `moontv-kvrocks` 的 `kvrocks-data` 卷里，这个卷没了就是彻底没了。

---

## 二、开始前需要准备的

1. 一台 Linux 服务器，Ubuntu 22.04 / Debian 12 都行。**2 核 1G 内存能跑**，实际占用约 950MB，内存小于 1G 会 OOM。
2. 服务器能出网（拉镜像、拉豆瓣数据、访问资源站）。
3. Docker 和 compose 插件（第三步装）。
4. 一个域名（可选，但建议，没域名也能用 IP:3000 直接访问）。
5. 磁盘 20G 起步，图片缓存最多吃 800MB。

**镜像能不能拉**：`ghcr.io/ffuufuu/nova-moontv` 如果是私有仓库，需要先在服务器上 `docker login ghcr.io`，用 GitHub 用户名 + Personal Access Token（权限勾 `read:packages`）。

---

## 三、第一步：装 Docker

Ubuntu / Debian 一条命令：

```bash
curl -fsSL https://get.docker.com | sh
```

装完确认两样都在：

```bash
docker --version
docker compose version
```

`docker compose version` 报错的话补装插件：

```bash
apt install -y docker-compose-plugin
```

把当前用户加进 docker 组，免得每条命令都要 sudo：

```bash
usermod -aG docker $USER && newgrp docker
```

---

## 四、第二步：建目录、放 compose

```bash
mkdir -p /opt/moontvplus
cd /opt/moontvplus
```

从仓库拿 `docker-compose.yml`：

```bash
curl -fsSL https://raw.githubusercontent.com/ffuufuu/nova-moontv/main/docker-compose.yml -o docker-compose.yml
```

或者你自己手写一份，内容就是仓库里那份。核心是这两个服务：

```yaml
services:
  moontv-core:
    image: ghcr.io/ffuufuu/nova-moontv:latest
    container_name: moontv-core
    restart: always
    ports:
      - "3000:3000"
    environment:
      USERNAME: ${USERNAME:-admin}
      PASSWORD: ${PASSWORD:-change_me}
      NEXT_PUBLIC_STORAGE_TYPE: kvrocks
      KVROCKS_URL: redis://moontv-kvrocks:6666
    depends_on:
      - moontv-kvrocks
    volumes:
      - ./upstream:/app/upstream
    networks:
      - moontv-network

  moontv-kvrocks:
    image: apache/kvrocks:latest
    container_name: moontv-kvrocks
    restart: always
    user: "0:0"
    volumes:
      - kvrocks-data:/var/lib/kvrocks/db
    networks:
      - moontv-network

networks:
  moontv-network:
    driver: bridge

volumes:
  kvrocks-data:
```

**每个环境变量是干什么的**

| 变量 | 必填 | 说明 |
|---|---|---|
| `USERNAME` | 是 | 站长账号。**建站时定死，之后别改**，见第十节坑① |
| `PASSWORD` | 是 | 站长密码，随便设，但别用弱密码 |
| `NEXT_PUBLIC_STORAGE_TYPE` | 是 | 固定 `kvrocks`。换成别的存储类型等于换数据库 |
| `KVROCKS_URL` | 是 | 容器内网地址，和下面 kvrocks 的服务名对应 |
| `ENABLE_TVBOX_SUBSCRIBE` | 否 | 开 TVBox 订阅接口，`true` / `false` |
| `TVBOX_SUBSCRIBE_TOKEN` | 否 | 订阅接口的 token，开了订阅才需要 |

**`restart: always` 别改成 `no`**。服务器重启后容器自动起来，改成 `no` 就得每次手动 `up`。

---

## 五、第三步：把账号定下来

这一步只有一句话，但值得单独拎出来：**`USERNAME` 一旦定了，就不要改。**

应用启动时会做一次数据迁移，里面明确把「当前 `USERNAME` 对应的那个用户」跳过不处理——因为站长账号是走环境变量校验登录的，KV 里不一定有它的用户记录。

你改了 `USERNAME`，登录就等于换了一个人：
- 旧账号的播放记录、收藏还躺在 kvrocks 里（键名是 `u:旧名字:pr` 这种）
- 新账号什么都没有，首页「继续观看」直接空

真要换，只能连 kvrocks 手工把 `u:旧名字:*` 的键全部改名成 `u:新名字:*`，麻烦且容易出错。**建站第一步就把用户名想好。**

密码可以随时改，改完 `docker compose up -d` 重建容器就生效。

---

## 六、第四步：启动

```bash
cd /opt/moontvplus
docker compose up -d
```

第一次会拉镜像，1.5GB 左右，看网速。

起来之后看容器状态：

```bash
docker compose ps
```

两个都是 `Up` 就行。然后跟一下日志，确认没有报错：

```bash
docker compose logs -f moontv-core
```

看到 `Ready in xxx ms` 这类输出就正常，`Ctrl+C` 退出日志不影响容器运行。

浏览器打开 `http://服务器IP:3000`，能看到首页就通了。

---

## 七、第五步：登录后台配资源站

1. 右上角头像 → 登录，用 `USERNAME` / `PASSWORD` 那组账号
2. 进「管理后台」→「数据源配置」
3. 把你的资源站填进去：名称、API 地址（`api.php/provide/vod` 这种）、key

**新装的应用是个空壳**，一个源都没有，首页什么都不会有。必须自己填源。

填完保存，回首页刷新，应该能看到海报墙了。

> 关于 `ConfigFile` 和 `SourceConfig`：后台有两个入口，`SourceConfig`（数据源配置）是权威来源，`ConfigFile.api_site` 是兼容旧格式的。**以 `SourceConfig` 为准**，两边数量对不上不用管。

---

## 八、第六步：域名和 HTTPS（可选但建议）

**用 Nginx Proxy Manager（图形界面，最省事）**

1. 装 NPM：`docker run -d -p 80:80 -p 81:81 -p 443:443 -v npm-data:/data --name npm jc21/nginx-proxy-manager`
2. 打开 `http://IP:81`，默认账号 `admin@example.com` / `changeme`，进去先改密码
3. Proxy Hosts → Add → 填：
   - Domain：你的域名
   - Forward Hostname：`172.19.0.1`（宿主机在 docker 网络里的地址）
   - Forward Port：`3000`
   - 勾上 Block Common Exploits
4. SSL 标签页 → Request a certificate → 选 Let's Encrypt → 勾 Force SSL

**纯 nginx 手写**

```nginx
server {
    listen 80;
    server_name nova.example.com;
    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

`proxy_set_header` 这几行别省，少了会导致登录后跳转回 http、或者 IP 记录错。

---

## 九、验收清单

装完对着勾，漏一条都可能后面出问题。

### 基础

- [ ] `docker compose ps` 两个容器都 Up
- [ ] `http://IP:3000` 首页能打开
- [ ] 能登录，能进后台
- [ ] 后台「版本」面板显示的版本号和镜像一致

### 数据（最容易假成功的地方）

- [ ] 随便点一部片子看 30 秒，回首页「继续观看」里有它
- [ ] 刷新页面，记录还在（不是一闪就没）
- [ ] 收藏一部，退出重登，收藏还在
- [ ] `docker compose restart moontv-core` 之后，记录和收藏都没丢（这条验证的是数据真的落到 kvrocks 了，不是内存里）

### 功能

- [ ] 搜索能出结果
- [ ] 能播放（浏览器直接播，不是跳外链）
- [ ] 换源能切
- [ ] 后台改一个设置（比如站名），保存后首页生效

---

## 十、报错对照表

| 现象 | 原因 | 处理 |
|---|---|---|
| `docker compose up` 报 `permission denied` | 没加进 docker 组 | `usermod -aG docker $USER && newgrp docker`，或者全程加 `sudo` |
| 容器起来就退出 | 大概率 `USERNAME` 或 `PASSWORD` 没设 | `docker compose logs moontv-core` 看第一行报错 |
| 页面 502 | 容器没起来，或者端口没映射 | `docker compose ps` + `docker compose logs` |
| 登录成功但首页空白 | 没配资源站 | 第七步，后台填源 |
| 播放记录一闪就没 | 数据没写进 kvrocks | `docker compose logs moontv-kvrocks`，看连接是否正常；确认 `NEXT_PUBLIC_STORAGE_TYPE=kvrocks` |
| 封面全是裂图 | 图片缓存目录没权限 | `chown -R 1001:1001 /opt/moontvplus/upstream` |
| kvrocks 启动失败，报权限 | 用了绑定目录但没给权限 | 绑定目录要 `chmod 777`，或者干脆用默认的 named volume |
| 内存被 OOM kill | 机器内存 < 1G | 加 swap，或者升级配置 |

---

## 十一、升级与回滚

**升级前先留一手**，把当前镜像打一个备份 tag：

> 前提：`latest` 已经真的更新过了。确认方法是 `docker compose pull` 的输出里能看到新的 digest（`Status: Downloaded newer image`），显示 `Image is up to date` 说明镜像还没重建，去 Actions 看 `Build & Push Image` 是否跑过。


```bash
docker tag ghcr.io/ffuufuu/nova-moontv:latest ghcr.io/ffuufuu/nova-moontv:rollback-prev
```

然后拉新版：

```bash
cd /opt/moontvplus
docker compose pull
docker compose up -d --force-recreate
```

`--force-recreate` 必须加，不然 compose 会一直复用旧容器。

**数据不会因为升级丢**，因为数据在 kvrocks 卷里，和应用容器无关。但升级前还是建议备份一次（十二节）。

**回滚**：新版有问题，把 compose 里 image 改成 `:rollback-prev`，再 `up -d`：

```bash
sed -i 's/nova-moontv:latest/nova-moontv:rollback-prev/' docker-compose.yml
docker compose up -d
```

**跨大版本升级注意**：如果新版本带了数据库结构变更，回滚镜像可能读不了新结构。所以大版本升级前一定要备份 kvrocks。

---

## 十二、备份与恢复

**要备的东西只有两样**

1. kvrocks 的数据卷（全部业务数据）
2. `./upstream` 目录（图片缓存 + 报告，可选）

**手动备份 kvrocks**

```bash
docker run --rm \
  -v moontvplus_kvrocks-data:/data \
  -v /opt/backup:/backup \
  alpine tar czf /backup/kvrocks-$(date +%F).tar.gz -C /data .
```

卷名要确认一下，`docker volume ls | grep kvrocks`，默认是 `目录名_kvrocks-data`，目录叫 `moontvplus` 的话就是 `moontvplus_kvrocks-data`。

**定时备份**（crontab）

```bash
crontab -e
```

加一行，每天凌晨 4 点：

```
0 4 * * * docker run --rm -v moontvplus_kvrocks-data:/data -v /opt/backup:/backup alpine tar czf /backup/kvrocks-$(date +\%F).tar.gz -C /data .
```

注意 crontab 里的 `%` 要转义成 `\%`，这是 cron 的语法要求。

**恢复**

```bash
# 先停应用，避免写一半
docker compose stop moontv-core

docker run --rm \
  -v moontvplus_kvrocks-data:/data \
  -v /opt/backup:/backup \
  alpine sh -c "rm -rf /data/* && tar xzf /backup/kvrocks-2026-12-05.tar.gz -C /data"

docker compose start moontv-core
```

**别用应用后台自带的「数据导入」**。它会在一个请求里先清空整库再重建，中途任何一条失败都被 catch 吞掉，最后照样弹「导入成功」。要迁数据用仓库里的 `scripts/d1-export.py` 或直接备份卷。

---

## 十三、日常维护

**看磁盘**

```bash
df -h
du -sh /opt/moontvplus/upstream
```

`upstream/image-cache` 会自动清理（30 天过期、总量 800MB 按最旧淘汰），但整个目录可以直接删，下次访问会重新生成。

**看日志**

```bash
docker compose logs --tail=100 moontv-core
docker compose logs --tail=100 moontv-kvrocks
```

**清理旧镜像**（升级几次之后会占很多）

```bash
docker image prune -a -f
```

注意这条会删掉所有没在跑的镜像，包括 `rollback-prev`。想留着回滚能力就先 `docker tag` 重新打。

**自启动确认**

```bash
docker compose ps
```

`restart: always` 的容器，服务器重启后会自动起来。如果没起来，检查 Docker 服务本身是不是开机启动：`systemctl is-enabled docker`。

---

## 十四、多台服务器 / CF 共用同一个仓库

可以，而且不需要改代码。

**隔离靠三样东西，全部在部署配置里，不在代码里**

| 维度 | 怎么隔离 |
|---|---|
| 数据 | 每台自己的 kvrocks 卷，**绝对不要共用** |
| 配置 | 存在各自的 kvrocks 里，互不影响 |
| 密钥 | 各自的 compose 环境变量 / GitHub Secrets |

**新加一台服务器要做的**

1. `git clone` 同一个仓库
2. 复制 `docker-compose.yml`，改 `USERNAME` / `PASSWORD` / 端口 / 数据卷名
3. 每台的 `./upstream` 目录独立
4. 域名和反代各自配

**唯一要接受的一点**：代码是一份，改了要各自重新部署才生效。A 机升级，B 机不会自动变——这正好就是「互不干涉」。

**不要做的两件事**

1. 不要两台共用同一个 kvrocks（等于两个进程写同一个库，必炸）
2. 不要想着「一个镜像到处跑」然后把存储类型写死在代码里——`NEXT_PUBLIC_STORAGE_TYPE` 是构建期变量，每个部署目标要单独构建

---

## 十五、可选组件

**TVBox 订阅**

```
ENABLE_TVBOX_SUBSCRIBE: "true"
TVBOX_SUBSCRIBE_TOKEN: "你自己定的一串字符"
```

开了之后，TVBox 客户端填 `http://你的域名/api/tvbox?token=那串字符`。

**观影室（一起看）**

内置服务默认就带，只要容器能跑就没问题。局域网/公网访问需要在反代上放开 WebSocket 升级，NPM 默认就放开了。

**Telegram 登录/通知**（可选）

三个变量：

```
TELEGRAM_BOT_TOKEN: "BotFather 给你的 token"
TELEGRAM_BOT_USERNAME: "bot 的用户名"
TELEGRAM_WEBHOOK_SECRET: "自己生成的随机串"
```

如果服务器连不上 Telegram，加 `TELEGRAM_API_PROXY` 走代理。Webhook 地址是 `https://你的域名/api/telegram/webhook/<TELEGRAM_WEBHOOK_SECRET>`。

**弹幕**

能用，而且不依赖 Cloudflare。拆成三层看：

1. **浏览器端**：artplayer 弹幕插件负责上屏，拉过的弹幕存在浏览器 `IndexedDB`（默认缓存 3 天，设 `NEXT_PUBLIC_DANMAKU_CACHE_EXPIRE_MINUTES=0` 可关掉）
2. **服务端**：`/api/danmaku/{search,episodes,match,comment}` 只是转发，按后台「弹幕配置」里的地址去取 XML，没有任何 D1 / KV / Workers 绑定
3. **弹幕源**：自建的 `danmu_api`，跑在 Cloudflare Worker，地址 `https://danmu.799744.xyz/87654321`（代码里的内置源已指向它，上游那个 public 源额度耗尽、长期 503，别再用）

所以容器跑起来就能用，不用另起弹幕后端。唯一要留意的是**后台配置不跟着镜像走**：换机器、换存储以后「弹幕配置」是空的，走内置源即可；要显式指定就在后台选「自定义」填上面的地址。默认不自动加载，用户在播放器里手动开（后台也能设成进集自动加载）。

服务器出网要能访问到弹幕源那个域名（国内机器访问 Cloudflare 一般通，被限的话自行挂代理）。

---

## 十六、和上游教程的差异

上游 `MoonTVPlus` 的 Docker 章节覆盖了 Kvrocks / SQLite / Redis / Upstash 四种存储、Lite 镜像、PUID/PGID、watchtower 自动更新。我们的手册和它的区别：

| 点 | 上游 | 这里 |
|---|---|---|
| 镜像 | `ghcr.io/mtvpls/moontvplus` | `ghcr.io/ffuufuu/nova-moontv` |
| 存储 | 四种任选 | 只讲 kvrocks，因为这是生产在用的 |
| 自动更新 | 推荐 watchtower | **不推荐**，升级前必须留回滚 tag 和备份 |
| 备份 | 没写 | 单独一节，含 crontab |
| 回滚 | 没写 | 单独一节 |
| 用户名变更风险 | 没写 | 第十节坑①，实际踩过 |
| 多机共用仓库 | 没写 | 第十四节 |

`watchtower` 不建议用的原因很简单：它半夜自动把镜像拉到新版，而新版可能有数据库结构变更，你没有回滚点。宁可手动升，升之前备份。

---

## 附：一台已经装好的机器长什么样

对照用，不是必须一模一样：

```
/opt/moontvplus/
├── docker-compose.yml
└── upstream/
    ├── image-cache/     # 封面缓存，可删
    └── report.json      # 上游检查报告，站内面板读它
```

容器：

```
moontv-core      3000
moontv-kvrocks   6666（不对外）
```

卷：`moontvplus_kvrocks-data`

宿主 crontab 里一般挂着：每日备份、每周清理、定时磁盘检查。
