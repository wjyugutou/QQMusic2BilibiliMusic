import type { BiliFolder, ImportFolderInfo } from '../../../shared/types.js';
import { getBiliAuthStatus } from './authService.js';
import { type BiliApiResponse, biliFetchJson, loadBiliSession } from './client.js';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function requireBiliAuth(): Promise<{ mid: number; biliJct: string }> {
  const session = await loadBiliSession();
  const sessdata = session.cookies.SESSDATA;
  const biliJct = session.cookies.bili_jct;

  if (!sessdata || !biliJct) {
    throw new Error('请先扫码登录 B 站账号');
  }

  let mid = session.profile?.mid ?? Number(session.cookies.DedeUserID);
  if (!Number.isFinite(mid) || mid <= 0) {
    const status = await getBiliAuthStatus();
    if (!status.loggedIn || !status.profile?.mid) {
      throw new Error('B 站登录状态已失效，请重新扫码登录');
    }
    mid = status.profile.mid;
  }

  return { mid, biliJct };
}

interface RawFavFolderItem {
  id: number;
  fid: number;
  mid: number;
  attr: number;
  title: string;
  media_count: number;
}

interface RawFavFolderListData {
  count?: number;
  list?: RawFavFolderItem[] | null;
}

export async function listCreatedFolders(): Promise<BiliFolder[]> {
  const { mid } = await requireBiliAuth();
  const url = `https://api.bilibili.com/x/v3/fav/folder/created/list-all?up_mid=${mid}&type=2`;
  const res = await biliFetchJson<BiliApiResponse<RawFavFolderListData>>(url, {
    referer: `https://space.bilibili.com/${mid}/favlist`,
  });

  if (res.code === -101) {
    throw new Error('B 站登录状态已失效，请重新扫码登录');
  }
  if (res.code !== 0) {
    throw new Error(res.message || `获取 B 站收藏夹列表失败 (code: ${res.code})`);
  }

  const list = Array.isArray(res.data?.list) ? res.data.list : [];
  return list.map((item) => {
    const attr = Number(item.attr) || 0;
    return {
      id: Number(item.id),
      fid: Number(item.fid),
      mid: Number(item.mid),
      title: String(item.title ?? ''),
      mediaCount: Number(item.media_count) || 0,
      isPrivate: Boolean(attr & 1),
      isDefault: ((attr >> 1) & 1) === 0,
    };
  });
}

interface RawCreateFolderData {
  id?: number;
  title?: string;
}

export async function createFavFolder(input: {
  title: string;
  intro?: string;
  isPrivate?: boolean;
}): Promise<ImportFolderInfo> {
  const { mid, biliJct } = await requireBiliAuth();

  const safeTitle =
    Array.from((input.title ?? '').trim())
      .slice(0, 20)
      .join('') || 'QQ音乐歌单';
  const safeIntro = Array.from((input.intro ?? '').trim())
    .slice(0, 200)
    .join('');

  const body = new URLSearchParams({
    title: safeTitle,
    intro: safeIntro,
    privacy: input.isPrivate ? '1' : '0',
    csrf: biliJct,
  });

  const res = await biliFetchJson<BiliApiResponse<RawCreateFolderData>>(
    'https://api.bilibili.com/x/v3/fav/folder/add',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: body.toString(),
      referer: `https://space.bilibili.com/${mid}/favlist`,
    },
  );

  if (res.code === -101) {
    throw new Error('B 站登录状态已失效，请重新扫码登录');
  }
  if (res.code === -111) {
    throw new Error('CSRF 校验失败，请重新扫码登录 B 站');
  }
  if (res.code !== 0 || !res.data?.id) {
    throw new Error(res.message || `创建收藏夹失败 (code: ${res.code})`);
  }

  const id = Number(res.data.id);
  return {
    id,
    title: String(res.data.title || safeTitle),
    url: `https://space.bilibili.com/${mid}/favlist?fid=${id}`,
    created: true,
  };
}

export async function addVideoToFolder(
  mediaId: number,
  aid: number,
): Promise<{ status: 'added' | 'already_exists' | 'failed'; message: string }> {
  if (!Number.isFinite(mediaId) || mediaId <= 0) {
    return { status: 'failed', message: '无效的目标收藏夹 ID' };
  }
  if (!Number.isFinite(aid) || aid <= 0) {
    return { status: 'failed', message: '无效的视频 aid' };
  }

  let biliJct: string;
  try {
    const auth = await requireBiliAuth();
    biliJct = auth.biliJct;
  } catch (err) {
    return {
      status: 'failed',
      message: err instanceof Error ? err.message : '请先登录 B 站账号',
    };
  }

  const maxAttempts = 3; // initial try + up to 2 retries on -799
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    try {
      const body = new URLSearchParams({
        rid: String(aid),
        type: '2',
        add_media_ids: String(mediaId),
        csrf: biliJct,
        platform: 'web',
      });

      const res = await biliFetchJson<BiliApiResponse<unknown>>(
        'https://api.bilibili.com/x/v3/fav/resource/deal',
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: body.toString(),
          referer: 'https://www.bilibili.com/',
        },
      );

      switch (res.code) {
        case 0:
          return { status: 'added', message: '已加入收藏夹' };
        case 11201:
          return { status: 'already_exists', message: '已在收藏夹中' };
        case -799:
          if (attempt < maxAttempts - 1) {
            await sleep(2000);
            continue;
          }
          return { status: 'failed', message: '请求过于频繁，请稍后重试 (-799)' };
        case -101:
          return { status: 'failed', message: 'B 站登录状态已失效，请重新扫码登录 (-101)' };
        case -111:
          return { status: 'failed', message: 'CSRF 校验失败，请重新扫码登录 B 站 (-111)' };
        case 11203:
          return { status: 'failed', message: '收藏夹已达到容量上限或无法操作 (11203)' };
        case 10003:
        case 11010:
          return { status: 'failed', message: `视频不存在或已下架 (${res.code})` };
        default:
          return {
            status: 'failed',
            message: res.message || `加入收藏夹失败 (code: ${res.code})`,
          };
      }
    } catch (err) {
      return {
        status: 'failed',
        message: err instanceof Error ? `网络异常: ${err.message}` : '网络异常，收藏失败',
      };
    }
  }

  return { status: 'failed', message: '请求过于频繁，请稍后重试 (-799)' };
}
