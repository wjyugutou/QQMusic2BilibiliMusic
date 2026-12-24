import * as QRCode from 'qrcode';
import type {
  BiliAuthStatus,
  BiliQrCreateResponse,
  BiliQrPollResponse,
  BiliUserProfile,
} from '../../../shared/types.js';
import {
  type BiliApiResponse,
  type BiliNavData,
  biliFetchJson,
  biliFetchResponse,
  cacheWbiKeysFromNav,
  clearBiliAuthSession,
  ensureBuvid,
  loadBiliSession,
  normalizeBiliImageUrl,
  parseSetCookieHeaders,
  updateBiliSession,
} from './client.js';

interface QrGenerateData {
  url?: string;
  qrcode_key?: string;
}

interface QrPollData {
  url?: string;
  refresh_token?: string;
  timestamp?: number;
  code?: number;
  message?: string;
}

const AUTH_URL_COOKIE_KEYS = [
  'SESSDATA',
  'bili_jct',
  'DedeUserID',
  'DedeUserID__ckMd5',
  'sid',
] as const;

function extractCookiesFromRedirectUrl(redirectUrl?: string): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!redirectUrl) return cookies;
  try {
    const parsed = new URL(redirectUrl);
    for (const key of AUTH_URL_COOKIE_KEYS) {
      const value = parsed.searchParams.get(key);
      if (value) {
        cookies[key] = value;
      }
    }
  } catch {
    // Ignore malformed redirect URL
  }
  return cookies;
}

export async function createBiliQr(): Promise<BiliQrCreateResponse> {
  const res = await biliFetchJson<BiliApiResponse<QrGenerateData>>(
    'https://passport.bilibili.com/x/passport-login/web/qrcode/generate',
    {
      referer: 'https://passport.bilibili.com/',
      origin: 'https://passport.bilibili.com',
      includeSessionCookies: false,
    },
  );

  if (res.code !== 0 || !res.data?.url || !res.data?.qrcode_key) {
    throw new Error(res.message || `获取 B 站登录二维码失败 (code: ${res.code})`);
  }

  const imageDataUrl = await QRCode.toDataURL(res.data.url, {
    width: 260,
    margin: 2,
  });

  return {
    qrcodeKey: res.data.qrcode_key,
    url: res.data.url,
    imageDataUrl,
    expiresIn: 180,
  };
}

export async function pollBiliQr(qrcodeKey: string): Promise<BiliQrPollResponse> {
  const pollUrl = `https://passport.bilibili.com/x/passport-login/web/qrcode/poll?qrcode_key=${encodeURIComponent(qrcodeKey)}`;
  const response = await biliFetchResponse(pollUrl, {
    referer: 'https://passport.bilibili.com/',
    origin: 'https://passport.bilibili.com',
    includeSessionCookies: false,
  });

  const text = await response.text();
  if (!response.ok) {
    return {
      status: 'error',
      message: `轮询 B 站扫码状态失败 (HTTP ${response.status})`,
    };
  }

  let parsed: BiliApiResponse<QrPollData>;
  try {
    parsed = JSON.parse(text) as BiliApiResponse<QrPollData>;
  } catch {
    return {
      status: 'error',
      message: 'B 站扫码轮询返回非 JSON 数据',
    };
  }

  if (parsed.code !== 0 || !parsed.data) {
    return {
      status: 'error',
      message: parsed.message || `扫码状态异常 (code: ${parsed.code})`,
    };
  }

  const pollCode = parsed.data.code;
  if (pollCode === 86101) {
    return {
      status: 'waiting',
      message: '请使用哔哩哔哩 App 扫码登录',
    };
  }
  if (pollCode === 86090) {
    return {
      status: 'scanned',
      message: '已扫码，请在哔哩哔哩 App 中确认登录',
    };
  }
  if (pollCode === 86038) {
    return {
      status: 'expired',
      message: '二维码已过期，请刷新二维码重试',
    };
  }
  if (pollCode !== 0) {
    return {
      status: 'error',
      message: parsed.data.message || `扫码状态异常 (code: ${pollCode ?? 'unknown'})`,
    };
  }

  // Confirmed (code === 0): combine cookies from redirect URL and Set-Cookie headers.
  // Set-Cookie takes precedence as it preserves exact wire encoding (e.g. SESSDATA).
  const urlCookies = extractCookiesFromRedirectUrl(parsed.data.url);
  const setCookieMap = parseSetCookieHeaders(response.headers);
  const mergedAuthCookies: Record<string, string> = {
    ...urlCookies,
    ...setCookieMap,
  };

  if (!mergedAuthCookies.SESSDATA) {
    return {
      status: 'error',
      message: '扫码确认成功，但未能解析到登录凭证 (SESSDATA)',
    };
  }

  await updateBiliSession((current) => ({
    ...current,
    cookies: {
      ...current.cookies,
      ...mergedAuthCookies,
    },
    refreshToken: parsed.data?.refresh_token || current.refreshToken,
  }));

  // Ensure buvid3/buvid4 are populated right away
  try {
    await ensureBuvid();
  } catch {
    // Non-fatal during login; search will retry ensureBuvid
  }

  // Fetch user profile & refresh WBI keys via /x/web-interface/nav
  let profile: BiliUserProfile | undefined;
  try {
    const navRes = await biliFetchJson<BiliApiResponse<BiliNavData>>(
      'https://api.bilibili.com/x/web-interface/nav',
      { referer: 'https://www.bilibili.com/' },
    );
    cacheWbiKeysFromNav(navRes.data?.wbi_img);
    if (navRes.code === 0 && navRes.data?.isLogin && navRes.data.mid) {
      profile = {
        mid: Number(navRes.data.mid),
        uname: String(navRes.data.uname ?? ''),
        face: normalizeBiliImageUrl(navRes.data.face),
      };
      await updateBiliSession((current) => ({
        ...current,
        profile,
      }));
    }
  } catch {
    // Fallback to DedeUserID if nav fails transiently
  }

  if (!profile && mergedAuthCookies.DedeUserID) {
    const mid = Number(mergedAuthCookies.DedeUserID);
    if (Number.isFinite(mid) && mid > 0) {
      profile = {
        mid,
        uname: `UID ${mid}`,
        face: '',
      };
      await updateBiliSession((current) => ({
        ...current,
        profile,
      }));
    }
  }

  return {
    status: 'confirmed',
    message: '登录成功',
    profile,
  };
}

export async function getBiliAuthStatus(): Promise<BiliAuthStatus> {
  const session = await loadBiliSession();
  if (!session.cookies.SESSDATA) {
    return { loggedIn: false, profile: null };
  }

  const navRes = await biliFetchJson<BiliApiResponse<BiliNavData>>(
    'https://api.bilibili.com/x/web-interface/nav',
    { referer: 'https://www.bilibili.com/' },
  );

  cacheWbiKeysFromNav(navRes.data?.wbi_img);

  if (navRes.code === 0 && navRes.data?.isLogin && navRes.data.mid) {
    const profile: BiliUserProfile = {
      mid: Number(navRes.data.mid),
      uname: String(navRes.data.uname ?? ''),
      face: normalizeBiliImageUrl(navRes.data.face),
    };
    await updateBiliSession((current) => ({
      ...current,
      profile,
    }));
    return { loggedIn: true, profile };
  }

  return { loggedIn: false, profile: null };
}

export async function logoutBili(): Promise<void> {
  await clearBiliAuthSession();
}
