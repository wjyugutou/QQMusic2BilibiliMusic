<script setup lang="ts">
import { computed } from 'vue';
import type {
  BiliFolder,
  ImportFolderInfo,
  ImportItemResult,
  ImportSummary,
} from '@shared/types';
import { biliTitleLength, truncateBiliTitle } from '@/composables/useTransferFlow';

const props = defineProps<{
  playlistName: string;
  selectedCount: number;
  biliFolders: BiliFolder[];
  loadingFolders: boolean;
  foldersError: string;
  importMode: 'create' | 'existing';
  folderTitle: string;
  folderIntro: string;
  folderIsPrivate: boolean;
  existingMediaId: number | null;
  importing: boolean;
  importProgress: { completed: number; total: number };
  importFolder: ImportFolderInfo | null;
  importResults: ImportItemResult[];
  importSummary: ImportSummary | null;
  importError: string;
  failedCount: number;
  isBiliLoggedIn: boolean;
}>();

const emit = defineEmits<{
  (e: 'update:importMode', value: 'create' | 'existing'): void;
  (e: 'update:folderTitle', value: string): void;
  (e: 'update:folderIntro', value: string): void;
  (e: 'update:folderIsPrivate', value: boolean): void;
  (e: 'update:existingMediaId', value: number | null): void;
  (e: 'refresh-folders'): void;
  (e: 'start-import'): void;
  (e: 'stop-import'): void;
  (e: 'retry-failed'): void;
  (e: 'back-compare'): void;
  (e: 'go-config'): void;
}>();

const titleLen = computed(() => biliTitleLength(props.folderTitle));
const isTitleTooLong = computed(() => titleLen.value > 20);

const progressPercent = computed(() => {
  if (props.importProgress.total <= 0) return 0;
  return Math.min(
    100,
    Math.round((props.importProgress.completed / props.importProgress.total) * 100),
  );
});

const canStartImport = computed(() => {
  if (props.importing || props.selectedCount === 0 || !props.isBiliLoggedIn) return false;
  if (props.importMode === 'create') {
    return Boolean(props.folderTitle.trim()) && !isTitleTooLong.value;
  }
  return props.existingMediaId != null;
});

function handleTruncateTitle(): void {
  emit('update:folderTitle', truncateBiliTitle(props.folderTitle, 20));
}

function handleSwitchMode(mode: 'create' | 'existing'): void {
  emit('update:importMode', mode);
  if (mode === 'existing' && props.biliFolders.length === 0 && !props.loadingFolders) {
    emit('refresh-folders');
  }
}

function itemStatusMeta(status: ImportItemResult['status']): { label: string; cls: string; icon: string } {
  if (status === 'added') {
    return {
      label: '已加入',
      cls: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35',
      icon: 'i-lucide-check-circle-2',
    };
  }
  if (status === 'already_exists') {
    return {
      label: '已存在',
      cls: 'bg-sky-500/15 text-sky-300 border-sky-500/35',
      icon: 'i-lucide-info',
    };
  }
  return {
    label: '失败',
    cls: 'bg-rose-500/15 text-rose-300 border-rose-500/35',
    icon: 'i-lucide-x-circle',
  };
}
</script>

<template>
  <div class="space-y-5">
    <!-- Bili Not Logged In Warning -->
    <div
      v-if="!isBiliLoggedIn"
      class="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-3 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2"
    >
      <div class="flex items-center gap-2">
        <span class="i-lucide-alert-triangle text-amber-400 text-base shrink-0" />
        <span>当前未登录 Bilibili 账号，请先返回第 1 步扫码登录后再创建或导入收藏夹。</span>
      </div>
      <button type="button" class="btn-secondary text-xs py-1" @click="emit('go-config')">
        前往第 1 步登录
      </button>
    </div>

    <!-- Target Folder Configuration Card -->
    <section class="glass-card p-6 space-y-5">
      <div class="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-800/80">
        <div class="flex items-center gap-3">
          <div
            class="w-10 h-10 rounded-xl bg-pink-500/15 border border-pink-500/35 flex items-center justify-center text-pink-400"
          >
            <span class="i-lucide-folder-plus text-xl" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-slate-100">配置目标 Bilibili 收藏夹</h2>
            <p class="text-xs text-slate-400 mt-0.5">
              即将导入来自 QQ 音乐歌单「{{ playlistName || '当前歌单' }}」的
              <span class="font-mono font-semibold text-pink-300">{{ selectedCount }}</span> 首曲目
            </p>
          </div>
        </div>

        <button
          type="button"
          class="btn-ghost text-xs"
          :disabled="importing"
          @click="emit('back-compare')"
        >
          <span class="i-lucide-arrow-left text-xs" />
          返回修改勾选曲目
        </button>
      </div>

      <!-- Mode Switcher Cards -->
      <div class="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        <button
          type="button"
          class="text-left rounded-xl p-4 border transition-all cursor-pointer flex items-start gap-3"
          :class="
            importMode === 'create'
              ? 'bg-pink-500/10 border-pink-500/55 shadow-sm shadow-pink-500/10'
              : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
          "
          :disabled="importing"
          @click="handleSwitchMode('create')"
        >
          <span
            class="mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0"
            :class="importMode === 'create' ? 'border-pink-400 bg-pink-500/20' : 'border-slate-600'"
          >
            <span v-if="importMode === 'create'" class="w-2 h-2 rounded-full bg-pink-400" />
          </span>
          <div>
            <div class="flex items-center gap-2">
              <span class="text-sm font-semibold text-slate-100">新建收藏夹</span>
              <span
                class="px-1.5 py-0.5 rounded text-[10px] font-medium bg-pink-500/20 text-pink-300 border border-pink-500/35"
              >
                推荐
              </span>
            </div>
            <p class="text-xs text-slate-400 mt-1">
              默认按当前 QQ 音乐歌单名称自动创建一个新的 B 站收藏夹并批量导入
            </p>
          </div>
        </button>

        <button
          type="button"
          class="text-left rounded-xl p-4 border transition-all cursor-pointer flex items-start gap-3"
          :class="
            importMode === 'existing'
              ? 'bg-pink-500/10 border-pink-500/55 shadow-sm shadow-pink-500/10'
              : 'bg-slate-950/50 border-slate-800 hover:border-slate-700'
          "
          :disabled="importing"
          @click="handleSwitchMode('existing')"
        >
          <span
            class="mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0"
            :class="importMode === 'existing' ? 'border-pink-400 bg-pink-500/20' : 'border-slate-600'"
          >
            <span v-if="importMode === 'existing'" class="w-2 h-2 rounded-full bg-pink-400" />
          </span>
          <div>
            <span class="text-sm font-semibold text-slate-100">导入到已有收藏夹</span>
            <p class="text-xs text-slate-400 mt-1">
              从您的 B 站账号中选择一个已创建的收藏夹，直接追加写入选中的视频
            </p>
          </div>
        </button>
      </div>

      <!-- Create Folder Form -->
      <div v-if="importMode === 'create'" class="space-y-4 pt-1">
        <div>
          <div class="flex items-center justify-between mb-1.5">
            <label class="text-xs font-medium text-slate-300">收藏夹名称</label>
            <span
              class="text-xs font-mono"
              :class="isTitleTooLong ? 'text-rose-400 font-semibold' : 'text-slate-400'"
            >
              {{ titleLen }} / 20
            </span>
          </div>
          <input
            :value="folderTitle"
            type="text"
            class="input-field"
            :class="{ 'border-rose-500/70 focus:border-rose-500': isTitleTooLong }"
            placeholder="请输入 B 站收藏夹名称（最多 20 字）"
            :disabled="importing"
            @input="emit('update:folderTitle', ($event.target as HTMLInputElement).value)"
          />
          <div
            v-if="isTitleTooLong"
            class="mt-2 rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2"
          >
            <span>B 站收藏夹名称限制最多 20 个字（当前 {{ titleLen }} 字），请缩短后创建。</span>
            <button
              type="button"
              class="btn-secondary text-xs py-1 px-2.5 border-rose-500/40 text-rose-200"
              @click="handleTruncateTitle"
            >
              一键截断至 20 字
            </button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div class="md:col-span-2">
            <label class="block text-xs font-medium text-slate-300 mb-1.5">收藏夹简介</label>
            <input
              :value="folderIntro"
              type="text"
              class="input-field"
              placeholder="例如：由 QQ 音乐歌单迁移"
              :disabled="importing"
              @input="emit('update:folderIntro', ($event.target as HTMLInputElement).value)"
            />
          </div>

          <div>
            <label class="block text-xs font-medium text-slate-300 mb-1.5">可见性</label>
            <div class="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-950/80 border border-slate-800">
              <button
                type="button"
                class="rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer"
                :class="
                  !folderIsPrivate
                    ? 'bg-emerald-500/18 text-emerald-300 border border-emerald-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                "
                :disabled="importing"
                @click="emit('update:folderIsPrivate', false)"
              >
                公开
              </button>
              <button
                type="button"
                class="rounded-lg py-1.5 text-xs font-medium transition-colors cursor-pointer"
                :class="
                  folderIsPrivate
                    ? 'bg-amber-500/18 text-amber-300 border border-amber-500/35'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                "
                :disabled="importing"
                @click="emit('update:folderIsPrivate', true)"
              >
                私密
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Existing Folder Picker -->
      <div v-else class="space-y-3 pt-1">
        <div class="flex items-center justify-between">
          <span class="text-xs font-medium text-slate-300">选择已有 Bilibili 收藏夹</span>
          <button
            type="button"
            class="btn-ghost text-xs py-1 px-2.5"
            :disabled="loadingFolders || importing"
            @click="emit('refresh-folders')"
          >
            <span
              class="i-lucide-refresh-cw text-xs"
              :class="{ 'animate-spin': loadingFolders }"
            />
            刷新列表
          </button>
        </div>

        <div
          v-if="loadingFolders"
          class="py-8 flex flex-col items-center gap-2 text-xs text-slate-400"
        >
          <span class="i-lucide-loader-2 animate-spin text-xl text-pink-400" />
          <span>正在加载您的 B 站收藏夹…</span>
        </div>

        <div
          v-else-if="foldersError"
          class="rounded-xl bg-rose-500/10 border border-rose-500/30 p-4 text-xs text-rose-200 flex items-center justify-between gap-3"
        >
          <span>{{ foldersError }}</span>
          <button type="button" class="btn-secondary text-xs py-1" @click="emit('refresh-folders')">
            重试
          </button>
        </div>

        <div
          v-else-if="biliFolders.length === 0"
          class="py-8 text-center text-xs text-slate-500 rounded-xl border border-dashed border-slate-800"
        >
          未获取到已有收藏夹，可点击右上角刷新或切换为「新建收藏夹」。
        </div>

        <div v-else class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-60 overflow-y-auto pr-1">
          <button
            v-for="folder in biliFolders"
            :key="folder.id"
            type="button"
            class="text-left rounded-xl p-3 border transition-all cursor-pointer flex items-center gap-2.5"
            :class="
              existingMediaId === folder.id
                ? 'bg-pink-500/12 border-pink-500/55'
                : 'bg-slate-950/55 border-slate-800 hover:border-slate-700'
            "
            :disabled="importing"
            @click="emit('update:existingMediaId', folder.id)"
          >
            <span
              class="w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0"
              :class="existingMediaId === folder.id ? 'border-pink-400 bg-pink-500/20' : 'border-slate-600'"
            >
              <span v-if="existingMediaId === folder.id" class="w-2 h-2 rounded-full bg-pink-400" />
            </span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-1.5">
                <p class="text-xs font-medium text-slate-100 truncate">{{ folder.title }}</p>
                <span
                  v-if="folder.isDefault"
                  class="px-1.5 py-0.5 rounded text-[10px] bg-slate-800 text-slate-300 shrink-0"
                >
                  默认
                </span>
                <span
                  v-if="folder.isPrivate"
                  class="px-1.5 py-0.5 rounded text-[10px] bg-amber-500/15 text-amber-300 shrink-0"
                >
                  私密
                </span>
              </div>
              <p class="text-[11px] text-slate-400 mt-0.5 font-mono">
                {{ folder.mediaCount }} 个内容
              </p>
            </div>
          </button>
        </div>
      </div>

      <!-- Primary Start Import Button -->
      <div class="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80">
        <p class="text-xs text-slate-400">
          为避免触发 B 站接口风控，服务端将按安全节流节奏逐首写入收藏夹并实时推送进度。
        </p>

        <div class="flex items-center gap-2.5">
          <button
            v-if="importing"
            type="button"
            class="btn-secondary text-xs text-rose-300 border-rose-500/35"
            @click="emit('stop-import')"
          >
            <span class="i-lucide-square text-xs" />
            停止导入
          </button>
          <button
            type="button"
            class="btn-base bg-gradient-to-r from-pink-500 to-indigo-500 hover:from-pink-400 hover:to-indigo-400 text-white px-5 py-2.5 text-sm font-semibold shadow-md shadow-pink-500/20"
            :disabled="!canStartImport"
            @click="emit('start-import')"
          >
            <span v-if="importing" class="i-lucide-loader-2 animate-spin text-base" />
            <span v-else class="i-lucide-rocket text-base" />
            {{
              importing
                ? '正在导入中…'
                : importMode === 'create'
                  ? '创建收藏夹并开始导入'
                  : '开始导入到所选收藏夹'
            }}
          </button>
        </div>
      </div>
    </section>

    <!-- Folder Ready Banner -->
    <section
      v-if="importFolder"
      class="glass-card p-5 border-emerald-500/35 bg-gradient-to-r from-emerald-500/10 via-slate-900/80 to-pink-500/10 flex flex-wrap items-center justify-between gap-4"
    >
      <div class="flex items-center gap-3.5">
        <div
          class="w-11 h-11 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300 shrink-0"
        >
          <span class="i-lucide-folder-check text-xl" />
        </div>
        <div>
          <p class="text-xs text-emerald-300 font-medium">
            {{ importFolder.created ? 'B 站收藏夹创建成功' : '目标 B 站收藏夹已就绪' }}
          </p>
          <h3 class="text-base font-semibold text-white mt-0.5">
            {{ importFolder.title }}
          </h3>
        </div>
      </div>

      <a
        :href="importFolder.url"
        target="_blank"
        rel="noopener noreferrer"
        class="btn-base bg-pink-500 hover:bg-pink-400 text-white px-4 py-2 text-xs font-semibold shadow-sm shadow-pink-500/25"
      >
        前往 B 站查看收藏夹
        <span class="i-lucide-external-link text-xs" />
      </a>
    </section>

    <!-- Import Error Banner -->
    <div
      v-if="importError"
      class="rounded-xl bg-rose-500/10 border border-rose-500/35 px-4 py-3 text-xs text-rose-200 flex items-center gap-2.5"
    >
      <span class="i-lucide-alert-circle text-rose-400 text-base shrink-0" />
      <span>{{ importError }}</span>
    </div>

    <!-- Live Progress & Item Results -->
    <section
      v-if="importing || importResults.length > 0"
      class="glass-card overflow-hidden"
    >
      <div class="p-5 border-b border-slate-800/80 space-y-3.5">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex items-center gap-2.5">
            <span
              v-if="importing"
              class="i-lucide-loader-2 animate-spin text-pink-400 text-lg"
            />
            <span v-else class="i-lucide-check-circle-2 text-emerald-400 text-lg" />
            <h3 class="text-sm font-semibold text-slate-100">
              {{ importing ? '正在逐首导入至 Bilibili 收藏夹' : '导入结果明细' }}
            </h3>
            <span class="font-mono text-xs text-slate-400">
              {{ importProgress.completed }} / {{ importProgress.total }} ({{ progressPercent }}%)
            </span>
          </div>

          <div v-if="importSummary" class="flex flex-wrap items-center gap-2 text-xs font-mono">
            <span class="px-2.5 py-1 rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-300">
              已加入 {{ importSummary.added }}
            </span>
            <span class="px-2.5 py-1 rounded-lg bg-sky-500/12 border border-sky-500/30 text-sky-300">
              已存在 {{ importSummary.alreadyExists }}
            </span>
            <span
              class="px-2.5 py-1 rounded-lg border"
              :class="
                importSummary.failed > 0
                  ? 'bg-rose-500/12 border-rose-500/30 text-rose-300'
                  : 'bg-slate-800 border-slate-700 text-slate-400'
              "
            >
              失败 {{ importSummary.failed }}
            </span>
          </div>
        </div>

        <div class="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
          <div
            class="h-full rounded-full bg-gradient-to-r from-pink-500 to-emerald-400 transition-all duration-300"
            :style="{ width: `${progressPercent}%` }"
          />
        </div>

        <!-- Retry Failed Banner -->
        <div
          v-if="!importing && failedCount > 0"
          class="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <p class="text-xs text-rose-200">
            有 <span class="font-mono font-semibold">{{ failedCount }}</span> 首曲目未能导入成功（可能因临时网络波动或接口限流），可直接一键重试失败项。
          </p>
          <button
            type="button"
            class="btn-base bg-rose-500 hover:bg-rose-400 text-white px-4 py-1.5 text-xs font-semibold"
            @click="emit('retry-failed')"
          >
            <span class="i-lucide-rotate-cw text-xs" />
            一键重试失败项（{{ failedCount }} 首）
          </button>
        </div>
      </div>

      <!-- Results Table -->
      <div class="overflow-x-auto max-h-[460px] overflow-y-auto">
        <table class="w-full text-left border-collapse min-w-[720px]">
          <thead
            class="sticky top-0 z-10 bg-slate-900/95 backdrop-blur border-b border-slate-800 text-[11px] text-slate-400 uppercase"
          >
            <tr>
              <th class="py-2.5 pl-5 pr-2 w-12 font-medium">#</th>
              <th class="py-2.5 px-3 w-[28%] font-medium">QQ 音乐歌曲</th>
              <th class="py-2.5 px-3 font-medium">B 站视频</th>
              <th class="py-2.5 px-3 w-28 font-medium">导入状态</th>
              <th class="py-2.5 pl-3 pr-5 w-52 font-medium">说明</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-800/65 text-xs">
            <tr
              v-for="(item, idx) in importResults"
              :key="`${item.songIndex}-${item.bvid}-${idx}`"
              class="hover:bg-slate-800/30"
            >
              <td class="py-3 pl-5 pr-2 font-mono text-slate-500">{{ idx + 1 }}</td>
              <td class="py-3 px-3 font-medium text-slate-200">{{ item.songName }}</td>
              <td class="py-3 px-3">
                <a
                  :href="`https://www.bilibili.com/video/${item.bvid}`"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="text-slate-200 hover:text-pink-300 transition-colors inline-flex items-center gap-1.5"
                >
                  <span class="font-mono text-[11px] text-pink-300">{{ item.bvid }}</span>
                  <span class="truncate max-w-xs">{{ item.videoTitle }}</span>
                  <span class="i-lucide-external-link text-[11px] opacity-60 shrink-0" />
                </a>
              </td>
              <td class="py-3 px-3">
                <span
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium border"
                  :class="itemStatusMeta(item.status).cls"
                >
                  <span :class="itemStatusMeta(item.status).icon" class="text-xs" />
                  {{ itemStatusMeta(item.status).label }}
                </span>
              </td>
              <td class="py-3 pl-3 pr-5 text-slate-400">{{ item.message }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </section>
  </div>
</template>
