import {
  type BiliVideoCandidate,
  DEFAULT_LLM_BASE_URL,
  type LlmConfig,
  type LlmTestResponse,
  type QqSong,
  type SongMatchResult,
} from '../../../shared/types.js';

export interface MatchBatchItem {
  songIndex: number;
  song: QqSong;
  query: string;
  candidates: BiliVideoCandidate[];
}

export interface LlmSelectionItem {
  song_index: number;
  bvid: string | null;
}

/**
 * Normalize an OpenAI-compatible base URL into a Chat Completions endpoint URL.
 * Examples:
 * - "https://api.deepseek.com" -> "https://api.deepseek.com/chat/completions"
 * - "https://api.deepseek.com/v1" -> "https://api.deepseek.com/v1/chat/completions"
 * - "https://api.deepseek.com/v1/chat/completions" -> "https://api.deepseek.com/v1/chat/completions"
 */
export function normalizeChatCompletionsUrl(baseUrl: string): string {
  const cleaned = (baseUrl || DEFAULT_LLM_BASE_URL).trim().replace(/\/+$/, '');
  const root = cleaned || DEFAULT_LLM_BASE_URL;
  if (/\/chat\/completions$/i.test(root)) {
    return root;
  }
  return `${root}/chat/completions`;
}

function normalizeBvidValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const lower = trimmed.toLowerCase();
  if (lower === 'null' || lower === 'none' || lower === 'n/a' || trimmed === '无') {
    return null;
  }
  return trimmed;
}

function tryJsonParse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function extractJsonStructure(text: string): unknown {
  const direct = tryJsonParse(text);
  if (direct !== undefined) {
    return direct;
  }

  // Try extracting the outermost JSON array `[...]`
  const arrayStart = text.indexOf('[');
  const arrayEnd = text.lastIndexOf(']');
  if (arrayStart >= 0 && arrayEnd > arrayStart) {
    const parsedArray = tryJsonParse(text.slice(arrayStart, arrayEnd + 1));
    if (parsedArray !== undefined) {
      return parsedArray;
    }
  }

  // Fallback to outermost JSON object `{...}`
  const objStart = text.indexOf('{');
  const objEnd = text.lastIndexOf('}');
  if (objStart >= 0 && objEnd > objStart) {
    const parsedObj = tryJsonParse(text.slice(objStart, objEnd + 1));
    if (parsedObj !== undefined) {
      return parsedObj;
    }
  }

  throw new Error('模型输出不是合法的 JSON 格式');
}

/**
 * Parse LLM selection output into validated `{ song_index, bvid }` entries.
 * Strips `<think>...</think>` blocks and markdown code fences, and supports
 * top-level arrays as well as `{ results / data / items }` wrapper objects.
 */
export function parseLlmSelectionJson(rawText: string): LlmSelectionItem[] {
  const withoutThink = (rawText ?? '').replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const withoutFences = withoutThink
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();

  if (!withoutFences) {
    throw new Error('模型返回内容为空');
  }

  const parsed = extractJsonStructure(withoutFences);

  let rawItems: unknown[];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const record = parsed as Record<string, unknown>;
    if (Array.isArray(record.results)) {
      rawItems = record.results;
    } else if (Array.isArray(record.data)) {
      rawItems = record.data;
    } else if (Array.isArray(record.items)) {
      rawItems = record.items;
    } else {
      throw new Error('模型返回的 JSON 对象中缺少数组字段 (results/data/items)');
    }
  } else {
    throw new Error('模型返回的 JSON 根节点不是数组或对象');
  }

  const results: LlmSelectionItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const item = entry as Record<string, unknown>;
    const rawIndex = item.song_index ?? item.songIndex ?? item.index;
    const songIndex = typeof rawIndex === 'number' ? rawIndex : Number(rawIndex);
    if (!Number.isInteger(songIndex) || songIndex < 0) continue;

    results.push({
      song_index: songIndex,
      bvid: normalizeBvidValue(item.bvid),
    });
  }

  return results;
}

function formatDurationSeconds(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '未知';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function buildMatchPromptPayload(batch: MatchBatchItem[]): string {
  const payload = batch.map((item) => ({
    song_index: item.songIndex,
    歌名: item.song.name,
    歌手: item.song.singers.join(' / ') || '未知',
    专辑: item.song.album || '未知',
    时长: formatDurationSeconds(item.song.duration),
    搜索结果: item.candidates.map((candidate) => ({
      排序位置: candidate.rank,
      标题: candidate.title,
      bvid: candidate.bvid,
      点赞数: candidate.like === null ? '未知' : candidate.like,
      播放数: candidate.play,
      收藏数: candidate.favorites,
      UP主: candidate.author,
      时长: candidate.duration,
    })),
  }));

  return JSON.stringify(payload, null, 2);
}

interface ChatCompletionResponse {
  choices?: Array<{
    message?: {
      content?: string | Array<{ type?: string; text?: string }>;
    };
  }>;
  error?: {
    message?: string;
    type?: string;
    code?: string | number;
  };
}

function extractMessageContent(data: ChatCompletionResponse): string {
  const content = data.choices?.[0]?.message?.content;
  if (typeof content === 'string') {
    return content;
  }
  if (Array.isArray(content)) {
    return content
      .map((part) => (typeof part?.text === 'string' ? part.text : ''))
      .join('\n')
      .trim();
  }
  return '';
}

function extractApiErrorMessage(status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    const msg = parsed.error?.message || parsed.message;
    if (msg) {
      return `HTTP ${status}: ${msg}`;
    }
  } catch {
    // Non-JSON error body
  }
  const snippet = bodyText.trim().slice(0, 160);
  return snippet ? `HTTP ${status}: ${snippet}` : `HTTP ${status}`;
}

export async function matchSongBatchWithLlm(
  batch: MatchBatchItem[],
  config: LlmConfig,
): Promise<SongMatchResult[]> {
  if (batch.length === 0) {
    return [];
  }

  const endpoint = normalizeChatCompletionsUrl(config.baseUrl);
  const userPayload = buildMatchPromptPayload(batch);

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: config.systemPrompt },
          { role: 'user', content: userPayload },
        ],
      }),
      signal: AbortSignal.timeout(90_000),
    });

    const rawBody = await response.text();
    if (!response.ok) {
      throw new Error(extractApiErrorMessage(response.status, rawBody));
    }

    let completion: ChatCompletionResponse;
    try {
      completion = JSON.parse(rawBody) as ChatCompletionResponse;
    } catch {
      throw new Error(`模型接口返回非 JSON 数据: ${rawBody.slice(0, 140)}`);
    }

    const content = extractMessageContent(completion);
    const selections = parseLlmSelectionJson(content);

    const selectionMap = new Map<number, string | null>();
    for (const sel of selections) {
      if (!selectionMap.has(sel.song_index)) {
        selectionMap.set(sel.song_index, sel.bvid);
      }
    }

    return batch.map((item): SongMatchResult => {
      const chosenBvid = selectionMap.get(item.songIndex);
      if (!chosenBvid) {
        return {
          songIndex: item.songIndex,
          song: item.song,
          query: item.query,
          status: 'unmatched',
          matchedVideo: null,
          candidates: item.candidates,
          reason: '模型未选中合适的视频',
          selected: false,
        };
      }

      const lowerChosen = chosenBvid.toLowerCase();
      const matchedCandidate =
        item.candidates.find((c) => c.bvid.toLowerCase() === lowerChosen) ?? null;

      if (!matchedCandidate) {
        return {
          songIndex: item.songIndex,
          song: item.song,
          query: item.query,
          status: 'unmatched',
          matchedVideo: null,
          candidates: item.candidates,
          reason: `模型返回的 BV 号 (${chosenBvid}) 不在候选列表中`,
          selected: false,
        };
      }

      return {
        songIndex: item.songIndex,
        song: item.song,
        query: item.query,
        status: 'matched',
        matchedVideo: matchedCandidate,
        candidates: item.candidates,
        selected: true,
      };
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : '未知错误';
    return batch.map((item): SongMatchResult => ({
      songIndex: item.songIndex,
      song: item.song,
      query: item.query,
      status: 'error',
      matchedVideo: null,
      candidates: item.candidates,
      reason: `大模型匹配失败: ${message}`,
      selected: false,
    }));
  }
}

export async function testLlmConnection(config: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<LlmTestResponse> {
  const apiKey = config.apiKey.trim();
  const model = config.model.trim();
  if (!apiKey) {
    return { ok: false, message: '请先填写 API Key' };
  }
  if (!model) {
    return { ok: false, message: '请先填写模型名称' };
  }

  const endpoint = normalizeChatCompletionsUrl(config.baseUrl);
  const start = Date.now();

  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 32,
        messages: [
          { role: 'system', content: '你是一个连通性测试助手，请简短回复 OK。' },
          { role: 'user', content: '请只回复 OK' },
        ],
      }),
      signal: AbortSignal.timeout(30_000),
    });

    const latencyMs = Date.now() - start;
    const rawBody = await response.text();
    if (!response.ok) {
      return {
        ok: false,
        message: `连接失败 (${extractApiErrorMessage(response.status, rawBody)})`,
        latencyMs,
      };
    }

    let completion: ChatCompletionResponse;
    try {
      completion = JSON.parse(rawBody) as ChatCompletionResponse;
    } catch {
      return {
        ok: false,
        message: '接口返回了非 JSON 内容，请检查 Base URL 是否正确',
        latencyMs,
      };
    }

    const reply = extractMessageContent(completion).trim();
    return {
      ok: true,
      message: `连接成功 (${latencyMs}ms)`,
      latencyMs,
      replyPreview: reply ? reply.slice(0, 80) : '(空响应)',
    };
  } catch (err) {
    const latencyMs = Date.now() - start;
    const msg = err instanceof Error ? err.message : '网络请求失败';
    return {
      ok: false,
      message: `连接失败: ${msg}`,
      latencyMs,
    };
  }
}
