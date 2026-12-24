<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useAuthAndConfig } from '@/composables/useAuthAndConfig';
import { useTransferFlow, type WorkflowStep } from '@/composables/useTransferFlow';
import QrLoginModal, { type QrLoginSuccessPayload } from '@/components/QrLoginModal.vue';
import AccountConfigPanel from '@/components/AccountConfigPanel.vue';
import PlaylistSelector from '@/components/PlaylistSelector.vue';
import MatchComparisonPanel from '@/components/MatchComparisonPanel.vue';
import FavImportPanel from '@/components/FavImportPanel.vue';

const auth = useAuthAndConfig();
const flow = useTransferFlow();

const qrModal = ref<{ open: boolean; platform: 'qq' | 'bili' }>({
  open: false,
  platform: 'qq',
});

const stepHint = ref('');
let stepHintTimer: ReturnType<typeof setTimeout> | null = null;

function showStepHint(msg: string): void {
  stepHint.value = msg;
  if (stepHintTimer) clearTimeout(stepHintTimer);
  stepHintTimer = setTimeout(() => {
    stepHint.value = '';
  }, 3200);
}

const steps = computed(() => [
  {
    id: 1 as WorkflowStep,
    title: '账号与模型配置',
    subtitle: auth.isAllReady.value ? '全部就绪' : '扫码登录与 AI 设置',
    completed: auth.isAllReady.value,
    icon: 'i-lucide-sliders-horizontal',
  },
  {
    id: 2 as WorkflowStep,
    title: '选择 QQ 音乐歌单',
    subtitle: flow.selectedPlaylist.value
      ? `${flow.selectedPlaylist.value.name}`
      : '单选要迁移的歌单',
    completed: Boolean(flow.selectedPlaylist.value && flow.songs.value.length > 0),
    icon: 'i-lucide-list-music',
  },
  {
    id: 3 as WorkflowStep,
    title: 'B 站搜索与 AI 选曲对比',
    subtitle:
      flow.matchResults.value.length > 0
        ? `已匹配 ${flow.matchStats.value.matched}/${flow.matchStats.value.total}`
        : '智能选曲与手动微调',
    completed: flow.matchStats.value.selectedCount > 0 && !flow.matching.value,
    icon: 'i-lucide-sparkles',
  },
  {
    id: 4 as WorkflowStep,
    title: '创建收藏夹并导入',
    subtitle: flow.importSummary.value
      ? `成功 ${flow.importSummary.value.added + flow.importSummary.value.alreadyExists}/${flow.importSummary.value.total}`
      : '一键写入 B 站收藏夹',
    completed: Boolean(flow.importSummary.value && flow.importSummary.value.failed === 0),
    icon: 'i-lucide-folder-plus',
  },
]);

function openQrModal(platform: 'qq' | 'bili'): void {
  qrModal.value = { open: true, platform };
}

function handleQrSuccess(payload: QrLoginSuccessPayload): void {
  if (payload.platform === 'qq') {
    auth.setQqProfile(payload.profile);
    if (flow.currentStep.value === 2) {
      void flow.loadPlaylists(true);
    }
  } else {
    auth.setBiliProfile(payload.profile);
    if (flow.currentStep.value === 4) {
      void flow.loadBiliFolders();
    }
  }
}

async function handleLogoutQq(): Promise<void> {
  const ok = await auth.handleLogoutQq();
  if (ok) {
    flow.resetOnQqLogout();
  }
}

async function handleLogoutBili(): Promise<void> {
  const ok = await auth.handleLogoutBili();
  if (ok) {
    flow.resetOnBiliLogout();
  }
}

function navigateToStep(target: WorkflowStep): void {
  if (target === 2) {
    if (!auth.isQqLoggedIn.value) {
      showStepHint('请先在第 1 步完成 QQ 音乐扫码登录，再选择歌单。');
      flow.currentStep.value = 1;
      return;
    }
    flow.currentStep.value = 2;
    void flow.loadPlaylists(false);
    return;
  }

  if (target === 3) {
    if (!flow.selectedPlaylist.value && flow.matchResults.value.length === 0) {
      showStepHint('请先在第 2 步选择一个 QQ 音乐歌单。');
      return;
    }
    flow.currentStep.value = 3;
    return;
  }

  if (target === 4) {
    if (flow.matchStats.value.selectedCount === 0 && flow.importResults.value.length === 0) {
      showStepHint('请先在第 3 步完成选曲并至少勾选 1 首已匹配曲目。');
      return;
    }
    flow.prepareImportDefaults();
    flow.currentStep.value = 4;
    if (auth.isBiliLoggedIn.value && flow.biliFolders.value.length === 0) {
      void flow.loadBiliFolders();
    }
    return;
  }

  flow.currentStep.value = 1;
}

async function handleStartMatch(): Promise<void> {
  if (!auth.isBiliLoggedIn.value || !auth.isLlmConfigured.value) {
    showStepHint('开始 AI 选曲前请先完成 Bilibili 登录并填写大模型 API Key。');
    flow.currentStep.value = 1;
    return;
  }
  flow.currentStep.value = 3;
  await flow.startMatch(auth.llmConfig.value);
}

function handleProceedToImport(): void {
  flow.syncImportDefaultsToPlaylist();
  flow.currentStep.value = 4;
  if (auth.isBiliLoggedIn.value) {
    void flow.loadBiliFolders();
  }
}

onMounted(() => {
  void auth.initAll();
});
</script>

<template>
  <div class="min-h-screen flex flex-col">
    <!-- Top Studio Header -->
    <header class="sticky top-0 z-30 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur-md">
      <div class="max-w-7xl mx-auto px-4 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <!-- Brand -->
        <div class="flex items-center gap-3">
          <div
            class="w-10 h-10 rounded-xl bg-gradient-to-br from-emerald-500/25 via-indigo-500/25 to-pink-500/25 border border-slate-700/80 flex items-center justify-center shadow-inner"
          >
            <span class="i-lucide-audio-waveform text-xl text-indigo-300" />
          </div>
          <div>
            <h1 class="text-base sm:text-lg font-bold tracking-tight text-slate-100 flex items-center gap-2">
              <span>QQ 音乐</span>
              <span class="i-lucide-arrow-right text-sm text-slate-500" />
              <span class="text-pink-300">Bilibili 收藏夹</span>
            </h1>
            <p class="text-[11px] sm:text-xs text-slate-400">
              AI 智能选曲 · 歌单对比微调 · 一键批量迁移工作台
            </p>
          </div>
        </div>

        <!-- Compact Readiness Status Pills -->
        <div class="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors cursor-pointer"
            :class="
              auth.isQqLoggedIn.value
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-200 hover:bg-emerald-500/20'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            "
            @click="navigateToStep(1)"
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :class="auth.isQqLoggedIn.value ? 'bg-emerald-400' : 'bg-slate-600'"
            />
            <span class="max-w-[110px] truncate">
              QQ: {{ auth.qqStatus.value.profile?.nick || '未登录' }}
            </span>
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors cursor-pointer"
            :class="
              auth.isBiliLoggedIn.value
                ? 'bg-pink-500/12 border-pink-500/35 text-pink-200 hover:bg-pink-500/20'
                : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
            "
            @click="navigateToStep(1)"
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :class="auth.isBiliLoggedIn.value ? 'bg-pink-400' : 'bg-slate-600'"
            />
            <span class="max-w-[110px] truncate">
              B站: {{ auth.biliStatus.value.profile?.uname || '未登录' }}
            </span>
          </button>

          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border transition-colors cursor-pointer"
            :class="
              auth.isLlmConfigured.value
                ? 'bg-indigo-500/12 border-indigo-500/35 text-indigo-200 hover:bg-indigo-500/20'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300 hover:bg-amber-500/18'
            "
            @click="navigateToStep(1)"
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :class="auth.isLlmConfigured.value ? 'bg-indigo-400' : 'bg-amber-400'"
            />
            <span class="max-w-[130px] truncate font-mono text-[11px]">
              {{ auth.isLlmConfigured.value ? auth.llmConfig.value.model : 'AI 未配置' }}
            </span>
          </button>
        </div>
      </div>
    </header>

    <!-- Main Container -->
    <main class="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 space-y-6">
      <!-- 4-Step Progress Stepper -->
      <nav aria-label="迁移步骤" class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          v-for="step in steps"
          :key="step.id"
          type="button"
          class="text-left rounded-2xl px-4 py-3 border transition-all duration-150 cursor-pointer flex items-center gap-3 relative overflow-hidden"
          :class="
            flow.currentStep.value === step.id
              ? 'bg-indigo-500/15 border-indigo-500/60 shadow-md shadow-indigo-500/10'
              : step.completed
                ? 'bg-slate-900/75 border-emerald-500/30 hover:border-emerald-500/50'
                : 'bg-slate-900/60 border-slate-800/90 hover:border-slate-700'
          "
          @click="navigateToStep(step.id)"
        >
          <span
            class="w-8 h-8 rounded-xl flex items-center justify-center text-xs font-bold shrink-0 border"
            :class="
              flow.currentStep.value === step.id
                ? 'bg-indigo-500 text-white border-indigo-400'
                : step.completed
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                  : 'bg-slate-800 text-slate-400 border-slate-700'
            "
          >
            <span
              v-if="step.completed && flow.currentStep.value !== step.id"
              class="i-lucide-check text-sm"
            />
            <span v-else>{{ step.id }}</span>
          </span>

          <div class="min-w-0 flex-1">
            <p
              class="text-xs sm:text-sm font-semibold truncate"
              :class="flow.currentStep.value === step.id ? 'text-white' : 'text-slate-200'"
            >
              {{ step.title }}
            </p>
            <p class="text-[11px] text-slate-400 truncate mt-0.5">{{ step.subtitle }}</p>
          </div>
        </button>
      </nav>

      <!-- Soft Step Navigation Hint -->
      <Transition name="fade">
        <div
          v-if="stepHint"
          class="rounded-xl bg-amber-500/10 border border-amber-500/35 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2"
        >
          <span class="i-lucide-info text-amber-400 text-sm shrink-0" />
          <span>{{ stepHint }}</span>
        </div>
      </Transition>

      <!-- Active Step Panel -->
      <Transition name="fade" mode="out-in">
        <AccountConfigPanel
          v-if="flow.currentStep.value === 1"
          :initializing="auth.initializing.value"
          :qq-status="auth.qqStatus.value"
          :bili-status="auth.biliStatus.value"
          :llm-config="auth.llmConfig.value"
          :logging-out-qq="auth.loggingOutQq.value"
          :logging-out-bili="auth.loggingOutBili.value"
          :saving-llm="auth.savingLlm.value"
          :testing-llm="auth.testingLlm.value"
          :auth-error="auth.authError.value"
          :llm-save-status="auth.llmSaveStatus.value"
          :llm-test-result="auth.llmTestResult.value"
          :is-qq-logged-in="auth.isQqLoggedIn.value"
          :is-bili-logged-in="auth.isBiliLoggedIn.value"
          :is-llm-configured="auth.isLlmConfigured.value"
          @open-qr="openQrModal"
          @logout-qq="handleLogoutQq"
          @logout-bili="handleLogoutBili"
          @save-llm="auth.saveLlmConfig"
          @test-llm="auth.testLlmConnection"
          @reset-prompt="auth.resetSystemPrompt"
          @next-step="navigateToStep(2)"
        />

        <PlaylistSelector
          v-else-if="flow.currentStep.value === 2"
          :playlists="flow.playlists.value"
          :loading-playlists="flow.loadingPlaylists.value"
          :playlists-error="flow.playlistsError.value"
          :selected-playlist="flow.selectedPlaylist.value"
          :songs="flow.songs.value"
          :loading-songs="flow.loadingSongs.value"
          :songs-error="flow.songsError.value"
          :is-bili-logged-in="auth.isBiliLoggedIn.value"
          :is-llm-configured="auth.isLlmConfigured.value"
          @refresh-playlists="flow.loadPlaylists(true)"
          @select-playlist="flow.selectPlaylist"
          @start-match="handleStartMatch"
          @go-config="navigateToStep(1)"
        />

        <MatchComparisonPanel
          v-else-if="flow.currentStep.value === 3"
          :playlist-name="flow.selectedPlaylist.value?.name || '当前歌单'"
          :matching="flow.matching.value"
          :match-phase="flow.matchPhase.value"
          :match-progress="flow.matchProgress.value"
          :match-results="flow.matchResults.value"
          :match-error="flow.matchError.value"
          :match-stats="flow.matchStats.value"
          :researching-song-index="flow.researchingSongIndex.value"
          :llm-config="auth.llmConfig.value"
          :research-handler="flow.researchSingleSong"
          @rerun-match="handleStartMatch"
          @stop-match="flow.stopMatch"
          @toggle-select="flow.toggleSongSelection"
          @select-all="flow.selectAllMatched"
          @deselect-all="flow.deselectAllMatched"
          @pick-candidate="flow.pickCandidateForSong"
          @back-playlists="navigateToStep(2)"
          @next-import="handleProceedToImport"
        />

        <FavImportPanel
          v-else
          :playlist-name="flow.selectedPlaylist.value?.name || '当前歌单'"
          :selected-count="flow.matchStats.value.selectedCount"
          :bili-folders="flow.biliFolders.value"
          :loading-folders="flow.loadingFolders.value"
          :folders-error="flow.foldersError.value"
          :import-mode="flow.importMode.value"
          :folder-title="flow.folderTitle.value"
          :folder-intro="flow.folderIntro.value"
          :folder-is-private="flow.folderIsPrivate.value"
          :existing-media-id="flow.existingMediaId.value"
          :importing="flow.importing.value"
          :import-progress="flow.importProgress.value"
          :import-folder="flow.importFolder.value"
          :import-results="flow.importResults.value"
          :import-summary="flow.importSummary.value"
          :import-error="flow.importError.value"
          :failed-count="flow.failedImportItems.value.length"
          :is-bili-logged-in="auth.isBiliLoggedIn.value"
          @update:importMode="(v) => (flow.importMode.value = v)"
          @update:folderTitle="(v) => (flow.folderTitle.value = v)"
          @update:folderIntro="(v) => (flow.folderIntro.value = v)"
          @update:folderIsPrivate="(v) => (flow.folderIsPrivate.value = v)"
          @update:existingMediaId="(v) => (flow.existingMediaId.value = v)"
          @refresh-folders="flow.loadBiliFolders"
          @start-import="flow.startImport"
          @stop-import="flow.stopImport"
          @retry-failed="flow.retryFailedImports"
          @back-compare="navigateToStep(3)"
          @go-config="navigateToStep(1)"
        />
      </Transition>
    </main>

    <!-- QR Login Modal -->
    <QrLoginModal
      :open="qrModal.open"
      :platform="qrModal.platform"
      @close="qrModal.open = false"
      @success="handleQrSuccess"
    />
  </div>
</template>
