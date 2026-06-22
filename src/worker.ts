/**
 * YOLO Labeling 使用统计 —— Cloudflare Worker
 *
 * 路由：
 *   POST /beat   接收扩展心跳，写入 KV（TTL 24h 自动过期）
 *   GET  /stats  返回在线人数(近5分钟) / DAU(近24小时) / 版本分布
 *   GET  /badge  返回 shields.io endpoint 格式 JSON（在线人数徽章）
 *
 * 仅存储匿名 ID + 时间戳 + 版本 + 平台，不含任何用户文件信息。
 */

export interface Env {
  // 在 wrangler.toml 中绑定的 KV namespace
  BEATS: KVNamespace;
}

const ONLINE_WINDOW_MS = 5 * 60 * 1000; // 在线判定窗口：5 分钟
const DAU_WINDOW_MS = 24 * 60 * 60 * 1000; // 日活窗口：24 小时
const KEY_TTL_SECONDS = 24 * 60 * 60; // KV 记录存活 24 小时后自动删除

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
  });
}

interface BeatRecord {
  ts: number;
  v?: string;
  os?: string;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    // ---- POST /beat：记录一次心跳 ----
    if (request.method === 'POST' && url.pathname === '/beat') {
      let body: { id?: string; v?: string; os?: string };
      try {
        body = await request.json();
      } catch {
        return json({ error: 'invalid json' }, 400);
      }

      const id = (body.id || '').toString().slice(0, 128);
      if (!id) {
        return json({ error: 'missing id' }, 400);
      }

      const record: BeatRecord = {
        ts: Date.now(),
        v: body.v ? String(body.v).slice(0, 32) : undefined,
        os: body.os ? String(body.os).slice(0, 16) : undefined,
      };

      // 用匿名 ID 作 key —— 同一用户反复心跳只更新同一条，天然去重
      await env.BEATS.put(`beat:${id}`, JSON.stringify(record), {
        expirationTtl: KEY_TTL_SECONDS,
      });

      return json({ ok: true });
    }

    // ---- GET /stats：统计在线 / DAU / 版本分布 ----
    if (request.method === 'GET' && url.pathname === '/stats') {
      const stats = await computeStats(env);
      return json(stats);
    }

    // ---- GET /badge：shields.io endpoint 徽章 ----
    if (request.method === 'GET' && url.pathname === '/badge') {
      const stats = await computeStats(env);
      return json({
        schemaVersion: 1,
        label: 'online',
        message: String(stats.online),
        color: stats.online > 0 ? 'brightgreen' : 'lightgrey',
      });
    }

    return json({ error: 'not found' }, 404);
  },
};

async function computeStats(env: Env): Promise<{
  online: number;
  dau: number;
  versions: Record<string, number>;
  updatedAt: number;
}> {
  const now = Date.now();
  let online = 0;
  let dau = 0;
  const versions: Record<string, number> = {};

  let cursor: string | undefined;
  do {
    const list = await env.BEATS.list({ prefix: 'beat:', cursor });
    for (const key of list.keys) {
      const raw = await env.BEATS.get(key.name);
      if (!raw) {
        continue;
      }
      let rec: BeatRecord;
      try {
        rec = JSON.parse(raw);
      } catch {
        continue;
      }
      const age = now - rec.ts;
      if (age <= DAU_WINDOW_MS) {
        dau++;
        const v = rec.v || 'unknown';
        versions[v] = (versions[v] || 0) + 1;
      }
      if (age <= ONLINE_WINDOW_MS) {
        online++;
      }
    }
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);

  return { online, dau, versions, updatedAt: now };
}
