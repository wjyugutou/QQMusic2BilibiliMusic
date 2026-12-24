import { createHash } from 'node:crypto';

export const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
] as const;

const WBI_FILTER_REGEX = /[!'()*]/g;

/**
 * Extract the WBI key (filename stem without extension) from a Bilibili WBI asset URL.
 * e.g. "https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png" -> "7cd084941338484aae1ad9425b84077c"
 */
export function extractWbiKey(url: string): string {
  const withoutQuery = url.split(/[?#]/, 1)[0] ?? '';
  const filename = withoutQuery.slice(withoutQuery.lastIndexOf('/') + 1);
  const dotIndex = filename.indexOf('.');
  return dotIndex >= 0 ? filename.slice(0, dotIndex) : filename;
}

/**
 * Derive the 32-char WBI mixin key from imgKey and subKey using Bilibili's official permutation table.
 */
export function getMixinKey(imgKey: string, subKey: string): string {
  const orig = `${imgKey}${subKey}`;
  let result = '';
  for (const index of MIXIN_KEY_ENC_TAB) {
    if (index < orig.length) {
      result += orig[index];
    }
  }
  return result.slice(0, 32);
}

/**
 * Encode a string for WBI signing: uppercase percent-encoding with %20 for spaces.
 */
function encodeWbiComponent(value: string): string {
  return encodeURIComponent(value).replace(/%[0-9a-f]{2}/g, (hex) => hex.toUpperCase());
}

/**
 * Sign query parameters with Bilibili WBI (`wts` + `w_rid`) and return the encoded query string.
 */
export function signWbiParams(
  params: Record<string, string | number>,
  imgKey: string,
  subKey: string,
  wtsOverride?: number,
): string {
  const mixinKey = getMixinKey(imgKey, subKey);
  const wts = wtsOverride ?? Math.floor(Date.now() / 1000);

  const merged: Record<string, string | number> = { ...params };
  delete merged.w_rid;
  merged.wts = wts;

  const sortedKeys = Object.keys(merged).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  const query = sortedKeys
    .map((key) => {
      const rawValue = merged[key];
      const filteredValue = String(rawValue).replace(WBI_FILTER_REGEX, '');
      return `${encodeWbiComponent(key)}=${encodeWbiComponent(filteredValue)}`;
    })
    .join('&');

  const wRid = createHash('md5')
    .update(query + mixinKey)
    .digest('hex');

  return `${query}&w_rid=${wRid}`;
}
