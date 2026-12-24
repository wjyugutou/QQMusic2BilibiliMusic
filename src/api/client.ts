import type {
  BiliAuthStatus,
  BiliFolder,
  BiliQrCreateResponse,
  BiliQrPollResponse,
  ImportRequest,
  ImportSseEvent,
  LlmConfig,
  LlmTestRequest,
  LlmTestResponse,
  MatchRequest,
  MatchSseEvent,
  QqAuthStatus,
  QqPlaylist,
  QqPlaylistSongsResponse,
  QqQrCreateResponse,
  QqQrPollResponse,
  ResearchSongRequest,
  ResearchSongResponse,
} from '@shared/types';

export class ApiError extends Error {
  status: number;
  details?: unknown;

  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      const data = (await res.json()) as { error?: string; message?: string };
      const msg = data.error || data.message || `请求失败 (${res.status})`;
      return new ApiError(msg, res.status, data);
    } catch {
      // Fall through to text parsing
    }
  }
  try {
    const text = (await res.text()).trim();
    return new ApiError(text || `请求失败 (${res.status})`, res.status);
  } catch {
    return new ApiError(`请求失败 (${res.status})`, res.status);
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  headers.set('Accept', 'application/json');
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (res.status === 204) {
    return undefined as T;
  }

  return (await res.json()) as T;
}

function dispatchSseFrame<TEvent>(rawFrame: string, onEvent: (event: TEvent) => void): void {
  const lines = rawFrame.split(/\r?\n/);
  const dataLines: string[] = [];

  for (const line of lines) {
    if (!line || line.startsWith(':')) continue;
    if (line.startsWith('data:')) {
      const payload = line.startsWith('data: ') ? line.slice(6) : line.slice(5);
      dataLines.push(payload);
    }
  }

  if (dataLines.length === 0) return;

  const joined = dataLines.join('\n').trim();
  if (!joined || joined === '[DONE]') return;

  try {
    const parsed = JSON.parse(joined) as TEvent;
    onEvent(parsed);
  } catch (err) {
    console.warn('[SSE] 忽略无法解析的事件数据:', joined, err);
  }
}

export async function streamPostSse<TEvent>(
  url: string,
  body: unknown,
  onEvent: (event: TEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
    },
    body: JSON.stringify(body),
    signal,
  });

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }

  if (!res.body) {
    throw new Error('响应不支持流式读取');
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        if (frame.trim()) {
          dispatchSseFrame(frame, onEvent);
        }
      }
    }

    buffer += decoder.decode();
    if (buffer.trim()) {
      const remainingFrames = buffer.split(/\r?\n\r?\n/);
      for (const frame of remainingFrames) {
        if (frame.trim()) {
          dispatchSseFrame(frame, onEvent);
        }
      }
    }
  } finally {
    reader.releaseLock();
  }
}

// ---- QQ Music ----

export function getQqStatus(): Promise<QqAuthStatus> {
  return requestJson<QqAuthStatus>('/api/qq/status');
}

export function createQqQr(): Promise<QqQrCreateResponse> {
  return requestJson<QqQrCreateResponse>('/api/qq/qr/create', { method: 'POST' });
}

export function pollQqQr(qrId: string): Promise<QqQrPollResponse> {
  return requestJson<QqQrPollResponse>(`/api/qq/qr/poll?qrId=${encodeURIComponent(qrId)}`);
}

export function logoutQq(): Promise<{ ok?: boolean }> {
  return requestJson<{ ok?: boolean }>('/api/qq/logout', { method: 'POST' });
}

export async function getQqPlaylists(): Promise<QqPlaylist[]> {
  const data = await requestJson<{ playlists: QqPlaylist[] }>('/api/qq/playlists');
  return data.playlists ?? [];
}

export function getQqPlaylistSongs(
  playlist: Pick<QqPlaylist, 'id' | 'source' | 'dirId'>,
): Promise<QqPlaylistSongsResponse> {
  const params = new URLSearchParams({
    source: playlist.source,
    dirId: String(playlist.dirId),
  });
  return requestJson<QqPlaylistSongsResponse>(
    `/api/qq/playlists/${encodeURIComponent(playlist.id)}/songs?${params.toString()}`,
  );
}

// ---- Bilibili ----

export function getBiliStatus(): Promise<BiliAuthStatus> {
  return requestJson<BiliAuthStatus>('/api/bili/status');
}

export function createBiliQr(): Promise<BiliQrCreateResponse> {
  return requestJson<BiliQrCreateResponse>('/api/bili/qr/create', { method: 'POST' });
}

export function pollBiliQr(qrcodeKey: string): Promise<BiliQrPollResponse> {
  return requestJson<BiliQrPollResponse>(
    `/api/bili/qr/poll?qrcodeKey=${encodeURIComponent(qrcodeKey)}`,
  );
}

export function logoutBili(): Promise<{ ok?: boolean }> {
  return requestJson<{ ok?: boolean }>('/api/bili/logout', { method: 'POST' });
}

export async function getBiliFolders(): Promise<BiliFolder[]> {
  const data = await requestJson<{ folders: BiliFolder[] }>('/api/bili/folders');
  return data.folders ?? [];
}

// ---- LLM ----

export function getLlmConfig(): Promise<LlmConfig> {
  return requestJson<LlmConfig>('/api/llm/config');
}

export function updateLlmConfig(patch: Partial<LlmConfig>): Promise<LlmConfig> {
  return requestJson<LlmConfig>('/api/llm/config', {
    method: 'PUT',
    body: JSON.stringify(patch),
  });
}

export function testLlmConfig(payload: LlmTestRequest): Promise<LlmTestResponse> {
  return requestJson<LlmTestResponse>('/api/llm/test', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

// ---- Transfer ----

export function streamMatchSongs(
  payload: MatchRequest,
  onEvent: (event: MatchSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPostSse<MatchSseEvent>('/api/transfer/match', payload, onEvent, signal);
}

export function researchSong(payload: ResearchSongRequest): Promise<ResearchSongResponse> {
  return requestJson<ResearchSongResponse>('/api/transfer/research-song', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function streamImportSongs(
  payload: ImportRequest,
  onEvent: (event: ImportSseEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  return streamPostSse<ImportSseEvent>('/api/transfer/import', payload, onEvent, signal);
}

export function extractErrorMessage(err: unknown, fallback = '操作失败，请稍后重试'): string {
  if (err instanceof Error && err.message) {
    return err.message;
  }
  if (typeof err === 'string' && err.trim()) {
    return err;
  }
  return fallback;
}
