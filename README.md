# 绝命雀局 · 国标麻将 81 番（Guobiao Mahjong）

一款融合 **《赌博默示录》（Kaiji）** 暗黑逆转美术风格的移动端横屏 H5 全栈麻将与经典博弈小游戏平台。基于 TypeScript Monorepo 构建，内置完整 **144 张国标麻将 81 番计番引擎**、**「深渊沼泽」柏青哥**、**「希望之船」限定猜拳** 以及独立 **Web 管理后台**。

---

## 游戏截图

### 1. 国标麻将牌桌（手机横屏实机）
![国标麻将牌桌实机截图](docs/screenshots/mahjong_table.jpg)

### 2. 和牌结算与番型明细
![和牌结算界面截图](docs/screenshots/mahjong_settlement.jpg)

### 3. 地下沼泽柏青哥 & 希望之船 · 限定猜拳
| 深渊沼泽（三层转盘柏青哥） | 希望之船（限定猜拳） |
| :---: | :---: |
| ![深渊沼泽](client/public/assets/bg_bog_arena.jpg) | ![希望之船](client/public/assets/bg_espoir_hall.jpg) |

---

## 核心玩法与特性

### 1. 完整国标麻将（MCR 81 番）
- **标准 144 张牌库**：含 8 张花牌（春夏秋冬、梅兰竹菊），严格遵循 8 番起胡与国标 81 番不重复计番原则（含十三幺/国士无双、大四喜、大三元、九莲宝灯、绿一色、海底捞月、杠上开花、抢杠和等）。
- **丝滑移动端横屏体验**：
  - 14 张手牌自适应屏幕宽度（自动扣除 iPhone 刘海/灵动岛安全区），同屏完整显示无横向滚动。
  - 单击提起、再点放下 + 显式「出牌」按钮，配合推荐出牌蓝光提示与大号自定义 SVG 图标操作徽章（吃/碰/杠/胡/听/过）。
  - 实时听牌预测（显示剩余张数、番型、番数）与 **报听锁定（+1 番）**，AI 机器人同步支持报听与 5 秒节奏出牌。
  - **57 段真实中文神经网络语音 MP3**（Web Audio 全局触摸解锁，兼容 iOS Safari），覆盖全牌名、吃碰杠听花及大番播报。
- **房间与断线重连保护**：支持快速开局（120s 思考）、自定义创房（15/30/60/120/300s 可选）、全真人退出强制解散、暂回大厅防重入与一键返回原局，以及 **30 天长效登录保持**。

### 2. 深渊沼泽（柏青哥）
- 支持 **1 / 5 / 10 / 20 / 50 颗**钢珠顶部连发，60fps 物理钉子森林 + 守门员 + 三层旋转盘 + 底部吞噬黑洞。
- 钢珠落入第三层中奖红洞时触发非阻塞式「两圈入洞」特写动画（含 5 秒冷却防重触发），配合一条圣也 4 种动态表情反馈与专属机械/中奖音效。

### 3. 希望之船（限定猜拳）
- 支持双人开房或添加 AI 对手单人开局；开局自动扣 3,000 金币换 3 颗星，每人 12 张牌（石头/剪刀/布各 4 张）。
- 出牌后可自由换牌，`CHECK` 锁定后双方掀牌展示 2 秒再判定胜负（展示 3 秒），星数按 900 金币/颗兑换回金币，强退或断线直接没收全部星星给对手。

### 4. 独立管理后台（`/admin/`）
- 玩家管理（封禁/解封、调整金币、密码重置）、活跃房间监控与强制解散、公告多端发布（跑马灯/弹窗/公告中心/维护公告）、系统参数与注册开关配置。

---

## 项目结构

```text
guobiao-mahjong/
├── shared/          # 共享类型协议、牌库工具、完整国标 81 番引擎与听牌算法
├── server/          # Node.js + Express + WebSocket + SQLite (sql.js) 后端服务
├── client/          # React + Vite 玩家端（含 PWA、音频与美术资源）
├── admin/           # React + Vite 桌面端管理后台（挂载于 /admin/）
├── docs/            # 文档与游戏截图
├── Dockerfile       # 多阶段 Alpine 生产镜像构建文件
├── docker-compose.yml
└── .cnb.yml         # CNB 多架构（amd64/arm64）Docker CI/CD 自动部署配置
```

---

## 本地开发与部署

### 环境要求
- Node.js `>= 18`（推荐 Node 18 LTS）
- npm `>= 9`

### 1. 安装依赖与全量构建
```bash
npm install
npm run build
```

### 2. 运行单元测试（国标 81 番核心计番验证）
```bash
npm test
```

### 3. 启动生产服务
```bash
PORT=3000 DATA_DIR=./data npm start
```
启动后访问：
- **玩家端**：`http://localhost:3000/`
- **管理后台**：`http://localhost:3000/admin/`
- **健康检查**：`http://localhost:3000/api/health`

### 默认测试账号
- **管理员账号**：`admin` / `admin123`
- **演示玩家账号**：`kaiji_demo` / `123456`

> 生产环境部署后请尽快登录后台修改默认管理员密码，并通过环境变量设置强随机 `JWT_SECRET`。

---

## Docker 部署指南

项目已内置多阶段构建 `Dockerfile`（基于 `node:18-alpine`），并将 SQLite 数据库持久化在容器内 `/app/data` 目录。

### 方式一：使用 Docker Compose（推荐）

1. 编辑 `docker-compose.yml`，将 `JWT_SECRET` 修改为自定义强随机字符串。
2. 一键构建并后台启动：
   ```bash
   docker compose up -d --build
   ```
3. 查看运行状态与日志：
   ```bash
   docker compose ps
   docker compose logs -f
   ```
4. 停止并移除容器（数据保留在宿主机 `./data` 目录）：
   ```bash
   docker compose down
   ```

### 方式二：使用原生 Docker 命令

1. 构建镜像：
   ```bash
   docker build -t guobiao-mahjong:latest .
   ```
2. 创建数据持久化目录并启动容器：
   ```bash
   mkdir -p /var/lib/chinese-mahjong

   docker run -d \
     --name majiang \
     --restart always \
     -p 3000:3000 \
     -v /var/lib/chinese-mahjong:/app/data \
     -e TZ=Asia/Shanghai \
     -e PORT=3000 \
     -e DATA_DIR=/app/data \
     -e JWT_SECRET="replace-with-your-strong-secret" \
     guobiao-mahjong:latest
   ```

### 环境变量说明

| 变量名 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3000` | HTTP 与 WebSocket 统一监听端口 |
| `DATA_DIR` | `/app/data` | SQLite 数据库文件（`mahjong.sqlite`）持久化目录 |
| `JWT_SECRET` | 内置开发密钥 | **生产环境务必覆盖**，用于签发 35 天有效期的玩家/管理员 JWT |
| `TZ` | `Asia/Shanghai` | 容器时区（用于每日签到与破产补助跨天重置） |
| `LIVEKIT_URL` | 无（未填则关闭语音） | 开源 LiveKit SFU 语音服务公网地址（如 `wss://livekit.yourdomain.com` 或 `ws://localhost:7880`） |
| `LIVEKIT_API_KEY` | 无 | LiveKit API Key（与 `livekit.yaml` 保持一致） |
| `LIVEKIT_API_SECRET` | 无 | LiveKit API Secret（建议 32 位以上随机字符串，与 `livekit.yaml` 保持一致） |

### 反向代理（Nginx / WebSocket）注意项
若前置 Nginx / Caddy / Traefik 提供 HTTPS 域名访问，请确保为 `/ws` 路径开启 WebSocket 升级头：
```nginx
location /ws {
    proxy_pass http://127.0.0.1:3000/ws;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_set_header Host $host;
    proxy_read_timeout 3600s;
}
```
