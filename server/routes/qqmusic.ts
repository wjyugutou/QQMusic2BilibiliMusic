import { Hono } from 'hono';
import type { QqPlaylistSource } from '../../shared/types.js';
import {
  createQqQrLogin,
  getPlaylistSongs,
  getQqAuthStatus,
  getUserPlaylists,
  logoutQq,
  pollQqQrLogin,
  QqAuthRequiredError,
} from '../services/qqmusic/index.js';

export const qqmusicRoutes = new Hono();

const errorMessageOf = (error: unknown, fallback: string): string =>
  error instanceof Error && error.message ? error.message : fallback;

const parseSourceParam = (raw: string | undefined): QqPlaylistSource | undefined => {
  if (raw === 'created' || raw === 'favorited') return raw;
  return undefined;
};

const parseDirIdParam = (raw: string | undefined): number | undefined => {
  if (!raw || !raw.trim()) return undefined;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
};

qqmusicRoutes.get('/status', async (c) => {
  try {
    const status = await getQqAuthStatus();
    return c.json(status);
  } catch (error) {
    return c.json({ error: errorMessageOf(error, '查询 QQ 音乐登录状态失败') }, 500);
  }
});

qqmusicRoutes.post('/qr/create', async (c) => {
  try {
    const qr = await createQqQrLogin();
    return c.json(qr);
  } catch (error) {
    return c.json({ error: errorMessageOf(error, '生成 QQ 音乐登录二维码失败') }, 500);
  }
});

qqmusicRoutes.get('/qr/poll', async (c) => {
  const qrId = c.req.query('qrId')?.trim();
  if (!qrId) {
    return c.json({ error: '缺少 qrId 参数' }, 400);
  }
  try {
    const result = await pollQqQrLogin(qrId);
    return c.json(result);
  } catch (error) {
    return c.json({ error: errorMessageOf(error, '轮询 QQ 音乐扫码状态失败') }, 500);
  }
});

qqmusicRoutes.post('/logout', async (c) => {
  try {
    await logoutQq();
    return c.json({ ok: true });
  } catch (error) {
    return c.json({ error: errorMessageOf(error, '退出 QQ 音乐登录失败') }, 500);
  }
});

qqmusicRoutes.get('/playlists', async (c) => {
  try {
    const playlists = await getUserPlaylists();
    return c.json({ playlists });
  } catch (error) {
    if (error instanceof QqAuthRequiredError) {
      return c.json({ error: error.message }, 401);
    }
    return c.json({ error: errorMessageOf(error, '获取 QQ 音乐歌单失败') }, 500);
  }
});

qqmusicRoutes.get('/playlists/:id/songs', async (c) => {
  const playlistId = c.req.param('id')?.trim();
  if (!playlistId) {
    return c.json({ error: '缺少歌单 ID' }, 400);
  }

  const rawSource = c.req.query('source');
  if (rawSource !== undefined && rawSource !== '' && rawSource !== 'created' && rawSource !== 'favorited') {
    return c.json({ error: 'source 参数必须为 created 或 favorited' }, 400);
  }

  const rawDirId = c.req.query('dirId');
  const dirId = parseDirIdParam(rawDirId);
  if (rawDirId !== undefined && rawDirId !== '' && dirId === undefined) {
    return c.json({ error: 'dirId 参数无效' }, 400);
  }

  try {
    const data = await getPlaylistSongs(playlistId, {
      source: parseSourceParam(rawSource),
      dirId,
    });
    return c.json(data);
  } catch (error) {
    if (error instanceof QqAuthRequiredError) {
      return c.json({ error: error.message }, 401);
    }
    return c.json({ error: errorMessageOf(error, '获取歌单曲目失败') }, 500);
  }
});
