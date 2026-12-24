import { Hono } from 'hono';
import {
  createBiliQr,
  getBiliAuthStatus,
  listCreatedFolders,
  logoutBili,
  pollBiliQr,
} from '../services/bilibili/index.js';

export const bilibiliRoutes = new Hono();

bilibiliRoutes.get('/status', async (c) => {
  try {
    const status = await getBiliAuthStatus();
    return c.json(status);
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取 B 站登录状态失败';
    return c.json({ error: message }, 500);
  }
});

bilibiliRoutes.post('/qr/create', async (c) => {
  try {
    const qr = await createBiliQr();
    return c.json(qr);
  } catch (err) {
    const message = err instanceof Error ? err.message : '生成 B 站二维码失败';
    return c.json({ error: message }, 500);
  }
});

bilibiliRoutes.get('/qr/poll', async (c) => {
  const qrcodeKey = (c.req.query('qrcodeKey') || c.req.query('qrcode_key') || '').trim();
  if (!qrcodeKey) {
    return c.json({ error: '缺少 qrcodeKey 参数' }, 400);
  }
  try {
    const result = await pollBiliQr(qrcodeKey);
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : '轮询 B 站扫码状态失败';
    return c.json({ error: message }, 500);
  }
});

bilibiliRoutes.post('/logout', async (c) => {
  try {
    await logoutBili();
    return c.json({ ok: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : '退出 B 站登录失败';
    return c.json({ error: message }, 500);
  }
});

bilibiliRoutes.get('/folders', async (c) => {
  try {
    const folders = await listCreatedFolders();
    return c.json({ folders });
  } catch (err) {
    const message = err instanceof Error ? err.message : '获取 B 站收藏夹列表失败';
    const isAuthError = message.includes('登录');
    return c.json({ error: message }, isAuthError ? 401 : 500);
  }
});
