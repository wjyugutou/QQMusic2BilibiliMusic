import type { BiliUserProfile } from '../../../shared/types.js';
import { readJsonStore, writeJsonStore } from '../storage/store.js';
import { extractWbiKey } from './wbi.js';

export const BILI_SESSION_FILE = 'bili-session.json';
export const BILI_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const WBI_KEYS_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours
const DEFAULT_TIMEOUT_MS = 15_000;

export interface BiliSession {
  cookies: Record<string, string>;
  refreshToken?: string;
  profile?: BiliUserProfile;
  updatedAt: number;
}

export interface BiliApiResponse<T = unknown> {
  code: number;
  message?: string;
  msg?: string;
  ttl?: number;
  data?: T;
}

export interface BiliFetchOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: RequestInit['body'];
  referer?: string;
  origin?: string;
  extraCookies?: Record<string, string>;
  includeSessionCookies?: boolean;
  timeoutMs?: number;
}

interface WbiKeysCache {
  imgKey: string;
  subKey: string;
  fetchedAt: number;
}

let wbiKeysCache: WbiKeysCache | null = null;

export function normalizeBiliImageUrl(raw?: string | null): string {
  if (!raw) return '';
  const trimmed = raw.trim();
  if (trimmed.startsWith('//')) {
    return `https:${trimmed}`;
  }
  return trimmed;
}

export async function loadBiliSession(): Promise<BiliSession> {
  const stored = await readJsonStore<Partial<BiliSession>>(BILI_SESSION_FILE);
  if (!stored || typeof stored !== 'object') {
    return { cookies: {}, updatedAt: 0 };
  }
  const cookies: Record<string, string> = {};
  if (stored.cookies && typeof stored.cookies === 'object') {
    for (const [k, v] of Object.entries(stored.cookies)) {
      if (typeof v === 'string' && v.length > 0) {
        cookies[k] = v;
      }
    }
  }
  return {
    cookies,
    refreshToken: typeof stored.refreshToken === 'string' ? stored.refreshToken : undefined,
    profile: stored.profile,
    updatedAt: typeof stored.updatedAt === 'number' ? stored.updatedAt : 0,
  };
}

export async function saveBiliSession(session: BiliSession): Promise<void> {
  await writeJsonStore(BILI_SESSION_FILE, {
    ...session,
    updatedAt: Date.now(),
  });
}

export async function updateBiliSession(
  updater: (current: BiliSession) => BiliSession,
): Promise<BiliSession> {
  const current = await loadBiliSession();
  const next = updater({
    ...current,
    cookies: { ...current.cookies },
  });
  next.updatedAt = Date.now();
  await saveBiliSession(next);
  return next;
}

export async function clearBiliAuthSession(): Promise<void> {
  const current = await loadBiliSession();
  const preservedCookies: Record<string, string> = {};
  if (current.cookies.buvid3) {
    preservedCookies.buvid3 = current.cookies.buvid3;
  }
  if (current.cookies.buvid4) {
    preservedCookies.buvid4 = current.cookies.buvid4;
  }
  await saveBiliSession({
    cookies: preservedCookies,
    updatedAt: Date.now(),
  });
}

export function buildCookieHeader(cookies: Record<string, string>): string {
  return Object.entries(cookies)
    .filter(([k, v]) => k.length > 0 && v.length > 0)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');
}

export function parseSetCookieHeaders(headers: Headers): Record<string, string> {
  const result: Record<string, string> = {};
  let rawList: string[] = [];

  if (typeof headers.getSetCookie === 'function') {
    rawList = headers.getSetCookie();
  } else {
    const combined = headers.get('set-cookie');
    if (combined) {
      rawList = combined.split(/,(?=\s*[^;=,\s]+=)/g);
    }
  }

  for (const raw of rawList) {
    const firstPart = raw.split(';', 1)[0]?.trim();
    if (!firstPart) continue;
    const eqIndex = firstPart.indexOf('=');
    if (eqIndex <= 0) continue;
    const name = firstPart.slice(0, eqIndex).trim();
    const value = firstPart.slice(eqIndex + 1).trim();
    if (name && value) {
      result[name] = value;
    }
  }

  return result;
}

export async function biliFetchResponse(
  url: string,
  options: BiliFetchOptions = {},
): Promise<Response> {
  const {
    method = 'GET',
    headers: customHeaders = {},
    body = null,
    referer = 'https://www.bilibili.com/',
    origin = 'https://www.bilibili.com',
    extraCookies,
    includeSessionCookies = true,
    timeoutMs = DEFAULT_TIMEOUT_MS,
  } = options;

  const mergedCookies: Record<string, string> = {};
  if (includeSessionCookies) {
    const session = await loadBiliSession();
    Object.assign(mergedCookies, session.cookies);
  }
  if (extraCookies) {
    Object.assign(mergedCookies, extraCookies);
  }

  const headers: Record<string, string> = {
    Accept: 'application/json, text/plain, */*',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
    'User-Agent': BILI_USER_AGENT,
    Referer: referer,
    Origin: origin,
    ...customHeaders,
  };

  const cookieHeader = buildCookieHeader(mergedCookies);
  if (cookieHeader) {
    headers.Cookie = cookieHeader;
  }

  return fetch(url, {
    method,
    headers,
    body,
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function biliFetchJson<T>(
  url: string,
  options: BiliFetchOptions = {},
): Promise<T> {
  const response = await biliFetchResponse(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`B 站接口 HTTP ${response.status}: ${text.slice(0, 180)}`);
  }
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`B 站接口返回非 JSON 内容: ${text.slice(0, 180)}`);
  }
}

interface SpiResponseData {
  b_3?: string;
  b_4?: string;
}

/**
 * Ensure `buvid3` and `buvid4` exist in the persisted Bilibili session to avoid -412 risk control on search.
 */
export async function ensureBuvid(
  forceRefresh = false,
): Promise<{ buvid3: string; buvid4: string }> {
  const session = await loadBiliSession();
  if (!forceRefresh && session.cookies.buvid3 && session.cookies.buvid4) {
    return {
      buvid3: session.cookies.buvid3,
      buvid4: session.cookies.buvid4,
    };
  }

  const res = await biliFetchJson<BiliApiResponse<SpiResponseData>>(
    'https://api.bilibili.com/x/frontend/finger/spi',
    { referer: 'https://www.bilibili.com/' },
  );

  const b3 = res.data?.b_3?.trim() ?? '';
  const b4 = res.data?.b_4?.trim() ?? '';

  if (b3 || b4) {
    await updateBiliSession((current) => {
      if (b3) current.cookies.buvid3 = b3;
      if (b4) current.cookies.buvid4 = b4;
      return current;
    });
  }

  return {
    buvid3: b3 || session.cookies.buvid3 || '',
    buvid4: b4 || session.cookies.buvid4 || '',
  };
}

export interface BiliNavData {
  isLogin?: boolean;
  mid?: number;
  uname?: string;
  face?: string;
  wbi_img?: {
    img_url?: string;
    sub_url?: string;
  };
}

export function cacheWbiKeysFromNav(wbiImg?: { img_url?: string; sub_url?: string }): {
  imgKey: string;
  subKey: string;
} | null {
  if (!wbiImg?.img_url || !wbiImg?.sub_url) {
    return null;
  }
  const imgKey = extractWbiKey(wbiImg.img_url);
  const subKey = extractWbiKey(wbiImg.sub_url);
  if (!imgKey || !subKey) {
    return null;
  }
  wbiKeysCache = {
    imgKey,
    subKey,
    fetchedAt: Date.now(),
  };
  return { imgKey, subKey };
}

/**
 * Fetch fresh WBI keys from `/x/web-interface/nav` (works both logged in and anonymous).
 */
export async function refreshWbiKeys(): Promise<{ imgKey: string; subKey: string }> {
  const res = await biliFetchJson<BiliApiResponse<BiliNavData>>(
    'https://api.bilibili.com/x/web-interface/nav',
    { referer: 'https://www.bilibili.com/' },
  );

  const keys = cacheWbiKeysFromNav(res.data?.wbi_img);
  if (!keys) {
    throw new Error(`无法获取 B 站 WBI 密钥 (code: ${res.code}, message: ${res.message ?? '未知'})`);
  }
  return keys;
}

export async function getWbiKeys(forceRefresh = false): Promise<{ imgKey: string; subKey: string }> {
  if (!forceRefresh && wbiKeysCache && Date.now() - wbiKeysCache.fetchedAt < WBI_KEYS_TTL_MS) {
    return {
      imgKey: wbiKeysCache.imgKey,
      subKey: wbiKeysCache.subKey,
    };
  }
  return refreshWbiKeys();
}
