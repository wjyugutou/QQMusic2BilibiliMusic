import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { bilibiliRoutes } from './routes/bilibili.js';
import { llmRoutes } from './routes/llm.js';
import { qqmusicRoutes } from './routes/qqmusic.js';
import { transferRoutes } from './routes/transfer.js';

export const app = new Hono();

app.onError((err, c) => {
  console.error('[server] unhandled error:', err);
  const message = err instanceof Error ? err.message : '服务器内部错误';
  return c.json({ error: message }, 500);
});

app.get('/api/health', (c) => {
  return c.json({ ok: true, timestamp: Date.now() });
});

app.route('/api/qq', qqmusicRoutes);
app.route('/api/bili', bilibiliRoutes);
app.route('/api/llm', llmRoutes);
app.route('/api/transfer', transferRoutes);

app.all('/api/*', (c) => {
  return c.json({ error: 'API 接口不存在' }, 404);
});

const distIndexPath = resolve(process.cwd(), 'dist', 'index.html');
if (existsSync(distIndexPath)) {
  app.use('/*', serveStatic({ root: './dist' }));
  app.get('*', serveStatic({ path: './dist/index.html' }));
}

const port = Number(process.env.PORT) || 3001;

serve(
  {
    fetch: app.fetch,
    port,
    hostname: '127.0.0.1',
  },
  (info) => {
    console.log(`[server] listening on http://${info.address}:${info.port}`);
  },
);
