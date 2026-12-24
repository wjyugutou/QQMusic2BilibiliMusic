<script setup lang="ts">
import { computed, ref } from 'vue';
import type { BiliVideoCandidate, LlmConfig, SongMatchResult } from '@shared/types';
import { formatCompactCount, formatDuration } from '@/composables/useTransferFlow';
import { extractErrorMessage } from '@/api/client';

const props = defineProps<{
  playlistName: string;
  matching: boolean;
  matchPhase: 'idle' | 'searching' | 'matching' | 'done' | 'aborted' | 'error';
  matchProgress: {
    completed: number;
    total: number;
    percent: number;
    message: string;
  };
  matchResults: SongMatchResult[];
  matchError: string;
  matchStats: {
    total: number;
    matched: number;
    unmatched: number;
    selectedCount: number;
    rate: number;
  };
  researchingSongIndex: number | null;
  llmConfig: LlmConfig;
  researchHandler: (
    songIndex: number,
    keyword: string,
    useLlm: boolean,
    llmConfig: LlmConfig,
  ) => Promise<SongMatchResult>;
}>();

const emit = defineEmits<{
  (e: 'rerun-match'): void;
  (e: 'stop-match'): void;
  (e: 'toggle-select', songIndex: number, value: boolean): void;
  (e: 'select-all'): void;
  (e: 'deselect-all'): void;
  (e: 'pick-candidate', songIndex: number, candidate: BiliVideoCandidate): void;
  (e: 'back-playlists'): void;
  (e: 'next-import'): void;
}>();

const filterMode = ref<'all' | 'matched' | 'unmatched'>('all');
const keyword = ref('');
const brokenThumbs = ref<Record<string, boolean>>({});

// Candidate Modal
const candidateModalSongIndex = ref<number | null>(null);
const candidateModalRow = computed(() =>
  candidateModalSongIndex.value == null
    ? null
    : (props.matchResults.find((r) => r.songIndex === candidateModalSongIndex.value) ?? null),
);

// Research Modal
const researchModalRow = ref<SongMatchResult | null>(null);
const researchKeyword = ref('');
const researchUseLlm = ref(true);
const researchError = ref('');

const filteredRows = computed(() => {
  const kw = keyword.value.trim().toLowerCase();
  return props.matchResults.filter((row) => {
    const isMatched = Boolean(row.matchedVideo);
    if (filterMode.value === 'matched' && !isMatched) return false;
    if (filterMode.value === 'unmatched' && isMatched) return false;
    if (!kw) return true;

    const songMatch =
      row.song.name.toLowerCase().includes(kw) ||
      (row.song.subtitle?.toLowerCase().includes(kw) ?? false) ||
      row.song.singers.some((s) => s.toLowerCase().includes(kw)) ||
      row.song.album.toLowerCase().includes(kw);

    const videoMatch = row.matchedVideo
      ? row.matchedVideo.title.toLowerCase().includes(kw) ||
        row.matchedVideo.author.toLowerCase().includes(kw) ||
        row.matchedVideo.bvid.toLowerCase().includes(kw)
      : false;

    return songMatch || videoMatch;
  });
});

const phaseLabel = computed(() => {
  if (props.matchPhase === 'searching') return '阶段 1 / 2 · 正在检索 B 站候选视频';
  if (props.matchPhase === 'matching') return '阶段 2 / 2 · 正在由大模型智能选曲';
  if (props.matchPhase === 'done') return '匹配完成';
  if (props.matchPhase === 'aborted') return '已停止匹配';
  if (props.matchPhase === 'error') return '匹配遇到错误';
  return '准备就绪';
});

function statusBadge(row: SongMatchResult): { label: string; cls: string } {
  if (row.status === 'matched' && row.matchedVideo) {
    return {
      label: '已匹配',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
    };
  }
  if (row.status === 'search_empty') {
    return {
      label: '未搜到',
      cls: 'bg-slate-700/60 text-slate-300 border-slate-600/70',
    };
  }
  if (row.status === 'error') {
    return {
      label: '错误',
      cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    };
  }
  return {
    label: '未命中',
    cls: 'bg-amber-500/15 text-amber-300 border-amber-500/35',
  };
}

function openCandidateModal(row: SongMatchResult): void {
  candidateModalSongIndex.value = row.songIndex;
}

function closeCandidateModal(): void {
  candidateModalSongIndex.value = null;
}

function handlePickCandidate(candidate: BiliVideoCandidate): void {
  if (candidateModalSongIndex.value == null) return;
  emit('pick-candidate', candidateModalSongIndex.value, candidate);
  closeCandidateModal();
}

function openResearchModal(row: SongMatchResult): void {
  researchModalRow.value = row;
  researchKeyword.value =
    row.query || [row.song.name, ...row.song.singers.slice(0, 2)].filter(Boolean).join(' ');
  researchUseLlm.value = true;
  researchError.value = '';
}

function closeResearchModal(): void {
  if (props.researchingSongIndex !== null) return;
  researchModalRow.value = null;
  researchError.value = '';
}

async function submitResearch(): Promise<void> {
  const row = researchModalRow.value;
  if (!row) return;
  const kw = researchKeyword.value.trim();
  if (!kw) {
    researchError.value = '请输入搜索关键词';
    return;
  }
  researchError.value = '';
  try {
    await props.researchHandler(row.songIndex, kw, researchUseLlm.value, props.llmConfig);
    researchModalRow.value = null;
  } catch (err) {
    researchError.value = extractErrorMessage(err, '重新搜索失败，请稍后重试');
  }
}

function markThumbBroken(bvid: string): void {
  brokenThumbs.value[bvid] = true;
}
</script>

<template>
  <div class="space-y-5">
    <!-- Real-time Progress Panel -->
    <section
      v-if="matching || matchError || matchPhase === 'aborted'"
      class="glass-card p-5 border"
      :class="
        matchError
          ? 'border-rose-500/40 bg-rose-950/20'
          : matching
            ? 'border-indigo-500/40'
            : 'border-amber-500/35'
      "
    >
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-3 min-w-0">
          <div
            class="w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border"
            :class="
              matchError
                ? 'bg-rose-500/15 border-rose-500/35 text-rose-400'
                : matching
                  ? 'bg-indigo-500/15 border-indigo-500/35 text-indigo-300'
                  : 'bg-amber-500/15 border-amber-500/35 text-amber-300'
            "
          >
            <span
              v-if="matching"
              class="text-xl"
              :class="
                matchPhase === 'searching'
                  ? 'i-lucide-search animate-pulse'
                  : 'i-lucide-sparkles animate-pulse'
              "
            />
            <span v-else-if="matchError" class="i-lucide-alert-circle text-xl" />
            <span v-else class="i-lucide-pause-circle text-xl" />
          </div>
          <div class="min-w-0">
            <div class="flex items-center gap-2 flex-wrap">
              <h3 class="text-sm font-semibold text-slate-100">{{ phaseLabel }}</h3>
              <span class="font-mono text-xs px-2 py-0.5 rounded bg-slate-800 text-indigo-300">
                {{ matchProgress.percent }}%
              </span>
              <span
                v-if="matchProgress.total > 0"
                class="font-mono text-xs text-slate-400"
              >
                ({{ matchProgress.completed }} / {{ matchProgress.total }})
              </span>
            </div>
            <p class="text-xs text-slate-300 mt-1 truncate">
              {{ matchError || matchProgress.message || '正在处理中…' }}
            </p>
          </div>
        </div>

        <div class="flex items-center gap-2 shrink-0">
          <button
            v-if="matching"
            type="button"
            class="btn-secondary text-xs text-rose-300 hover:text-rose-200 border-rose-500/35 hover:border-rose-400/50"
            @click="emit('stop-match')"
          >
            <span class="i-lucide-square text-xs" />
            停止匹配
          </button>
          <button
            v-else
            type="button"
            class="btn-primary text-xs"
            @click="emit('rerun-match')"
          >
            <span class="i-lucide-refresh-cw text-xs" />
            重新运行匹配
          </button>
        </div>
      </div>

      <!-- Progress Bar -->
      <div class="mt-4 h-2 w-full rounded-full bg-slate-800/90 overflow-hidden">
        <div
          class="h-full rounded-full transition-all duration-300 ease-out"
          :class="
            matchError
              ? 'bg-rose-500'
              : matchPhase === 'searching'
                ? 'bg-gradient-to-r from-emerald-400 to-indigo-400'
                : 'bg-gradient-to-r from-indigo-500 via-purple-400 to-pink-400'
          "
          :style="{ width: `${matchProgress.percent}%` }"
        />
      </div>
    </section>

    <!-- 4 Overview KPI Cards -->
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
      <div class="glass-card p-4">
        <p class="text-xs text-slate-400 flex items-center gap-1.5">
          <span class="i-lucide-list-music text-slate-400" />
          歌单总曲目
        </p>
        <p class="text-2xl font-bold font-mono text-slate-100 mt-1.5">
          {{ matchStats.total }}
        </p>
      </div>

      <div class="glass-card p-4 border-emerald-500/20">
        <p class="text-xs text-emerald-300/90 flex items-center gap-1.5">
          <span class="i-lucide-check-circle-2 text-emerald-400" />
          已匹配成功
        </p>
        <p class="text-2xl font-bold font-mono text-emerald-400 mt-1.5">
          {{ matchStats.matched }}
        </p>
      </div>

      <div class="glass-card p-4 border-amber-500/20">
        <p class="text-xs text-amber-300/90 flex items-center gap-1.5">
          <span class="i-lucide-help-circle text-amber-400" />
          未搜到 / 未匹配
        </p>
        <p class="text-2xl font-bold font-mono text-amber-300 mt-1.5">
          {{ matchStats.unmatched }}
        </p>
      </div>

      <div class="glass-card p-4 border-indigo-500/20">
        <p class="text-xs text-indigo-300/90 flex items-center gap-1.5">
          <span class="i-lucide-percent text-indigo-400" />
          匹配率
        </p>
        <p class="text-2xl font-bold font-mono text-indigo-300 mt-1.5">
          {{ matchStats.rate.toFixed(1) }}%
        </p>
      </div>
    </div>

    <!-- Main Comparison Card -->
    <section class="glass-card overflow-hidden">
      <!-- Toolbar -->
      <div
        class="p-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-3 bg-slate-900/45"
      >
        <div class="flex flex-wrap items-center gap-2.5">
          <!-- Filter Tabs -->
          <div class="inline-flex p-1 rounded-xl bg-slate-950/80 border border-slate-800">
            <button
              v-for="tab in [
                { key: 'all', label: '全部', count: matchResults.length },
                { key: 'matched', label: '已搜到', count: matchStats.matched },
                { key: 'unmatched', label: '未搜到', count: matchStats.unmatched },
              ] as const"
              :key="tab.key"
              type="button"
              class="px-3 py-1 rounded-lg text-xs font-medium transition-colors cursor-pointer"
              :class="
                filterMode === tab.key
                  ? 'bg-indigo-500/20 text-indigo-200 border border-indigo-500/35'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              "
              @click="filterMode = tab.key"
            >
              {{ tab.label }}
              <span class="font-mono text-[11px] opacity-80 ml-0.5">({{ tab.count }})</span>
            </button>
          </div>

          <!-- Search Box -->
          <div class="relative w-56 sm:w-64">
            <span
              class="i-lucide-search text-slate-500 text-xs absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              v-model="keyword"
              type="text"
              class="input-field pl-8 py-1.5 text-xs"
              placeholder="搜歌名、歌手、视频标题或 BV 号…"
            />
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button
            type="button"
            class="btn-ghost text-xs py-1.5"
            :disabled="matchStats.matched === 0"
            @click="emit('select-all')"
          >
            <span class="i-lucide-check-square text-xs text-emerald-400" />
            全选已匹配
          </button>
          <button
            type="button"
            class="btn-ghost text-xs py-1.5"
            :disabled="matchStats.selectedCount === 0"
            @click="emit('deselect-all')"
          >
            <span class="i-lucide-square text-xs" />
            取消全选
          </button>
          <button
            type="button"
            class="btn-secondary text-xs py-1.5"
            :disabled="matching"
            @click="emit('rerun-match')"
          >
            <span class="i-lucide-refresh-cw text-xs" :class="{ 'animate-spin': matching }" />
            重新运行匹配
          </button>
        </div>
      </div>

      <!-- Comparison Table -->
      <div class="overflow-x-auto">
        <div
          v-if="matchResults.length === 0 && matching"
          class="py-20 flex flex-col items-center gap-3 text-slate-400 text-xs"
        >
          <span class="i-lucide-loader-2 animate-spin text-2xl text-indigo-400" />
          <span>正在检索 B 站视频并等待首批评选结果返回…</span>
        </div>

        <div
          v-else-if="filteredRows.length === 0"
          class="py-16 flex flex-col items-center gap-2 text-slate-500 text-xs"
        >
          <span class="i-lucide-filter-x text-2xl" />
          <span>{{ matchResults.length === 0 ? '暂无匹配结果' : '当前筛选条件下暂无曲目' }}</span>
        </div>

        <table v-else class="w-full text-left border-collapse min-w-[960px]">
          <thead
            class="bg-slate-900/90 border-b border-slate-800 text-[11px] text-slate-400 uppercase"
          >
            <tr>
              <th class="py-3 pl-4 pr-2 w-10 text-center font-medium">选</th>
              <th class="py-3 px-3 w-[28%] font-medium">QQ 音乐原曲</th>
              <th class="py-3 px-3 w-36 font-medium">匹配状态</th>
              <th class="py-3 px-3 font-medium">B 站匹配结果</th>
              <th class="py-3 pl-2 pr-4 w-40 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/70 text-xs">
            <tr
              v-for="row in filteredRows"
              :key="row.songIndex"
              class="transition-colors hover:bg-slate-800/30"
              :class="{ 'bg-indigo-500/[0.03]': row.selected && row.matchedVideo }"
            >
              <!-- Checkbox -->
              <td class="py-3.5 pl-4 pr-2 text-center align-top">
                <input
                  type="checkbox"
                  :checked="row.selected && Boolean(row.matchedVideo)"
                  :disabled="!row.matchedVideo"
                  class="mt-1 h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500 cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                  @change="
                    emit(
                      'toggle-select',
                      row.songIndex,
                      ($event.target as HTMLInputElement).checked,
                    )
                  "
                />
              </td>

              <!-- QQ Song -->
              <td class="py-3.5 px-3 align-top">
                <div class="flex items-start gap-2.5">
                  <span class="font-mono text-[11px] text-slate-500 mt-0.5 w-6 shrink-0">
                    #{{ row.songIndex + 1 }}
                  </span>
                  <div class="min-w-0 space-y-1">
                    <div class="font-semibold text-slate-100 leading-snug break-words">
                      {{ row.song.name }}
                      <span
                        v-if="row.song.subtitle"
                        class="text-[11px] font-normal text-slate-400 ml-1"
                      >
                        ({{ row.song.subtitle }})
                      </span>
                    </div>
                    <div class="text-slate-300 truncate max-w-[260px]" :title="row.song.singers.join(' / ')">
                      {{ row.song.singers.join(' / ') || '未知歌手' }}
                    </div>
                    <div class="flex items-center gap-2 text-[11px] text-slate-500">
                      <span class="truncate max-w-[180px]" :title="row.song.album">
                        {{ row.song.album || '单曲' }}
                      </span>
                      <span>·</span>
                      <span class="font-mono shrink-0">{{ formatDuration(row.song.duration) }}</span>
                    </div>
                  </div>
                </div>
              </td>

              <!-- Match Status -->
              <td class="py-3.5 px-3 align-top">
                <span
                  class="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border"
                  :class="statusBadge(row).cls"
                >
                  {{ statusBadge(row).label }}
                </span>
                <p
                  v-if="row.reason"
                  class="text-[11px] text-slate-400 mt-1.5 leading-relaxed break-words max-w-[150px]"
                >
                  {{ row.reason }}
                </p>
              </td>

              <!-- Bilibili Result -->
              <td class="py-3.5 px-3 align-top">
                <div v-if="row.matchedVideo" class="flex items-start gap-3">
                  <a
                    :href="row.matchedVideo.url"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="relative w-28 h-16 rounded-lg overflow-hidden bg-slate-800 border border-slate-700/80 shrink-0 group block"
                  >
                    <img
                      v-if="row.matchedVideo.pic && !brokenThumbs[row.matchedVideo.bvid]"
                      :src="row.matchedVideo.pic"
                      :alt="row.matchedVideo.title"
                      referrerpolicy="no-referrer"
                      class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      @error="row.matchedVideo && markThumbBroken(row.matchedVideo.bvid)"
                    />
                    <div
                      v-else
                      class="w-full h-full flex items-center justify-center text-slate-500"
                    >
                      <span class="i-lucide-video text-lg" />
                    </div>
                    <span
                      v-if="row.matchedVideo.duration"
                      class="absolute bottom-1 right-1 px-1 py-0.5 rounded bg-black/75 text-[10px] font-mono text-white leading-none"
                    >
                      {{ row.matchedVideo.duration }}
                    </span>
                  </a>

                  <div class="min-w-0 flex-1 space-y-1.5">
                    <a
                      :href="row.matchedVideo.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="text-xs font-medium text-slate-100 hover:text-pink-300 transition-colors line-clamp-2 leading-snug inline-flex items-start gap-1"
                    >
                      <span>{{ row.matchedVideo.title }}</span>
                      <span class="i-lucide-external-link text-[11px] shrink-0 mt-0.5 opacity-60" />
                    </a>

                    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                      <span
                        class="font-mono px-1.5 py-0.5 rounded bg-slate-800/90 text-pink-300 border border-slate-700/70"
                      >
                        {{ row.matchedVideo.bvid }}
                      </span>
                      <span class="inline-flex items-center gap-1 truncate max-w-[140px]">
                        <span class="i-lucide-user text-[11px] text-slate-500" />
                        {{ row.matchedVideo.author || '未知 UP' }}
                      </span>
                    </div>

                    <div class="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px]">
                      <span class="inline-flex items-center gap-1 text-amber-300" title="收藏数">
                        <span class="i-lucide-star text-[11px]" />
                        收藏 {{ formatCompactCount(row.matchedVideo.favorites) }}
                      </span>
                      <span class="inline-flex items-center gap-1 text-pink-300/90" title="点赞数">
                        <span class="i-lucide-thumbs-up text-[11px]" />
                        点赞 {{ formatCompactCount(row.matchedVideo.like) }}
                      </span>
                      <span class="inline-flex items-center gap-1 text-slate-400" title="播放数">
                        <span class="i-lucide-play text-[11px]" />
                        播放 {{ formatCompactCount(row.matchedVideo.play) }}
                      </span>
                    </div>
                  </div>
                </div>

                <div v-else class="py-2 text-slate-500 italic">
                  暂未选中 B 站视频，可点击右侧「换候选」或「重搜」自定义关键词。
                </div>
              </td>

              <!-- Actions -->
              <td class="py-3.5 pl-2 pr-4 align-top text-right">
                <div class="inline-flex flex-col sm:flex-row items-end sm:items-center justify-end gap-1.5">
                  <button
                    type="button"
                    class="btn-secondary text-[11px] px-2.5 py-1.5"
                    :disabled="row.candidates.length === 0"
                    @click="openCandidateModal(row)"
                  >
                    <span class="i-lucide-replace text-xs text-indigo-300" />
                    换候选 ({{ row.candidates.length }})
                  </button>
                  <button
                    type="button"
                    class="btn-ghost text-[11px] px-2.5 py-1.5 border border-slate-800 hover:border-slate-700"
                    :disabled="researchingSongIndex === row.songIndex"
                    @click="openResearchModal(row)"
                  >
                    <span
                      v-if="researchingSongIndex === row.songIndex"
                      class="i-lucide-loader-2 animate-spin text-xs"
                    />
                    <span v-else class="i-lucide-search text-xs text-pink-300" />
                    重搜
                  </button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>

    <!-- Bottom Action Bar -->
    <div
      class="sticky bottom-3 z-20 glass-card px-5 py-3.5 border-indigo-500/30 shadow-xl shadow-black/40 flex flex-wrap items-center justify-between gap-4"
    >
      <div class="flex items-center gap-3 text-xs">
        <button
          type="button"
          class="btn-ghost text-xs px-2.5 py-1.5"
          :disabled="matching"
          @click="emit('back-playlists')"
        >
          <span class="i-lucide-arrow-left text-xs" />
          返回选歌单
        </button>
        <span class="text-slate-600">|</span>
        <p class="text-slate-300">
          歌单 <span class="font-medium text-white">「{{ playlistName }}」</span> · 已勾选
          <span class="font-mono font-semibold text-indigo-300">{{ matchStats.selectedCount }}</span>
          / {{ matchStats.matched }} 首已匹配曲目
        </p>
      </div>

      <button
        type="button"
        class="btn-primary px-5 py-2.5 text-sm shadow-md shadow-indigo-500/30"
        :disabled="matching || matchStats.selectedCount === 0"
        @click="emit('next-import')"
      >
        <span class="i-lucide-folder-plus text-base" />
        下一步：创建收藏夹并导入（已选 {{ matchStats.selectedCount }} 首）
      </button>
    </div>

    <!-- Candidate Picker Modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="candidateModalRow"
          class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          @click.self="closeCandidateModal"
        >
          <div
            class="modal-surface w-full max-w-3xl max-h-[85vh] flex flex-col rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden"
          >
            <div class="px-6 py-4 border-b border-slate-800 flex items-start justify-between gap-4">
              <div class="min-w-0">
                <h3 class="text-base font-semibold text-slate-100 flex items-center gap-2">
                  <span class="i-lucide-replace text-indigo-400" />
                  手动切换 B 站候选视频
                </h3>
                <p class="text-xs text-slate-400 mt-1 truncate">
                  目标歌曲：<span class="text-slate-200 font-medium">{{ candidateModalRow.song.name }}</span>
                  — {{ candidateModalRow.song.singers.join(' / ') }}
                  <span class="text-slate-500 ml-2">(共 {{ candidateModalRow.candidates.length }} 条候选)</span>
                </p>
              </div>
              <button
                type="button"
                class="btn-ghost p-1.5"
                aria-label="关闭"
                @click="closeCandidateModal"
              >
                <span class="i-lucide-x text-lg" />
              </button>
            </div>

            <div class="flex-1 overflow-y-auto p-4 space-y-2.5">
              <div
                v-for="cand in candidateModalRow.candidates"
                :key="cand.bvid"
                class="rounded-xl p-3 border transition-all flex flex-col sm:flex-row items-start sm:items-center gap-3.5 cursor-pointer"
                :class="
                  candidateModalRow.matchedVideo?.bvid === cand.bvid
                    ? 'bg-indigo-500/12 border-indigo-500/55'
                    : 'bg-slate-950/55 border-slate-800 hover:border-slate-700 hover:bg-slate-800/40'
                "
                @click="handlePickCandidate(cand)"
              >
                <div class="relative w-32 h-20 rounded-lg overflow-hidden bg-slate-800 shrink-0 border border-slate-700/70">
                  <img
                    v-if="cand.pic && !brokenThumbs[cand.bvid]"
                    :src="cand.pic"
                    :alt="cand.title"
                    referrerpolicy="no-referrer"
                    class="w-full h-full object-cover"
                    @error="markThumbBroken(cand.bvid)"
                  />
                  <div v-else class="w-full h-full flex items-center justify-center text-slate-500">
                    <span class="i-lucide-video text-xl" />
                  </div>
                  <span class="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-[10px] font-mono text-slate-200">
                    #{{ cand.rank }}
                  </span>
                  <span
                    v-if="cand.duration"
                    class="absolute bottom-1 right-1 px-1 rounded bg-black/75 text-[10px] font-mono text-white"
                  >
                    {{ cand.duration }}
                  </span>
                </div>

                <div class="min-w-0 flex-1 space-y-1.5">
                  <div class="flex items-start justify-between gap-2">
                    <p class="text-sm font-medium text-slate-100 leading-snug">
                      {{ cand.title }}
                    </p>
                    <a
                      :href="cand.url"
                      target="_blank"
                      rel="noopener noreferrer"
                      class="btn-ghost text-[11px] px-2 py-1 text-pink-300 shrink-0"
                      title="在 B 站新标签页打开"
                      @click.stop
                    >
                      <span class="i-lucide-external-link text-xs" />
                      试听
                    </a>
                  </div>

                  <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
                    <span class="font-mono text-pink-300">{{ cand.bvid }}</span>
                    <span>UP：{{ cand.author || '未知' }}</span>
                    <span class="text-amber-300">收藏 {{ formatCompactCount(cand.favorites) }}</span>
                    <span class="text-pink-300/90">点赞 {{ formatCompactCount(cand.like) }}</span>
                    <span>播放 {{ formatCompactCount(cand.play) }}</span>
                  </div>
                </div>

                <div class="shrink-0 self-end sm:self-center">
                  <span
                    v-if="candidateModalRow.matchedVideo?.bvid === cand.bvid"
                    class="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500/20 border border-indigo-400/40 text-xs font-medium text-indigo-200"
                  >
                    <span class="i-lucide-check text-xs" />
                    当前已选
                  </span>
                  <span
                    v-else
                    class="inline-flex items-center px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-xs text-slate-200"
                  >
                    选为当前
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </Transition>
    </Teleport>

    <!-- Custom Research Modal -->
    <Teleport to="body">
      <Transition name="modal">
        <div
          v-if="researchModalRow"
          class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
          @click.self="closeResearchModal"
        >
          <div
            class="modal-surface w-full max-w-lg rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl overflow-hidden"
          >
            <div class="px-6 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 class="text-base font-semibold text-slate-100 flex items-center gap-2">
                <span class="i-lucide-search text-pink-400" />
                自定义关键词重搜
              </h3>
              <button
                type="button"
                class="btn-ghost p-1.5"
                :disabled="researchingSongIndex !== null"
                @click="closeResearchModal"
              >
                <span class="i-lucide-x text-lg" />
              </button>
            </div>

            <form class="p-6 space-y-4" @submit.prevent="submitResearch">
              <div class="rounded-xl bg-slate-950/60 border border-slate-800 p-3 text-xs">
                <p class="text-slate-400">原曲目</p>
                <p class="text-sm font-medium text-slate-100 mt-0.5">
                  {{ researchModalRow.song.name }}
                </p>
                <p class="text-slate-400 mt-0.5">
                  {{ researchModalRow.song.singers.join(' / ') }}
                  <span v-if="researchModalRow.song.album"> · {{ researchModalRow.song.album }}</span>
                </p>
              </div>

              <div>
                <label class="block text-xs font-medium text-slate-300 mb-1.5">B 站搜索关键词</label>
                <input
                  v-model="researchKeyword"
                  type="text"
                  class="input-field"
                  placeholder="例如：歌名 歌手 无损 / Hi-Res / 现场版"
                  autofocus
                />
              </div>

              <label class="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
                <input
                  v-model="researchUseLlm"
                  type="checkbox"
                  class="h-4 w-4 rounded border-slate-600 bg-slate-900 accent-indigo-500"
                />
                <span>重搜后调用大模型从新候选中智能挑选最佳视频</span>
              </label>

              <div
                v-if="researchError"
                class="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2.5 text-xs text-rose-200"
              >
                {{ researchError }}
              </div>

              <div class="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  class="btn-secondary text-xs"
                  :disabled="researchingSongIndex !== null"
                  @click="closeResearchModal"
                >
                  取消
                </button>
                <button
                  type="submit"
                  class="btn-primary text-xs"
                  :disabled="researchingSongIndex !== null || !researchKeyword.trim()"
                >
                  <span
                    v-if="researchingSongIndex !== null"
                    class="i-lucide-loader-2 animate-spin text-xs"
                  />
                  <span v-else class="i-lucide-search text-xs" />
                  开始重搜
                </button>
              </div>
            </form>
          </div>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>
