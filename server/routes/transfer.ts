import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import type {
  BiliVideoCandidate,
  ImportFolderInfo,
  ImportItemResult,
  ImportRequest,
  ImportSseEvent,
  LlmConfig,
  MatchRequest,
  MatchSseEvent,
  QqSong,
  ResearchSongRequest,
  ResearchSongResponse,
  SongMatchResult,
} from '../../shared/types.js';
import {
  addVideoToFolder,
  createFavFolder,
  getBiliAuthStatus,
  getVideoInfoByBvid,
  listCreatedFolders,
  searchBiliVideos,
} from '../services/bilibili/index.js';
import { type MatchBatchItem, matchSongBatchWithLlm } from '../services/llm/matcher.js';
import { loadLlmConfig } from '../services/storage/store.js';

export const transferRoutes = new Hono();

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function mergeLlmConfig(saved: LlmConfig, override?: Partial<LlmConfig>): LlmConfig {
  if (!override) return saved;
  return {
    baseUrl:
      typeof override.baseUrl === 'string' && override.baseUrl.trim()
        ? override.baseUrl.trim()
        : saved.baseUrl,
    apiKey:
      typeof override.apiKey === 'string' && override.apiKey.trim()
        ? override.apiKey.trim()
        : saved.apiKey,
    model:
      typeof override.model === 'string' && override.model.trim()
        ? override.model.trim()
        : saved.model,
    systemPrompt:
      typeof override.systemPrompt === 'string' && override.systemPrompt.trim()
        ? override.systemPrompt
        : saved.systemPrompt,
    batchSize:
      override.batchSize !== undefined
        ? clampInt(override.batchSize, 1, 30, saved.batchSize)
        : saved.batchSize,
    candidateLimit:
      override.candidateLimit !== undefined
        ? clampInt(override.candidateLimit, 3, 20, saved.candidateLimit)
        : saved.candidateLimit,
    enrichLikes:
      override.enrichLikes !== undefined ? Boolean(override.enrichLikes) : saved.enrichLikes,
  };
}

function buildPrimarySearchQuery(song: QqSong): string {
  const singers = Array.isArray(song.singers) ? song.singers.slice(0, 2).join(' ') : '';
  return `${song.name} ${singers}`.trim();
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

transferRoutes.post('/match', async (c) => {
  let body: MatchRequest;
  try {
    body = (await c.req.json()) as MatchRequest;
  } catch {
    return c.json({ error: '请求体必须为合法的 JSON' }, 400);
  }

  c.header('Cache-Control', 'no-cache');
  c.header('X-Accel-Buffering', 'no');

  return streamSSE(c, async (stream) => {
    const emit = async (event: MatchSseEvent): Promise<void> => {
      if (stream.aborted) return;
      await stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event),
      });
    };

    try {
      const songs = Array.isArray(body.songs) ? body.songs : [];
      if (songs.length === 0) {
        await emit({ type: 'error', message: '请先选择包含歌曲的歌单' });
        return;
      }

      const savedConfig = await loadLlmConfig();
      const config = mergeLlmConfig(savedConfig, body.llmConfig);

      if (!config.apiKey.trim()) {
        await emit({ type: 'error', message: '请先配置大模型 API Key' });
        return;
      }

      // ---- Phase 1: Search Bilibili for each song ----
      await emit({
        type: 'phase',
        phase: 'searching',
        message: `正在搜索 B 站候选视频 (0/${songs.length})...`,
        completed: 0,
        total: songs.length,
      });

      interface SearchedEntry {
        songIndex: number;
        song: QqSong;
        query: string;
        candidates: BiliVideoCandidate[];
        searchError?: string;
      }

      const searchedEntries: SearchedEntry[] = [];

      for (let i = 0; i < songs.length; i += 1) {
        if (stream.aborted) return;

        if (i > 0) {
          const delayMs = i % 15 === 0 ? 900 : 350;
          await sleep(delayMs);
          if (stream.aborted) return;
        }

        const rawSong = songs[i];
        if (!rawSong) continue;
        const songIndex = typeof rawSong.index === 'number' ? rawSong.index : i;
        const song: QqSong = { ...rawSong, index: songIndex };

        const primaryQuery = buildPrimarySearchQuery(song);
        let usedQuery = primaryQuery;
        let candidates: BiliVideoCandidate[] = [];
        let searchError: string | undefined;

        try {
          candidates = await searchBiliVideos(primaryQuery, {
            limit: config.candidateLimit,
            enrichLikes: config.enrichLikes,
          });

          const fallbackQuery = song.name.trim();
          if (
            candidates.length === 0 &&
            song.singers.length > 0 &&
            fallbackQuery &&
            fallbackQuery !== primaryQuery
          ) {
            await sleep(300);
            if (stream.aborted) return;
            usedQuery = fallbackQuery;
            candidates = await searchBiliVideos(fallbackQuery, {
              limit: config.candidateLimit,
              enrichLikes: config.enrichLikes,
            });
          }
        } catch (err) {
          searchError = err instanceof Error ? err.message : 'B 站搜索失败';
        }

        searchedEntries.push({
          songIndex,
          song,
          query: usedQuery,
          candidates,
          searchError,
        });

        await emit({
          type: 'song_searched',
          songIndex,
          songName: song.name,
          candidateCount: candidates.length,
          completed: i + 1,
          total: songs.length,
          ...(searchError ? { error: searchError } : {}),
        });
      }

      if (stream.aborted) return;

      // ---- Phase 2: Match candidates in batches using LLM ----
      const finalResults: SongMatchResult[] = [];
      const matchableItems: MatchBatchItem[] = [];

      for (const entry of searchedEntries) {
        if (entry.searchError) {
          finalResults.push({
            songIndex: entry.songIndex,
            song: entry.song,
            query: entry.query,
            status: 'error',
            matchedVideo: null,
            candidates: [],
            reason: entry.searchError,
            selected: false,
          });
        } else if (entry.candidates.length === 0) {
          finalResults.push({
            songIndex: entry.songIndex,
            song: entry.song,
            query: entry.query,
            status: 'search_empty',
            matchedVideo: null,
            candidates: [],
            reason: 'B 站未搜到相关视频',
            selected: false,
          });
        } else {
          matchableItems.push({
            songIndex: entry.songIndex,
            song: entry.song,
            query: entry.query,
            candidates: entry.candidates,
          });
        }
      }

      const batches = chunkArray(matchableItems, config.batchSize);
      const totalBatches = batches.length;

      await emit({
        type: 'phase',
        phase: 'matching',
        message:
          totalBatches > 0
            ? `搜索完成，开始调用大模型分批选曲 (0/${totalBatches})...`
            : '所有歌曲均未搜到候选视频，跳过大模型选曲',
        completed: 0,
        total: totalBatches,
      });

      for (let batchIndex = 0; batchIndex < totalBatches; batchIndex += 1) {
        if (stream.aborted) return;

        const batch = batches[batchIndex];
        if (!batch) continue;

        await emit({
          type: 'phase',
          phase: 'matching',
          message: `正在调用大模型匹配第 ${batchIndex + 1}/${totalBatches} 批歌曲...`,
          completed: batchIndex,
          total: totalBatches,
        });

        const batchResults = await matchSongBatchWithLlm(batch, config);
        if (stream.aborted) return;

        finalResults.push(...batchResults);

        await emit({
          type: 'batch_matched',
          batchIndex,
          totalBatches,
          results: batchResults,
        });
      }

      if (stream.aborted) return;

      finalResults.sort((a, b) => a.songIndex - b.songIndex);
      const matched = finalResults.filter(
        (item) => item.status === 'matched' && item.matchedVideo !== null,
      ).length;

      await emit({
        type: 'complete',
        results: finalResults,
        summary: {
          total: finalResults.length,
          matched,
          unmatched: finalResults.length - matched,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '匹配过程中发生未知错误';
      await emit({ type: 'error', message });
    }
  });
});

transferRoutes.post('/research-song', async (c) => {
  try {
    const body = (await c.req.json()) as ResearchSongRequest;
    const keyword = typeof body.keyword === 'string' ? body.keyword.trim() : '';
    if (!body.song || !keyword) {
      return c.json({ error: '缺少歌曲信息或搜索关键词' }, 400);
    }

    const savedConfig = await loadLlmConfig();
    const config = mergeLlmConfig(savedConfig, body.llmConfig);

    const candidates = await searchBiliVideos(keyword, {
      limit: config.candidateLimit,
      enrichLikes: config.enrichLikes,
    });

    let result: SongMatchResult;
    if (candidates.length === 0) {
      result = {
        songIndex: body.song.index,
        song: body.song,
        query: keyword,
        status: 'search_empty',
        matchedVideo: null,
        candidates: [],
        reason: 'B 站未搜到相关视频',
        selected: false,
      };
    } else if (body.useLlm && config.apiKey.trim()) {
      const matchedList = await matchSongBatchWithLlm(
        [
          {
            songIndex: body.song.index,
            song: body.song,
            query: keyword,
            candidates,
          },
        ],
        config,
      );
      result = matchedList[0] ?? {
        songIndex: body.song.index,
        song: body.song,
        query: keyword,
        status: 'unmatched',
        matchedVideo: null,
        candidates,
        reason: '大模型未返回匹配结果',
        selected: false,
      };
    } else {
      const topCandidate = candidates[0] ?? null;
      result = {
        songIndex: body.song.index,
        song: body.song,
        query: keyword,
        status: topCandidate ? 'matched' : 'search_empty',
        matchedVideo: topCandidate,
        candidates,
        selected: Boolean(topCandidate),
      };
    }

    const response: ResearchSongResponse = { result };
    return c.json(response);
  } catch (err) {
    const message = err instanceof Error ? err.message : '单首重新搜索失败';
    return c.json({ error: message }, 500);
  }
});

transferRoutes.post('/import', async (c) => {
  let body: ImportRequest;
  try {
    body = (await c.req.json()) as ImportRequest;
  } catch {
    return c.json({ error: '请求体必须为合法的 JSON' }, 400);
  }

  c.header('Cache-Control', 'no-cache');
  c.header('X-Accel-Buffering', 'no');

  return streamSSE(c, async (stream) => {
    const emit = async (event: ImportSseEvent): Promise<void> => {
      if (stream.aborted) return;
      await stream.writeSSE({
        event: event.type,
        data: JSON.stringify(event),
      });
    };

    try {
      const items = Array.isArray(body.items) ? body.items : [];
      if (items.length === 0) {
        await emit({ type: 'error', message: '请至少选择一首已匹配的视频再导入收藏夹' });
        return;
      }

      const auth = await getBiliAuthStatus();
      if (!auth.loggedIn || !auth.profile) {
        await emit({ type: 'error', message: '请先扫码登录 B 站账号后再导入收藏夹' });
        return;
      }

      let folder: ImportFolderInfo;
      if (body.mode === 'create') {
        folder = await createFavFolder({
          title: body.folderTitle || 'QQ音乐歌单',
          intro: body.folderIntro,
          isPrivate: Boolean(body.isPrivate),
        });
      } else {
        const targetId = Number(body.existingMediaId);
        if (!Number.isFinite(targetId) || targetId <= 0) {
          await emit({ type: 'error', message: '请选择有效的目标收藏夹' });
          return;
        }
        const folders = await listCreatedFolders();
        const existing = folders.find((f) => f.id === targetId);
        if (!existing) {
          await emit({ type: 'error', message: '未找到所选收藏夹，请刷新收藏夹列表后重试' });
          return;
        }
        folder = {
          id: existing.id,
          title: existing.title,
          url: `https://space.bilibili.com/${auth.profile.mid}/favlist?fid=${existing.id}`,
          created: false,
        };
      }

      await emit({ type: 'folder_ready', folder });

      const results: ImportItemResult[] = [];

      for (let i = 0; i < items.length; i += 1) {
        if (stream.aborted) return;

        if (i > 0) {
          await sleep(550);
          if (stream.aborted) return;
        }

        const item = items[i];
        if (!item) continue;

        let resolvedAid =
          typeof item.aid === 'number' && Number.isFinite(item.aid) && item.aid > 0
            ? item.aid
            : 0;
        let itemResult: ImportItemResult;

        if (resolvedAid <= 0) {
          try {
            const info = await getVideoInfoByBvid(item.bvid);
            resolvedAid = info.aid;
          } catch (err) {
            const errMsg = err instanceof Error ? err.message : '无法解析视频 aid';
            itemResult = {
              songIndex: item.songIndex,
              songName: item.songName,
              bvid: item.bvid,
              videoTitle: item.videoTitle,
              status: 'failed',
              message: errMsg,
            };
            results.push(itemResult);
            await emit({
              type: 'item_progress',
              completed: i + 1,
              total: items.length,
              item: itemResult,
            });
            continue;
          }
        }

        const outcome = await addVideoToFolder(folder.id, resolvedAid);
        itemResult = {
          songIndex: item.songIndex,
          songName: item.songName,
          bvid: item.bvid,
          aid: resolvedAid,
          videoTitle: item.videoTitle,
          status: outcome.status,
          message: outcome.message,
        };

        results.push(itemResult);
        await emit({
          type: 'item_progress',
          completed: i + 1,
          total: items.length,
          item: itemResult,
        });
      }

      if (stream.aborted) return;

      const added = results.filter((r) => r.status === 'added').length;
      const alreadyExists = results.filter((r) => r.status === 'already_exists').length;
      const failed = results.filter((r) => r.status === 'failed').length;

      await emit({
        type: 'complete',
        folder,
        results,
        summary: {
          total: results.length,
          added,
          alreadyExists,
          failed,
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : '导入收藏夹过程中发生未知错误';
      await emit({ type: 'error', message });
    }
  });
});
