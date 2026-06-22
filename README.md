# YOLO Labeling 使用统计 Worker

用 Cloudflare Worker（**免费、无需服务器、无需信用卡**）接收扩展的匿名心跳，
统计 **实时在线人数** 与 **日活（DAU）**，供 GitHub Pages 看板和 README 徽章使用。

## 它存什么 / 不存什么

- ✅ 存：匿名 ID、时间戳、扩展版本、操作系统平台
- ❌ 不存：工作区路径、图片、数据集内容、任何可识别个人的信息
- KV 记录 24 小时后自动过期（TTL），无需手动清理

## 路由

| 方法 | 路径 | 说明 |
|------|------|------|
| POST | `/beat` | 接收心跳 `{id, v, os}`，写入 KV |
| GET | `/stats` | 返回 `{online, dau, versions, updatedAt}` |
| GET | `/badge` | shields.io endpoint 格式，用于 README 在线人数徽章 |

- `online` = 最近 5 分钟内有心跳的唯一 ID 数
- `dau` = 最近 24 小时唯一 ID 数

## 部署步骤

```bash
# 1. 安装依赖
cd analytics-worker
npm install

# 2. 登录 Cloudflare（会打开浏览器，注册免费账号即可）
npx wrangler login

# 3. 创建 KV namespace，把输出的 id 填进 wrangler.toml 的 id 字段
npx wrangler kv namespace create BEATS

# 4. 本地调试（可选）
npm run dev
#   另开终端测试：
#   curl -X POST http://localhost:8787/beat -H "Content-Type: application/json" -d '{"id":"test1","v":"0.0.91"}'
#   curl http://localhost:8787/stats

# 5. 部署到线上
npm run deploy
#   部署成功后会打印你的 Worker URL，形如：
#   https://yolo-label-analytics.<你的子域>.workers.dev
```

## 部署后要做的事

1. 把上面拿到的 Worker URL 填到：
   - 扩展心跳模块 `src/telemetry/Heartbeat.ts` 的 `HEARTBEAT_ENDPOINT` 常量
   - 看板 `docs/live-dashboard/index.html` 的 `WORKER_URL` 常量
   - README 徽章链接里的 `<WORKER_URL>`
2. 重新构建并发布扩展（`npm run build`）。

## 免费额度

- Workers：每天 10 万次请求；心跳每 5 分钟一次 → 可支撑 300+ 全天在线用户
- KV：每天 10 万次读 / 1000 次写，免费额度对个人扩展绰绰有余

> 若日后用户量很大，`/stats` 的 `KV.list()` 遍历会变慢，可改用 Durable Objects 计数器。当前最简方案对百级在线足够。
