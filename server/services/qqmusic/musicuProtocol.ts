import {
  type AndroidDevice,
  androidUserAgent,
  buildAndroidComm,
  type Dictionary,
  dictionaryOf,
  identifierOf,
  numberOf,
  stringOf,
} from './androidDevice.js';

export const MUSICU_URL = 'https://u.y.qq.com/cgi-bin/musicu.fcg';
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 3;
const DEFAULT_TIMEOUT_MS = 25_000;

export interface QqCredential extends Dictionary {
  musicid: string | number;
  musickey: string;
  loginType: number;
  str_musicid?: string;
  encryptUin?: string;
  openid?: string;
  unionid?: string;
  refresh_token?: string;
  refresh_key?: string;
  nick?: string;
  nickname?: string;
  logo?: string;
  avatarUrl?: string;
  musickeyCreateTime?: number;
  keyExpiresIn?: number;
}

export class QqDeviceBootstrapError extends Error {
  public constructor(
    public readonly httpStatus: number,
    public readonly outerCode: number | undefined,
    public readonly innerCode: number | undefined,
  ) {
    super(
      `QIMEI bootstrap failed (HTTP ${httpStatus}, outer=${outerCode ?? 'unknown'}, inner=${innerCode ?? 'unknown'})`,
    );
    this.name = 'QqDeviceBootstrapError';
  }
}

export class QqProtocolError extends Error {
  public constructor(
    public readonly phase: string,
    public readonly upstreamCode: number | undefined,
    public readonly globalCode: number,
    public readonly httpStatus: number,
  ) {
    super(
      `${phase} failed (HTTP ${httpStatus}, global=${globalCode}, code=${upstreamCode ?? 'unknown'})`,
    );
    this.name = 'QqProtocolError';
  }
}

export const CREDENTIAL_REFRESH_SAFETY_CODES = new Set([1000, 104401, 104400]);

export const isCredentialRejection = (error: unknown): error is QqProtocolError =>
  error instanceof QqProtocolError &&
  error.globalCode === 0 &&
  error.upstreamCode !== undefined &&
  CREDENTIAL_REFRESH_SAFETY_CODES.has(error.upstreamCode);

export const credentialExpiryAt = (credential: QqCredential): number | null => {
  const createdAtSeconds = numberOf(credential.musickeyCreateTime);
  const lifetimeSeconds = numberOf(credential.keyExpiresIn);
  if (!createdAtSeconds || !lifetimeSeconds || createdAtSeconds <= 0 || lifetimeSeconds <= 0) {
    return null;
  }
  return (createdAtSeconds + lifetimeSeconds) * 1000;
};

export const credentialCookieHeader = (credential: QqCredential): string => {
  const musicid = identifierOf(credential.str_musicid) || String(credential.musicid);
  return [
    `uin=${musicid}`,
    `qqmusic_uin=${musicid}`,
    `qm_keyst=${credential.musickey}`,
    `qqmusic_key=${credential.musickey}`,
  ].join('; ');
};

export const credentialFrom = (value: Dictionary, defaultLoginType: number): QqCredential => {
  const musicid = value.musicid ?? value.str_musicid;
  const musickey = stringOf(value.musickey);
  if ((!stringOf(musicid) && typeof musicid !== 'number') || !musickey) {
    throw new Error('Login response missing credential');
  }
  return {
    ...value,
    musicid: musicid as string | number,
    musickey,
    loginType: numberOf(value.loginType) ?? defaultLoginType,
  };
};

export class ExactInteger {
  constructor(readonly digits: string) {
    if (!/^\d{1,40}$/.test(digits)) {
      throw new Error('ExactInteger needs decimal digits');
    }
  }
}

const EXACT_MARK = '\u0000exact:';

const hasExactInteger = (value: unknown): boolean =>
  value instanceof ExactInteger ||
  (Array.isArray(value)
    ? value.some(hasExactInteger)
    : typeof value === 'object' && value !== null && Object.values(value).some(hasExactInteger));

export const serializeWithExactIntegers = (value: unknown): string =>
  JSON.stringify(value, (_key, entry) =>
    entry instanceof ExactInteger ? `${EXACT_MARK}${entry.digits}` : entry,
  ).replace(/"\\u0000exact:(\d+)"/g, '$1');

export interface HttpRequestConfig {
  url?: string;
  method?: string;
  headers?: Record<string, string>;
  params?: Record<string, unknown>;
  data?: unknown;
  signal?: AbortSignal;
  followRedirects?: boolean;
  timeout?: number;
}

export interface HttpClientResponse<T = unknown> {
  data: T;
  status: number;
  statusText: string;
  headers: Record<string, string | string[]>;
}

export interface QqHttpClient {
  getCookieHeader(): string;
  request<T = unknown>(config: HttpRequestConfig): Promise<HttpClientResponse<T>>;
  post<T = unknown>(
    url: string,
    data?: unknown,
    config?: HttpRequestConfig,
  ): Promise<HttpClientResponse<T>>;
}

const updateCookieJar = (jar: Map<string, string>, setCookies: string[]): void => {
  for (const setCookie of setCookies) {
    const pair = setCookie.split(';', 1)[0];
    const separator = pair.indexOf('=');
    if (separator <= 0) continue;
    const name = pair.slice(0, separator).trim();
    const value = pair.slice(separator + 1).trim();
    if (value) jar.set(name, value);
    else jar.delete(name);
  }
};

const cookieHeaderOf = (jar: Map<string, string>): string =>
  Array.from(jar, ([name, value]) => `${name}=${value}`).join('; ');

const mergeCookieHeaders = (...headers: string[]): string => {
  const merged = new Map<string, string>();
  for (const header of headers) {
    for (const item of header.split(';')) {
      const separator = item.indexOf('=');
      if (separator <= 0) continue;
      const name = item.slice(0, separator).trim();
      const value = item.slice(separator + 1).trim();
      if (name) merged.set(name, value);
    }
  }
  return cookieHeaderOf(merged);
};

const redirectedMethod = (status: number, method: string | undefined): string => {
  if (status === 303) return 'GET';
  if ((status === 301 || status === 302) && String(method).toUpperCase() === 'POST') return 'GET';
  return method ?? 'GET';
};

const extractResponseHeaders = (response: Response): Record<string, string | string[]> => {
  const result: Record<string, string | string[]> = {};
  response.headers.forEach((value, key) => {
    result[key.toLowerCase()] = value;
  });
  const setCookies = response.headers.getSetCookie?.() ?? [];
  if (setCookies.length > 0) {
    result['set-cookie'] = setCookies;
  }
  return result;
};

export const createQqHttpClient = (): QqHttpClient => {
  const jar = new Map<string, string>();

  const request = async <T = unknown>(initial: HttpRequestConfig): Promise<HttpClientResponse<T>> => {
    let config: HttpRequestConfig = { ...initial };
    for (let redirectCount = 0; redirectCount <= MAX_REDIRECTS; redirectCount += 1) {
      if (!config.url) throw new Error('HTTP request missing url');
      const url = new URL(config.url);
      if (config.params) {
        for (const [key, value] of Object.entries(config.params)) {
          if (value !== undefined && value !== null) {
            url.searchParams.set(key, String(value));
          }
        }
      }

      const headers: Record<string, string> = {};
      let explicitCookie = '';
      let hasContentType = false;
      for (const [key, value] of Object.entries(config.headers ?? {})) {
        const lower = key.toLowerCase();
        if (lower === 'cookie') {
          explicitCookie = value;
          continue;
        }
        if (lower === 'content-type') hasContentType = true;
        headers[key] = value;
      }

      const mergedCookies = mergeCookieHeaders(cookieHeaderOf(jar), explicitCookie);
      if (mergedCookies) headers.Cookie = mergedCookies;

      let body: string | undefined;
      if (config.data !== undefined) {
        if (typeof config.data === 'string') {
          body = config.data;
        } else {
          body = JSON.stringify(config.data);
          if (!hasContentType) headers['Content-Type'] = 'application/json';
        }
      }

      const response = await fetch(url.toString(), {
        method: (config.method ?? 'GET').toUpperCase(),
        headers,
        body,
        redirect: 'manual',
        signal: config.signal ?? AbortSignal.timeout(config.timeout ?? DEFAULT_TIMEOUT_MS),
      });

      const responseHeaders = extractResponseHeaders(response);
      const setCookies = response.headers.getSetCookie?.() ?? [];
      if (setCookies.length > 0) updateCookieJar(jar, setCookies);

      const location = response.headers.get('location');
      const isRedirect = REDIRECT_STATUSES.has(response.status);
      if (config.followRedirects === false && isRedirect) {
        void response.body?.cancel().catch(() => undefined);
        throw new Error(`QQ Music HTTP request rejected redirect (${response.status})`);
      }
      if (isRedirect && location) {
        void response.body?.cancel().catch(() => undefined);
        if (redirectCount === MAX_REDIRECTS) {
          throw new Error('QQ Music HTTP redirect limit exceeded');
        }
        const nextMethod = redirectedMethod(response.status, config.method);
        config = {
          ...config,
          url: new URL(location, url).toString(),
          method: nextMethod,
          params: undefined,
          data: nextMethod === 'GET' ? undefined : config.data,
        };
        continue;
      }

      const rawText = await response.text();
      let parsed: unknown = rawText;
      if (rawText) {
        try {
          parsed = JSON.parse(rawText);
        } catch {
          parsed = rawText;
        }
      }

      return {
        data: parsed as T,
        status: response.status,
        statusText: response.statusText,
        headers: responseHeaders,
      };
    }

    throw new Error('QQ Music HTTP redirect limit exceeded');
  };

  return {
    getCookieHeader: () => cookieHeaderOf(jar),
    request,
    post: <T = unknown>(url: string, data?: unknown, config: HttpRequestConfig = {}) =>
      request<T>({ ...config, url, data, method: 'POST' }),
  };
};

export const callMusicu = async (
  http: QqHttpClient,
  device: AndroidDevice,
  phase: string,
  module: string,
  method: string,
  param: Dictionary,
  credential?: QqCredential,
  overrides: Dictionary = {},
): Promise<Dictionary> => {
  const credentialCookies = credential ? credentialCookieHeader(credential) : '';
  const request = {
    comm: buildAndroidComm(device, credential, overrides),
    req_0: { module, method, param },
  };
  const exact = hasExactInteger(param);
  const response = await http.post<unknown>(
    MUSICU_URL,
    exact ? serializeWithExactIntegers(request) : request,
    {
      headers: {
        'User-Agent': androidUserAgent(device.osRelease),
        ...(exact ? { 'Content-Type': 'application/json' } : {}),
        ...(credentialCookies ? { Cookie: credentialCookies } : {}),
      },
    },
  );
  const body = dictionaryOf(response.data);
  const item = dictionaryOf(body.req_0);
  const globalCode = numberOf(body.code) ?? 0;
  const upstreamCode = numberOf(item.code);
  if (
    response.status < 200 ||
    response.status >= 300 ||
    !Object.keys(item).length ||
    globalCode !== 0 ||
    (upstreamCode ?? 0) !== 0
  ) {
    throw new QqProtocolError(phase, upstreamCode, globalCode, response.status);
  }
  return dictionaryOf(item.data);
};

export const refreshLoginCredential = async (
  http: QqHttpClient,
  device: AndroidDevice,
  credential: QqCredential,
): Promise<QqCredential> => {
  const refreshedData = await callMusicu(
    http,
    device,
    'credential-refresh',
    'music.login.LoginServer',
    'Login',
    {
      openid: stringOf(credential.openid),
      refresh_token: stringOf(credential.refresh_token),
      str_musicid: stringOf(credential.str_musicid) || String(credential.musicid),
      musickey: credential.musickey,
      unionid: stringOf(credential.unionid),
      refresh_key: stringOf(credential.refresh_key),
      loginMode: 2,
    },
    credential,
    { tmeLoginType: credential.loginType },
  );
  const merged: Dictionary = {
    ...(credential.encryptUin ? { encryptUin: credential.encryptUin } : {}),
    ...(credential.nick ? { nick: credential.nick } : {}),
    ...(credential.nickname ? { nickname: credential.nickname } : {}),
    ...(credential.logo ? { logo: credential.logo } : {}),
    ...(credential.avatarUrl ? { avatarUrl: credential.avatarUrl } : {}),
    ...refreshedData,
  };
  return credentialFrom(merged, credential.loginType);
};
