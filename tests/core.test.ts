import { describe, expect, it } from 'vitest';
import {
  extractWbiKey,
  getMixinKey,
  signWbiParams,
} from '../server/services/bilibili/wbi.js';
import { cleanBiliTitle } from '../server/services/bilibili/searchService.js';
import {
  normalizeChatCompletionsUrl,
  parseLlmSelectionJson,
} from '../server/services/llm/matcher.js';
import { hash33, parsePtuiCallback } from '../server/services/qqmusic/ptlogin.js';

describe('Bilibili WBI signing', () => {
  it('extracts img_key and sub_key from wbi_img URLs', () => {
    expect(
      extractWbiKey('https://i0.hdslb.com/bfs/wbi/7cd084941338484aae1ad9425b84077c.png'),
    ).toBe('7cd084941338484aae1ad9425b84077c');
    expect(
      extractWbiKey('https://i0.hdslb.com/bfs/wbi/4932caff0ff746eab6f01bf08b70ac45.png'),
    ).toBe('4932caff0ff746eab6f01bf08b70ac45');
  });

  it('derives deterministic 32-char mixin key and signs sorted params', () => {
    const imgKey = '7cd084941338484aae1ad9425b84077c';
    const subKey = '4932caff0ff746eab6f01bf08b70ac45';
    const mixin = getMixinKey(imgKey, subKey);
    expect(mixin).toBe('ea1db124af3c7062474693fa704f4ff8');

    const query = signWbiParams(
      { foo: "114'()*!", bar: '514 hello', baz: 1919810 },
      imgKey,
      subKey,
      1700000000,
    );
    expect(query).toContain('bar=514%20hello');
    expect(query).toContain('foo=114');
    expect(query).toContain('wts=1700000000');
    expect(query).toMatch(/&w_rid=[a-f0-9]{32}$/);
  });
});

describe('Bilibili title cleaner', () => {
  it('strips highlight tags and decodes HTML entities', () => {
    const raw = '<em class="keyword">晴天</em> - 周杰伦 &amp; 高音质 &quot;无损&quot; &#39;FLAC&#39;';
    expect(cleanBiliTitle(raw)).toBe('晴天 - 周杰伦 & 高音质 "无损" \'FLAC\'');
  });
});

describe('LLM matcher helpers', () => {
  it('normalizes OpenAI-compatible base URLs', () => {
    expect(normalizeChatCompletionsUrl('https://api.deepseek.com')).toBe(
      'https://api.deepseek.com/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api.deepseek.com/v1/')).toBe(
      'https://api.deepseek.com/v1/chat/completions',
    );
    expect(normalizeChatCompletionsUrl('https://api.openai.com/v1/chat/completions')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
  });

  it('parses JSON selection arrays with code fences and think blocks', () => {
    const raw = `<think>分析中...</think>
\`\`\`json
[
  {"song_index": 0, "bvid": "BV1xx411c7mD"},
  {"song_index": 1, "bvid": null}
]
\`\`\``;
    expect(parseLlmSelectionJson(raw)).toEqual([
      { song_index: 0, bvid: 'BV1xx411c7mD' },
      { song_index: 1, bvid: null },
    ]);
  });
});

describe('QQ Music ptlogin helpers', () => {
  it('computes hash33 accurately for ptqrtoken and g_tk', () => {
    expect(hash33('test_qrsig', 0)).toBeGreaterThan(0);
    expect(hash33('', 5381)).toBe(5381);
    expect(hash33('abc', 5381)).toBe(193485963);
  });

  it('parses ptuiCB callback strings', () => {
    const parsed = parsePtuiCallback(
      "ptuiCB('0','0','https://ssl.ptlogin2.graph.qq.com/check_sig?foo=1','0','登录成功！', '测试昵称')",
    );
    expect(parsed.code).toBe(0);
    expect(parsed.redirectUrl).toBe('https://ssl.ptlogin2.graph.qq.com/check_sig?foo=1');
    expect(parsed.message).toBe('登录成功！');
    expect(parsed.nickname).toBe('测试昵称');
  });
});
