<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { QqPlaylist, QqSong } from '@shared/types';
import { formatDuration } from '@/composables/useTransferFlow';

const props = defineProps<{
  playlists: QqPlaylist[];
  loadingPlaylists: boolean;
  playlistsError: string;
  selectedPlaylist: QqPlaylist | null;
  songs: QqSong[];
  loadingSongs: boolean;
  songsError: string;
  isBiliLoggedIn: boolean;
  isLlmConfigured: boolean;
}>();

const emit = defineEmits<{
  (e: 'refresh-playlists'): void;
  (e: 'select-playlist', playlist: QqPlaylist): void;
  (e: 'start-match'): void;
  (e: 'go-config'): void;
}>();

const categoryFilter = ref<'all' | 'created' | 'favorited'>('all');
const playlistKeyword = ref('');
const songKeyword = ref('');
const brokenCovers = ref<Record<string, boolean>>({});

const counts = computed(() => {
  let created = 0;
  let favorited = 0;
  for (const p of props.playlists) {
    if (p.source === 'created') created += 1;
    else favorited += 1;
  }
  return {
    all: props.playlists.length,
    created,
    favorited,
  };
});

const filteredPlaylists = computed(() => {
  const kw = playlistKeyword.value.trim().toLowerCase();
  return props.playlists.filter((p) => {
    if (categoryFilter.value !== 'all' && p.source !== categoryFilter.value) {
      return false;
    }
    if (!kw) return true;
    return p.name.toLowerCase().includes(kw) || p.creator.toLowerCase().includes(kw);
  });
});

const filteredSongs = computed(() => {
  const kw = songKeyword.value.trim().toLowerCase();
  if (!kw) return props.songs;
  return props.songs.filter(
    (s) =>
      s.name.toLowerCase().includes(kw) ||
      (s.subtitle && s.subtitle.toLowerCase().includes(kw)) ||
      s.singers.some((singer) => singer.toLowerCase().includes(kw)) ||
      s.album.toLowerCase().includes(kw),
  );
});

const missingRequirements = computed(() => {
  const missing: string[] = [];
  if (!props.isBiliLoggedIn) missing.push('Bilibili 账号尚未登录');
  if (!props.isLlmConfigured) missing.push('大模型 API Key 尚未配置');
  return missing;
});

const canStartMatch = computed(
  () =>
    Boolean(props.selectedPlaylist) &&
    !props.loadingSongs &&
    props.songs.length > 0 &&
    missingRequirements.value.length === 0,
);

function markCoverBroken(id: string): void {
  brokenCovers.value[id] = true;
}

watch(
  () => props.selectedPlaylist?.id,
  () => {
    songKeyword.value = '';
  },
);
</script>

<template>
  <div class="space-y-5">
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
      <!-- Left Column: Playlist Selector (Single Select) -->
      <section class="lg:col-span-5 glass-card flex flex-col overflow-hidden">
        <div class="p-4 border-b border-slate-800/80 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="i-lucide-list-music text-emerald-400 text-lg" />
              <h2 class="text-sm font-semibold text-slate-100">我的 QQ 音乐歌单</h2>
              <span class="text-xs text-slate-500 font-mono">({{ playlists.length }})</span>
            </div>
            <button
              type="button"
              class="btn-ghost text-xs py-1 px-2.5"
              :disabled="loadingPlaylists"
              @click="emit('refresh-playlists')"
            >
              <span
                class="i-lucide-refresh-cw text-xs"
                :class="{ 'animate-spin': loadingPlaylists }"
              />
              刷新
            </button>
          </div>

          <!-- Category Filter Tabs -->
          <div class="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-950/75 border border-slate-800/80">
            <button
              v-for="tab in [
                { key: 'all', label: '全部', count: counts.all },
                { key: 'created', label: '自建歌单', count: counts.created },
                { key: 'favorited', label: '收藏歌单', count: counts.favorited },
              ] as const"
              :key="tab.key"
              type="button"
              class="rounded-lg py-1.5 px-2 text-xs font-medium transition-colors cursor-pointer"
              :class="
                categoryFilter === tab.key
                  ? 'bg-emerald-500/18 text-emerald-300 border border-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              "
              @click="categoryFilter = tab.key"
            >
              {{ tab.label }}
              <span class="text-[11px] opacity-75 ml-0.5">{{ tab.count }}</span>
            </button>
          </div>

          <!-- Keyword Filter -->
          <div class="relative">
            <span
              class="i-lucide-search text-slate-500 text-sm absolute left-3 top-1/2 -translate-y-1/2"
            />
            <input
              v-model="playlistKeyword"
              type="text"
              class="input-field pl-9 py-1.5 text-xs"
              placeholder="搜索歌单名称或创建者…"
            />
          </div>
        </div>

        <!-- Playlist List -->
        <div class="max-h-[540px] overflow-y-auto p-3 space-y-2">
          <!-- Loading -->
          <div
            v-if="loadingPlaylists && playlists.length === 0"
            class="py-12 flex flex-col items-center gap-2.5 text-slate-400 text-xs"
          >
            <span class="i-lucide-loader-2 animate-spin text-2xl text-emerald-400" />
            <span>正在拉取 QQ 音乐歌单…</span>
          </div>

          <!-- Error -->
          <div
            v-else-if="playlistsError"
            class="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-center space-y-2.5"
          >
            <p class="text-xs text-rose-200">{{ playlistsError }}</p>
            <button
              type="button"
              class="btn-secondary text-xs py-1.5"
              @click="emit('refresh-playlists')"
            >
              重试加载
            </button>
          </div>

          <!-- Empty -->
          <div
            v-else-if="filteredPlaylists.length === 0"
            class="py-12 flex flex-col items-center gap-2 text-slate-500 text-xs"
          >
            <span class="i-lucide-disc-3 text-2xl" />
            <span>{{ playlists.length === 0 ? '未找到歌单' : '没有符合筛选条件的歌单' }}</span>
          </div>

          <!-- Items -->
          <button
            v-for="item in filteredPlaylists"
            v-else
            :key="item.id"
            type="button"
            class="w-full text-left rounded-xl p-2.5 border transition-all duration-150 flex items-center gap-3 cursor-pointer"
            :class="
              selectedPlaylist?.id === item.id
                ? 'bg-emerald-500/10 border-emerald-500/55 shadow-sm shadow-emerald-500/10'
                : 'bg-slate-950/45 border-slate-800/80 hover:border-slate-700 hover:bg-slate-900/70'
            "
            @click="emit('select-playlist', item)"
          >
            <!-- Single-select Radio Dot -->
            <span
              class="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors"
              :class="
                selectedPlaylist?.id === item.id
                  ? 'border-emerald-400 bg-emerald-500/20'
                  : 'border-slate-600'
              "
            >
              <span
                v-if="selectedPlaylist?.id === item.id"
                class="w-2 h-2 rounded-full bg-emerald-400"
              />
            </span>

            <!-- Cover -->
            <div
              class="w-12 h-12 rounded-lg overflow-hidden bg-slate-800/90 border border-slate-700/60 shrink-0 flex items-center justify-center"
            >
              <img
                v-if="item.coverUrl && !brokenCovers[item.id]"
                :src="item.coverUrl"
                :alt="item.name"
                referrerpolicy="no-referrer"
                class="w-full h-full object-cover"
                @error="markCoverBroken(item.id)"
              />
              <span v-else class="i-lucide-music text-lg text-slate-500" />
            </div>

            <!-- Info -->
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5 min-w-0">
                <p class="text-sm font-medium text-slate-100 truncate">{{ item.name }}</p>
                <span
                  v-if="item.isLiked"
                  class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-rose-500/15 text-rose-300 border border-rose-500/30 shrink-0"
                >
                  我喜欢
                </span>
                <span
                  v-if="item.isPrivate"
                  class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-amber-500/15 text-amber-300 border border-amber-500/30 shrink-0"
                >
                  私密
                </span>
              </div>
              <div class="flex items-center justify-between gap-2 mt-1 text-[11px] text-slate-400">
                <span class="truncate">{{ item.creator || '未知创建者' }}</span>
                <span class="font-mono text-slate-300 shrink-0">{{ item.songCount }} 首</span>
              </div>
            </div>
          </button>
        </div>
      </section>

      <!-- Right Column: Selected Playlist Detail & Songs Preview -->
      <section class="lg:col-span-7 glass-card flex flex-col overflow-hidden min-h-[620px]">
        <!-- No Playlist Selected -->
        <div
          v-if="!selectedPlaylist"
          class="flex-1 flex flex-col items-center justify-center p-10 text-center"
        >
          <div
            class="w-16 h-16 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center text-emerald-400 mb-4"
          >
            <span class="i-lucide-mouse-pointer-click text-2xl" />
          </div>
          <h3 class="text-base font-semibold text-slate-200">请在左侧单选一个 QQ 音乐歌单</h3>
          <p class="text-xs text-slate-400 mt-1.5 max-w-sm leading-relaxed">
            选中后将自动加载该歌单的完整曲目列表供您预览，随后即可一键启动 B 站视频检索与大模型选曲。
          </p>
        </div>

        <!-- Playlist Selected -->
        <template v-else>
          <!-- Hero Header -->
          <div class="p-4 border-b border-slate-800/80 bg-slate-900/50">
            <div class="flex flex-wrap items-center justify-between gap-4">
              <div class="flex items-center gap-3.5 min-w-0">
                <div
                  class="w-14 h-14 rounded-xl overflow-hidden bg-slate-800 border border-slate-700/70 shrink-0 flex items-center justify-center"
                >
                  <img
                    v-if="selectedPlaylist.coverUrl && !brokenCovers[selectedPlaylist.id]"
                    :src="selectedPlaylist.coverUrl"
                    :alt="selectedPlaylist.name"
                    referrerpolicy="no-referrer"
                    class="w-full h-full object-cover"
                    @error="selectedPlaylist && markCoverBroken(selectedPlaylist.id)"
                  />
                  <span v-else class="i-lucide-music text-2xl text-slate-500" />
                </div>
                <div class="min-w-0">
                  <div class="flex items-center gap-2 flex-wrap">
                    <h3 class="text-base font-semibold text-slate-100 truncate">
                      {{ selectedPlaylist.name }}
                    </h3>
                    <span
                      class="px-2 py-0.5 rounded-full text-[11px] border"
                      :class="
                        selectedPlaylist.source === 'created'
                          ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                          : 'bg-sky-500/12 border-sky-500/30 text-sky-300'
                      "
                    >
                      {{ selectedPlaylist.source === 'created' ? '自建歌单' : '收藏歌单' }}
                    </span>
                  </div>
                  <p class="text-xs text-slate-400 mt-1">
                    创建者：{{ selectedPlaylist.creator || '未知' }} · 共
                    <span class="text-slate-200 font-semibold font-mono">
                      {{ loadingSongs ? selectedPlaylist.songCount : songs.length }}
                    </span>
                    首曲目
                  </p>
                </div>
              </div>

              <div class="relative w-full sm:w-52">
                <span
                  class="i-lucide-search text-slate-500 text-xs absolute left-3 top-1/2 -translate-y-1/2"
                />
                <input
                  v-model="songKeyword"
                  type="text"
                  class="input-field pl-8 py-1.5 text-xs"
                  placeholder="筛选歌曲 / 歌手 / 专辑…"
                />
              </div>
            </div>
          </div>

          <!-- Songs Table -->
          <div class="flex-1 max-h-[500px] overflow-y-auto">
            <div
              v-if="loadingSongs"
              class="py-16 flex flex-col items-center gap-3 text-slate-400 text-xs"
            >
              <span class="i-lucide-loader-2 animate-spin text-2xl text-emerald-400" />
              <span>正在加载歌单歌曲明细…</span>
            </div>

            <div
              v-else-if="songsError"
              class="m-4 rounded-xl bg-rose-500/10 border border-rose-500/30 p-5 text-center space-y-3"
            >
              <p class="text-xs text-rose-200">{{ songsError }}</p>
              <button
                type="button"
                class="btn-secondary text-xs py-1.5"
                @click="selectedPlaylist && emit('select-playlist', selectedPlaylist)"
              >
                重新加载歌曲
              </button>
            </div>

            <div
              v-else-if="filteredSongs.length === 0"
              class="py-16 flex flex-col items-center gap-2 text-slate-500 text-xs"
            >
              <span class="i-lucide-music-2 text-2xl" />
              <span>{{ songs.length === 0 ? '该歌单暂无歌曲' : '没有匹配的曲目' }}</span>
            </div>

            <table v-else class="w-full text-left border-collapse">
              <thead
                class="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-slate-800 text-[11px] text-slate-400 uppercase"
              >
                <tr>
                  <th class="py-2.5 pl-4 pr-2 w-12 font-medium">#</th>
                  <th class="py-2.5 px-2 font-medium">歌曲</th>
                  <th class="py-2.5 px-2 font-medium w-36">歌手</th>
                  <th class="py-2.5 px-2 font-medium hidden sm:table-cell w-36">专辑</th>
                  <th class="py-2.5 pl-2 pr-4 font-medium text-right w-16">时长</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-slate-800/60 text-xs">
                <tr
                  v-for="song in filteredSongs"
                  :key="`${song.index}-${song.mid || song.id}`"
                  class="hover:bg-slate-800/35 transition-colors"
                >
                  <td class="py-2.5 pl-4 pr-2 font-mono text-slate-500">
                    {{ song.index + 1 }}
                  </td>
                  <td class="py-2.5 px-2">
                    <div class="font-medium text-slate-100 leading-snug">{{ song.name }}</div>
                    <div v-if="song.subtitle" class="text-[11px] text-slate-500 mt-0.5 truncate max-w-xs">
                      {{ song.subtitle }}
                    </div>
                  </td>
                  <td class="py-2.5 px-2 text-slate-300 truncate max-w-[9rem]" :title="song.singers.join(' / ')">
                    {{ song.singers.join(' / ') || '-' }}
                  </td>
                  <td
                    class="py-2.5 px-2 text-slate-400 hidden sm:table-cell truncate max-w-[9rem]"
                    :title="song.album"
                  >
                    {{ song.album || '-' }}
                  </td>
                  <td class="py-2.5 pl-2 pr-4 font-mono text-slate-400 text-right">
                    {{ formatDuration(song.duration) }}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </section>
    </div>

    <!-- Bottom Action Bar -->
    <div class="glass-card px-5 py-4 flex flex-wrap items-center justify-between gap-4">
      <div class="space-y-1">
        <div
          v-if="missingRequirements.length > 0"
          class="flex flex-wrap items-center gap-2 text-xs text-amber-300"
        >
          <span class="i-lucide-alert-triangle text-sm shrink-0" />
          <span>开始选曲前还需完成：{{ missingRequirements.join('、') }}</span>
          <button
            type="button"
            class="underline underline-offset-2 text-indigo-300 hover:text-indigo-200 cursor-pointer font-medium"
            @click="emit('go-config')"
          >
            前往第 1 步配置 →
          </button>
        </div>
        <p v-else-if="selectedPlaylist" class="text-xs text-slate-300">
          已选歌单：<span class="font-semibold text-white">「{{ selectedPlaylist.name }}」</span>
          （共 <span class="font-mono text-emerald-300">{{ songs.length }}</span> 首歌曲）
        </p>
        <p v-else class="text-xs text-slate-400">
          请选择一个歌单后即可开始 B 站检索与大模型智能选曲。
        </p>
      </div>

      <button
        type="button"
        class="btn-primary px-5 py-2.5 text-sm shadow-md shadow-indigo-500/25"
        :disabled="!canStartMatch"
        @click="emit('start-match')"
      >
        <span class="i-lucide-sparkles text-base" />
        开始 B 站搜索与大模型选曲
      </button>
    </div>
  </div>
</template>
