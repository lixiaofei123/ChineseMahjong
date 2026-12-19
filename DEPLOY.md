# 国标麻将 · 绝命雀局 公网部署指南

## 一、Docker 一键部署（推荐）
```bash
# 1. 设置生产密钥与管理员密码
export JWT_SECRET="replace-with-strong-random-string"
export ADMIN_PASSWORD="your-strong-admin-password"

# 2. 构建并后台启动
docker compose up -d --build
```
启动后访问：
- 手机网页端：`http://<服务器IP>:3000/`
- PC 管理后台：`http://<服务器IP>:3000/admin/`（默认管理员 `admin` / `admin123`，首次上线请修改）

## 二、配置域名与 HTTPS / WSS
1. 将 `nginx.conf` 中的 `your-domain.com` 替换为你的域名，复制到 `/etc/nginx/sites-enabled/mahjong.conf`。
2. 执行 `nginx -t && systemctl reload nginx`。
3. 使用 Certbot 自动签发免费证书：`certbot --nginx -d your-domain.com`，手机浏览器即可自动通过 `https://` 与 `wss://` 稳定连接。

## 三、本地直接运行（Node 18+）
```bash
npm install
npm run build
npm start
```
数据默认持久化在 `./data/mahjong.sqlite`。
