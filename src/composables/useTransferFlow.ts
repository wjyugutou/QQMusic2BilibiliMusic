import { computed, ref } from 'vue';
import type {
  BiliFolder,
  BiliVideoCandidate,
  ImportFolderInfo,
  ImportItemResult,
  ImportRequest,
  ImportSseEvent,
  ImportSummary,
  ImportVideoItem,
  LlmConfig,
  MatchSseEvent,
  QqPlaylist,
  QqSong,
  SongMatchResult,
} from '@shared/types';
import {
  extractErrorMessage,
  getBiliFolders,
  getQqPlaylists,
  getQqPlaylistSongs,
  researchSong,
  streamImportSongs,
  streamMatchSongs,
} from '@/api/client';

export type WorkflowStep = 1 | 2 | 3 | 4;

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds < 0) return '--:--';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(2, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function formatCompactCount(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return '-';
  if (val >= 100_000_000) {
    return `${(val / 100_000_000).toFixed(val >= 1_000_000_000 ? 0 : 1)}亿`;
  }
  if (val >= 10_000) {
    return `${(val / 10_000).toFixed(val >= 1_000_000 ? 0 : 1)}万`;
  }
  return val.toLocaleString('zh-CN');
}

export function biliTitleLength(title: string): number {
  return Array.from(title).length;
}

export function truncateBiliTitle(title: string, maxLen = 20): string {
  return Array.from(title).slice(0, maxLen).join('');
}

export function useTransferFlow() {
  const currentStep = ref<WorkflowStep>(1);

  // ---- Step 2: QQ Playlists & Songs ----
  const playlists = ref<QqPlaylist[]>([]);
  const loadingPlaylists = ref(false);
  const playlistsError = ref('');
  const playlistsLoadedOnce = ref(false);

  const selectedPlaylistId = ref<string | null>(null);
  const selectedPlaylist = computed(
    () => playlists.value.find((p) => p.id === selectedPlaylistId.value) ?? null,
  );

  const songs = ref<QqSong[]>([]);
  const loadingSongs = ref(false);
  const songsError = ref('');
  let songsRequestSeq = 0;

  // ---- Step 3: Bili Search + AI Match ----
  const matching = ref(false);
  const matchPhase = ref<'idle' | 'searching' | 'matching' | 'done' | 'aborted' | 'error'>('idle');
  const matchProgress = ref({
    completed: 0,
    total: 0,
    percent: 0,
    message: '',
  });
  const matchResults = ref<SongMatchResult[]>([]);
  const matchError = ref('');
  const researchingSongIndex = ref<number | null>(null);
  let matchAbortController: AbortController | null = null;

  // ---- Step 4: Bili Folders & Import ----
  const biliFolders = ref<BiliFolder[]>([]);
  const loadingFolders = ref(false);
  const foldersError = ref('');

  const importMode = ref<'create' | 'existing'>('create');
  const folderTitle = ref('');
  const folderIntro = ref('');
  const folderIsPrivate = ref(false);
  const existingMediaId = ref<number | null>(null);

  const importing = ref(false);
  const importProgress = ref({ completed: 0, total: 0 });
  const importFolder = ref<ImportFolderInfo | null>(null);
  const importResults = ref<ImportItemResult[]>([]);
  const importSummary = ref<ImportSummary | null>(null);
  const importError = ref('');
  let importAbortController: AbortController | null = null;

  // ---- Computed stats ----
  const matchStats = computed(() => {
    const total = matchResults.value.length || songs.value.length;
    const matched = matchResults.value.filter((r) => Boolean(r.matchedVideo)).length;
    const unmatched = Math.max(0, matchResults.value.length - matched);
    const selectedCount = matchResults.value.filter((r) => r.selected && Boolean(r.matchedVideo)).length;
    const rate = total > 0 ? (matched / total) * 100 : 0;
    return { total, matched, unmatched, selectedCount, rate };
  });

  const selectedImportItems = computed<ImportVideoItem[]>(() =>
    matchResults.value
      .filter((r) => r.selected && r.matchedVideo)
      .map((r) => ({
        songIndex: r.songIndex,
        songName: r.song.name,
        singers: r.song.singers,
        bvid: r.matchedVideo!.bvid,
        aid: r.matchedVideo!.aid,
        videoTitle: r.matchedVideo!.title,
      })),
  );

  const failedImportItems = computed(() =>
    importResults.value.filter((item) => item.status === 'failed'),
  );

  // ---- Step 2 Actions ----
  async function loadPlaylists(force = false): Promise<void> {
    if (loadingPlaylists.value) return;
    if (playlistsLoadedOnce.value && !force && playlists.value.length > 0) return;

    loadingPlaylists.value = true;
    playlistsError.value = '';
    try {
      playlists.value = await getQqPlaylists();
      playlistsLoadedOnce.value = true;
      if (
        selectedPlaylistId.value &&
        !playlists.value.some((p) => p.id === selectedPlaylistId.value)
      ) {
        selectedPlaylistId.value = null;
        songs.value = [];
      }
    } catch (err) {
      playlistsError.value = extractErrorMessage(err, '获取 QQ 音乐歌单失败');
    } finally {
      loadingPlaylists.value = false;
    }
  }

  function resetMatchAndImport(): void {
    stopMatch();
    stopImport();
    matchPhase.value = 'idle';
    matchProgress.value = { completed: 0, total: 0, percent: 0, message: '' };
    matchResults.value = [];
    matchError.value = '';

    importFolder.value = null;
    importResults.value = [];
    importSummary.value = null;
    importError.value = '';
    importProgress.value = { completed: 0, total: 0 };
  }

  async function selectPlaylist(playlist: QqPlaylist): Promise<void> {
    const isChanged = selectedPlaylistId.value !== playlist.id;
    selectedPlaylistId.value = playlist.id;
    if (isChanged) {
      resetMatchAndImport();
    }

    const seq = ++songsRequestSeq;
    loadingSongs.value = true;
    songsError.value = '';
    try {
      const res = await getQqPlaylistSongs(playlist);
      if (seq !== songsRequestSeq) return;
      songs.value = res.songs ?? [];
    } catch (err) {
      if (seq !== songsRequestSeq) return;
      songs.value = [];
      songsError.value = extractErrorMessage(err, '加载歌单歌曲失败');
    } finally {
      if (seq === songsRequestSeq) {
        loadingSongs.value = false;
      }
    }
  }

  function resetOnQqLogout(): void {
    playlists.value = [];
    playlistsLoadedOnce.value = false;
    playlistsError.value = '';
    selectedPlaylistId.value = null;
    songs.value = [];
    songsError.value = '';
    resetMatchAndImport();
    if (currentStep.value > 1) {
      currentStep.value = 1;
    }
  }

  function resetOnBiliLogout(): void {
    biliFolders.value = [];
    foldersError.value = '';
    existingMediaId.value = null;
  }

  // ---- Step 3 Actions ----
  function upsertMatchResults(incoming: SongMatchResult[]): void {
    const map = new Map<number, SongMatchResult>();
    for (const item of matchResults.value) {
      map.set(item.songIndex, item);
    }
    for (const item of incoming) {
      map.set(item.songIndex, {
        ...item,
        selected: Boolean(item.matchedVideo) ? item.selected : false,
      });
    }
    matchResults.value = Array.from(map.values()).sort((a, b) => a.songIndex - b.songIndex);
  }

  function handleMatchEvent(event: MatchSseEvent): void {
    switch (event.type) {
      case 'phase': {
        matchPhase.value = event.phase;
        const ratio = event.total > 0 ? event.completed / event.total : 0;
        const percent =
          event.phase === 'searching'
            ? Math.round(ratio * 55)
            : Math.round(55 + ratio * 45);
        matchProgress.value = {
          completed: event.completed,
          total: event.total,
          percent: Math.min(99, Math.max(0, percent)),
          message: event.message,
        };
        break;
      }
      case 'song_searched': {
        const ratio = event.total > 0 ? event.completed / event.total : 0;
        matchPhase.value = 'searching';
        matchProgress.value = {
          completed: event.completed,
          total: event.total,
          percent: Math.min(55, Math.round(ratio * 55)),
          message: event.error
            ? `搜索「${event.songName}」遇到问题：${event.error}`
            : `已检索「${event.songName}」· 找到 ${event.candidateCount} 条 B 站候选`,
        };
        break;
      }
      case 'batch_matched': {
        matchPhase.value = 'matching';
        upsertMatchResults(event.results);
        const ratio = event.totalBatches > 0 ? event.batchIndex / event.totalBatches : 0;
        matchProgress.value = {
          completed: event.batchIndex,
          total: event.totalBatches,
          percent: Math.min(99, Math.round(55 + ratio * 45)),
          message: `大模型已完成第 ${event.batchIndex} / ${event.totalBatches} 批选曲`,
        };
        break;
      }
      case 'complete': {
        matchResults.value = [...event.results]
          .map((item) => ({
            ...item,
            selected: Boolean(item.matchedVideo) ? item.selected : false,
          }))
          .sort((a, b) => a.songIndex - b.songIndex);
        matchPhase.value = 'done';
        matchProgress.value = {
          completed: event.summary.total,
          total: event.summary.total,
          percent: 100,
          message: `匹配完成：成功 ${event.summary.matched} / ${event.summary.total} 首`,
        };
        break;
      }
      case 'error': {
        matchPhase.value = 'error';
        matchError.value = event.message || '匹配过程中发生错误';
        break;
      }
    }
  }

  async function startMatch(llmConfig: LlmConfig): Promise<void> {
    if (songs.value.length === 0) return;

    stopMatch();
    matchAbortController = new AbortController();
    matching.value = true;
    matchError.value = '';
    matchResults.value = [];
    matchPhase.value = 'searching';
    matchProgress.value = {
      completed: 0,
      total: songs.value.length,
      percent: 2,
      message: '正在初始化 B 站检索与大模型选曲任务…',
    };

    try {
      await streamMatchSongs(
        {
          songs: songs.value,
          llmConfig,
        },
        handleMatchEvent,
        matchAbortController.signal,
      );
      const currentPhase: string = matchPhase.value;
      if (currentPhase !== 'error' && currentPhase !== 'aborted') {
        matchPhase.value = 'done';
        matchProgress.value.percent = 100;
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        matchPhase.value = 'aborted';
        matchProgress.value.message = '已手动停止匹配，保留当前已返回结果';
      } else {
        matchPhase.value = 'error';
        matchError.value = extractErrorMessage(err, '匹配流连接异常');
      }
    } finally {
      matching.value = false;
      matchAbortController = null;
    }
  }

  function stopMatch(): void {
    if (matchAbortController) {
      matchAbortController.abort();
      matchAbortController = null;
    }
  }

  function toggleSongSelection(songIndex: number, nextValue?: boolean): void {
    const idx = matchResults.value.findIndex((r) => r.songIndex === songIndex);
    if (idx === -1) return;
    const item = matchResults.value[idx];
    if (!item || !item.matchedVideo) return;
    item.selected = nextValue ?? !item.selected;
  }

  function selectAllMatched(): void {
    for (const item of matchResults.value) {
      if (item.matchedVideo) {
        item.selected = true;
      }
    }
  }

  function deselectAllMatched(): void {
    for (const item of matchResults.value) {
      item.selected = false;
    }
  }

  function pickCandidateForSong(songIndex: number, candidate: BiliVideoCandidate): void {
    const idx = matchResults.value.findIndex((r) => r.songIndex === songIndex);
    if (idx === -1) return;
    const current = matchResults.value[idx];
    if (!current) return;
    matchResults.value[idx] = {
      ...current,
      status: 'matched',
      matchedVideo: candidate,
      selected: true,
      reason: '已手动切换候选视频',
    };
  }

  async function researchSingleSong(
    songIndex: number,
    keyword: string,
    useLlm: boolean,
    llmConfig: LlmConfig,
  ): Promise<SongMatchResult> {
    const idx = matchResults.value.findIndex((r) => r.songIndex === songIndex);
    if (idx === -1) {
      throw new Error('未找到对应的歌曲记录');
    }
    const current = matchResults.value[idx]!;
    researchingSongIndex.value = songIndex;
    try {
      const res = await researchSong({
        song: current.song,
        keyword: keyword.trim(),
        useLlm,
        llmConfig,
      });
      const updated: SongMatchResult = {
        ...res.result,
        selected: Boolean(res.result.matchedVideo) ? res.result.selected : false,
      };
      matchResults.value[idx] = updated;
      return updated;
    } finally {
      researchingSongIndex.value = null;
    }
  }

  // ---- Step 4 Actions ----
  function prepareImportDefaults(): void {
    const name = selectedPlaylist.value?.name?.trim() || 'QQ音乐歌单';
    if (!folderTitle.value.trim()) {
      folderTitle.value = name;
    }
    if (!folderIntro.value.trim()) {
      folderIntro.value = `由 QQ 音乐歌单「${name}」迁移`;
    }
  }

  function syncImportDefaultsToPlaylist(): void {
    const name = selectedPlaylist.value?.name?.trim() || 'QQ音乐歌单';
    folderTitle.value = name;
    folderIntro.value = `由 QQ 音乐歌单「${name}」迁移`;
  }

  async function loadBiliFolders(): Promise<void> {
    loadingFolders.value = true;
    foldersError.value = '';
    try {
      biliFolders.value = await getBiliFolders();
      if (
        existingMediaId.value == null &&
        biliFolders.value.length > 0 &&
        biliFolders.value[0]
      ) {
        existingMediaId.value = biliFolders.value[0].id;
      }
    } catch (err) {
      foldersError.value = extractErrorMessage(err, '获取 Bilibili 收藏夹列表失败');
    } finally {
      loadingFolders.value = false;
    }
  }

  function recomputeImportSummary(): void {
    const results = importResults.value;
    let added = 0;
    let alreadyExists = 0;
    let failed = 0;
    for (const r of results) {
      if (r.status === 'added') added += 1;
      else if (r.status === 'already_exists') alreadyExists += 1;
      else failed += 1;
    }
    importSummary.value = {
      total: results.length,
      added,
      alreadyExists,
      failed,
    };
  }

  async function startImport(): Promise<void> {
    const items = selectedImportItems.value;
    if (items.length === 0) return;

    if (importMode.value === 'create') {
      const trimmedTitle = folderTitle.value.trim();
      if (!trimmedTitle) {
        importError.value = '请输入新建收藏夹名称';
        return;
      }
      if (biliTitleLength(trimmedTitle) > 20) {
        importError.value = 'B 站收藏夹名称最多 20 个字，请先缩短或点击一键截断';
        return;
      }
    } else if (existingMediaId.value == null) {
      importError.value = '请选择一个已有收藏夹';
      return;
    }

    stopImport();
    importAbortController = new AbortController();
    importing.value = true;
    importError.value = '';
    importFolder.value = null;
    importResults.value = [];
    importSummary.value = null;
    importProgress.value = { completed: 0, total: items.length };

    const payload: ImportRequest =
      importMode.value === 'create'
        ? {
            mode: 'create',
            folderTitle: folderTitle.value.trim(),
            folderIntro: folderIntro.value.trim(),
            isPrivate: folderIsPrivate.value,
            items,
          }
        : {
            mode: 'existing',
            existingMediaId: existingMediaId.value!,
            items,
          };

    try {
      await streamImportSongs(
        payload,
        (event: ImportSseEvent) => {
          switch (event.type) {
            case 'folder_ready':
              importFolder.value = event.folder;
              break;
            case 'item_progress':
              importProgress.value = { completed: event.completed, total: event.total };
              importResults.value = [...importResults.value, event.item];
              recomputeImportSummary();
              break;
            case 'complete':
              importFolder.value = event.folder;
              importResults.value = event.results;
              importSummary.value = event.summary;
              importProgress.value = {
                completed: event.summary.total,
                total: event.summary.total,
              };
              break;
            case 'error':
              importError.value = event.message || '导入过程中发生错误';
              break;
          }
        },
        importAbortController.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        importError.value = '已手动停止导入';
      } else {
        importError.value = extractErrorMessage(err, '导入流连接异常');
      }
    } finally {
      importing.value = false;
      importAbortController = null;
    }
  }

  async function retryFailedImports(): Promise<void> {
    const failed = failedImportItems.value;
    const targetMediaId = importFolder.value?.id ?? existingMediaId.value;
    if (failed.length === 0 || targetMediaId == null) return;

    const retryItems: ImportVideoItem[] = failed.map((item) => {
      const match = matchResults.value.find((m) => m.songIndex === item.songIndex);
      return {
        songIndex: item.songIndex,
        songName: item.songName,
        singers: match?.song.singers ?? [],
        bvid: item.bvid,
        aid: item.aid,
        videoTitle: item.videoTitle,
      };
    });

    stopImport();
    importAbortController = new AbortController();
    importing.value = true;
    importError.value = '';
    importProgress.value = { completed: 0, total: retryItems.length };

    try {
      await streamImportSongs(
        {
          mode: 'existing',
          existingMediaId: targetMediaId,
          items: retryItems,
        },
        (event: ImportSseEvent) => {
          switch (event.type) {
            case 'folder_ready':
              if (!importFolder.value) {
                importFolder.value = event.folder;
              }
              break;
            case 'item_progress': {
              importProgress.value = { completed: event.completed, total: event.total };
              const idx = importResults.value.findIndex(
                (r) => r.songIndex === event.item.songIndex && r.bvid === event.item.bvid,
              );
              if (idx !== -1) {
                importResults.value[idx] = event.item;
              } else {
                importResults.value.push(event.item);
              }
              recomputeImportSummary();
              break;
            }
            case 'complete': {
              for (const updated of event.results) {
                const idx = importResults.value.findIndex(
                  (r) => r.songIndex === updated.songIndex && r.bvid === updated.bvid,
                );
                if (idx !== -1) {
                  importResults.value[idx] = updated;
                }
              }
              recomputeImportSummary();
              importProgress.value = {
                completed: retryItems.length,
                total: retryItems.length,
              };
              break;
            }
            case 'error':
              importError.value = event.message || '重试导入失败';
              break;
          }
        },
        importAbortController.signal,
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        importError.value = '已手动停止重试';
      } else {
        importError.value = extractErrorMessage(err, '重试导入异常');
      }
    } finally {
      importing.value = false;
      importAbortController = null;
    }
  }

  function stopImport(): void {
    if (importAbortController) {
      importAbortController.abort();
      importAbortController = null;
    }
  }

  return {
    currentStep,
    // Step 2
    playlists,
    loadingPlaylists,
    playlistsError,
    selectedPlaylistId,
    selectedPlaylist,
    songs,
    loadingSongs,
    songsError,
    loadPlaylists,
    selectPlaylist,
    resetOnQqLogout,
    resetOnBiliLogout,
    // Step 3
    matching,
    matchPhase,
    matchProgress,
    matchResults,
    matchError,
    matchStats,
    selectedImportItems,
    researchingSongIndex,
    startMatch,
    stopMatch,
    toggleSongSelection,
    selectAllMatched,
    deselectAllMatched,
    pickCandidateForSong,
    researchSingleSong,
    // Step 4
    biliFolders,
    loadingFolders,
    foldersError,
    importMode,
    folderTitle,
    folderIntro,
    folderIsPrivate,
    existingMediaId,
    importing,
    importProgress,
    importFolder,
    importResults,
    importSummary,
    importError,
    failedImportItems,
    prepareImportDefaults,
    syncImportDefaultsToPlaylist,
    loadBiliFolders,
    startImport,
    retryFailedImports,
    stopImport,
  };
}
