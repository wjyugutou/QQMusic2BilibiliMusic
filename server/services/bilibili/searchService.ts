import type { BiliVideoCandidate } from '../../../shared/types.js';
import {
  type BiliApiResponse,
  biliFetchJson,
  ensureBuvid,
  getWbiKeys,
  normalizeBiliImageUrl,
  refreshWbiKeys,
} from './client.js';
import { signWbiParams } from './wbi.js';

const NAMED_HTML_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Strip HTML tags (e.g. `<em class="keyword">`) and decode HTML named & numeric entities.
 */
export function cleanBiliTitle(raw: string): string {
  if (!raw) return '';
  const withoutTags = raw.replace(/<[^>]*>/g, '');
  const decoded = withoutTags.replace(
    /&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g,
    (match, entity: string) => {
      if (entity.startsWith('#x') || entity.startsWith('#X')) {
        const codePoint = Number.parseInt(entity.slice(2), 16);
        if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
          return String.fromCodePoint(codePoint);
        }
        return match;
      }
      if (entity.startsWith('#')) {
        const codePoint = Number.parseInt(entity.slice(1), 10);
        if (Number.isFinite(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff) {
          return String.fromCodePoint(codePoint);
        }
        return match;
      }
      return NAMED_HTML_ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
  return decoded.replace(/\s+/g, ' ').trim();
}

export interface BiliVideoInfo {
  aid: number;
  bvid: string;
  title: string;
  stat: {
    view: number;
    like: number;
    favorite: number;
  };
}

interface RawViewData {
  aid?: number;
  bvid?: string;
  title?: string;
  stat?: {
    view?: number;
    like?: number;
    favorite?: number;
  };
}

export async function getVideoInfoByBvid(bvid: string): Promise<BiliVideoInfo> {
  const cleanBvid = bvid.trim();
  if (!cleanBvid) {
    throw new Error('缺少有效的 BV 号');
  }
  const url = `https://api.bilibili.com/x/web-interface/view?bvid=${encodeURIComponent(cleanBvid)}`;
  const res = await biliFetchJson<BiliApiResponse<RawViewData>>(url, {
    referer: `https://www.bilibili.com/video/${encodeURIComponent(cleanBvid)}`,
  });

  if (res.code !== 0 || !res.data?.aid) {
    throw new Error(res.message || `获取视频信息失败 (${cleanBvid}, code: ${res.code})`);
  }

  return {
    aid: Number(res.data.aid),
    bvid: String(res.data.bvid || cleanBvid),
    title: cleanBiliTitle(String(res.data.title ?? '')),
    stat: {
      view: Number(res.data.stat?.view) || 0,
      like: Number(res.data.stat?.like) || 0,
      favorite: Number(res.data.stat?.favorite) || 0,
    },
  };
}

interface RawSearchVideoItem {
  bvid?: string;
  aid?: number | string;
  id?: number | string;
  title?: string;
  author?: string;
  play?: number | string;
  favorites?: number | string;
  like?: number | null;
  duration?: string;
  pic?: string;
}

interface RawSearchTypeData {
  result?: RawSearchVideoItem[];
}

async function performSignedVideoSearch(
  keyword: string,
  imgKey: string,
  subKey: string,
): Promise<BiliApiResponse<RawSearchTypeData>> {
  const signedQuery = signWbiParams(
    {
      search_type: 'video',
      keyword,
      page: 1,
    },
    imgKey,
    subKey,
  );
  const url = `https://api.bilibili.com/x/web-interface/wbi/search/type?${signedQuery}`;
  return biliFetchJson<BiliApiResponse<RawSearchTypeData>>(url, {
    referer: 'https://search.bilibili.com/',
    origin: 'https://search.bilibili.com',
  });
}

export async function searchBiliVideos(
  keyword: string,
  options?: { limit?: number; enrichLikes?: boolean },
): Promise<BiliVideoCandidate[]> {
  const trimmedKeyword = keyword.trim();
  if (!trimmedKeyword) {
    return [];
  }

  const limit = Math.max(1, Math.min(20, Math.round(options?.limit ?? 8)));
  const enrichLikes = Boolean(options?.enrichLikes);

  await ensureBuvid();
  let { imgKey, subKey } = await getWbiKeys();

  let res = await performSignedVideoSearch(trimmedKeyword, imgKey, subKey);

  // Retry once on WBI/risk-control errors (-352 / -412) after refreshing buvid3 & WBI keys
  if (res.code === -352 || res.code === -412) {
    await ensureBuvid(true);
    const refreshed = await refreshWbiKeys();
    imgKey = refreshed.imgKey;
    subKey = refreshed.subKey;
    await sleep(800);
    res = await performSignedVideoSearch(trimmedKeyword, imgKey, subKey);
  }

  if (res.code !== 0) {
    throw new Error(
      `B 站视频搜索失败 (code: ${res.code}${res.message ? `, ${res.message}` : ''})`,
    );
  }

  const rawList = Array.isArray(res.data?.result) ? res.data.result : [];
  const candidates: BiliVideoCandidate[] = rawList
    .filter((item): item is RawSearchVideoItem & { bvid: string } => {
      return typeof item?.bvid === 'string' && item.bvid.trim().length > 0;
    })
    .slice(0, limit)
    .map((item, index) => {
      const bvid = item.bvid.trim();
      const aid = Number(item.aid ?? item.id) || 0;
      return {
        bvid,
        aid,
        title: cleanBiliTitle(String(item.title ?? '')),
        author: String(item.author ?? ''),
        play: Number(item.play) || 0,
        favorites: Number(item.favorites) || 0,
        like: typeof item.like === 'number' && Number.isFinite(item.like) ? item.like : null,
        duration: String(item.duration ?? ''),
        pic: normalizeBiliImageUrl(typeof item.pic === 'string' ? item.pic : ''),
        url: `https://www.bilibili.com/video/${bvid}`,
        rank: index + 1,
      };
    });

  if (enrichLikes && candidates.length > 0) {
    const targets = candidates.slice(0, 5).filter((c) => c.like === null);
    for (let i = 0; i < targets.length; i += 1) {
      const candidate = targets[i];
      if (!candidate) continue;
      if (i > 0) {
        await sleep(180);
      }
      try {
        const info = await getVideoInfoByBvid(candidate.bvid);
        candidate.like = info.stat.like;
        if (info.stat.favorite > 0) {
          candidate.favorites = info.stat.favorite;
        }
        if (info.stat.view > 0) {
          candidate.play = info.stat.view;
        }
        if (info.aid > 0) {
          candidate.aid = info.aid;
        }
      } catch {
        // Ignore individual enrich failures gracefully
      }
    }
  }

  return candidates;
}
