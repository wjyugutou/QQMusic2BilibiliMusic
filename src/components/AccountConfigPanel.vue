<script setup lang="ts">
import { ref, watch } from 'vue';
import {
  DEFAULT_LLM_BASE_URL,
  DEFAULT_LLM_MODEL,
  type BiliAuthStatus,
  type LlmConfig,
  type LlmTestResponse,
  type QqAuthStatus,
} from '@shared/types';

const props = defineProps<{
  initializing: boolean;
  qqStatus: QqAuthStatus;
  biliStatus: BiliAuthStatus;
  llmConfig: LlmConfig;
  loggingOutQq: boolean;
  loggingOutBili: boolean;
  savingLlm: boolean;
  testingLlm: boolean;
  authError: string;
  llmSaveStatus: { type: 'success' | 'error'; message: string } | null;
  llmTestResult: LlmTestResponse | null;
  isQqLoggedIn: boolean;
  isBiliLoggedIn: boolean;
  isLlmConfigured: boolean;
}>();

const emit = defineEmits<{
  (e: 'open-qr', platform: 'qq' | 'bili'): void;
  (e: 'logout-qq'): void;
  (e: 'logout-bili'): void;
  (e: 'save-llm'): void;
  (e: 'test-llm'): void;
  (e: 'reset-prompt'): void;
  (e: 'next-step'): void;
}>();

const showApiKey = ref(false);
const promptExpanded = ref(true);
const qqAvatarError = ref(false);
const biliAvatarError = ref(false);

watch(
  () => props.qqStatus.profile?.avatarUrl,
  () => {
    qqAvatarError.value = false;
  },
);

watch(
  () => props.biliStatus.profile?.face,
  () => {
    biliAvatarError.value = false;
  },
);
</script>

<template>
  <div class="space-y-6">
    <!-- Auth error banner -->
    <div
      v-if="authError"
      class="rounded-xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-sm text-rose-200 flex items-center gap-2.5"
    >
      <span class="i-lucide-alert-circle text-rose-400 shrink-0" />
      <span>{{ authError }}</span>
    </div>

    <!-- Top Account Cards Grid -->
    <div class="grid grid-cols-1 md:grid-cols-2 gap-5">
      <!-- QQ Music Card -->
      <section class="glass-card p-5 relative overflow-hidden">
        <div
          class="pointer-events-none absolute -top-14 -right-14 w-36 h-36 rounded-full bg-emerald-500/10 blur-2xl"
        />
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400"
            >
              <span class="i-lucide-music text-xl" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-slate-100">QQ 音乐账号</h2>
              <p class="text-xs text-slate-400 mt-0.5">读取您的自建歌单与收藏歌单</p>
            </div>
          </div>
          <span
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border"
            :class="
              isQqLoggedIn
                ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                : 'bg-slate-800/80 border-slate-700 text-slate-400'
            "
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :class="isQqLoggedIn ? 'bg-emerald-400' : 'bg-slate-500'"
            />
            {{ initializing ? '检查中…' : isQqLoggedIn ? '已登录' : '未登录' }}
          </span>
        </div>

        <div class="mt-5">
          <div
            v-if="isQqLoggedIn && qqStatus.profile"
            class="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 border border-slate-800/90 p-3.5"
          >
            <div class="flex items-center gap-3 min-w-0">
              <img
                v-if="qqStatus.profile.avatarUrl && !qqAvatarError"
                :src="qqStatus.profile.avatarUrl"
                :alt="qqStatus.profile.nick"
                referrerpolicy="no-referrer"
                class="w-11 h-11 rounded-full object-cover border border-emerald-500/40 shrink-0"
                @error="qqAvatarError = true"
              />
              <div
                v-else
                class="w-11 h-11 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 shrink-0"
              >
                <span class="i-lucide-user text-lg" />
              </div>
              <div class="min-w-0">
                <p class="text-sm font-semibold text-slate-100 truncate">
                  {{ qqStatus.profile.nick }}
                </p>
                <p class="text-xs font-mono text-slate-400 mt-0.5">
                  UIN: {{ qqStatus.profile.uin }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="btn-secondary text-xs px-3 py-1.5 text-rose-300 hover:text-rose-200 hover:border-rose-500/40 shrink-0"
              :disabled="loggingOutQq"
              @click="emit('logout-qq')"
            >
              <span v-if="loggingOutQq" class="i-lucide-loader-2 animate-spin text-xs" />
              <span v-else class="i-lucide-log-out text-xs" />
              退出登录
            </button>
          </div>

          <div
            v-else
            class="flex items-center justify-between gap-3 rounded-xl bg-slate-950/50 border border-dashed border-slate-800 p-4"
          >
            <p class="text-xs text-slate-400 leading-relaxed">
              使用手机 QQ 或 QQ 音乐扫码登录，凭证仅保存在本地服务端会话中。
            </p>
            <button
              type="button"
              class="btn-base bg-emerald-500 hover:bg-emerald-400 active:scale-[0.99] text-slate-950 font-semibold px-4 py-2 text-xs shadow-sm shadow-emerald-500/20 shrink-0"
              @click="emit('open-qr', 'qq')"
            >
              <span class="i-lucide-qr-code text-sm" />
              QQ 扫码登录
            </button>
          </div>
        </div>
      </section>

      <!-- Bilibili Card -->
      <section class="glass-card p-5 relative overflow-hidden">
        <div
          class="pointer-events-none absolute -top-14 -right-14 w-36 h-36 rounded-full bg-pink-500/10 blur-2xl"
        />
        <div class="flex items-start justify-between gap-3">
          <div class="flex items-center gap-3">
            <div
              class="w-10 h-10 rounded-xl bg-pink-500/15 border border-pink-500/30 flex items-center justify-center text-pink-400"
            >
              <span class="i-lucide-tv text-xl" />
            </div>
            <div>
              <h2 class="text-base font-semibold text-slate-100">Bilibili 账号</h2>
              <p class="text-xs text-slate-400 mt-0.5">检索 B 站音乐视频并创建导入收藏夹</p>
            </div>
          </div>
          <span
            class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border"
            :class="
              isBiliLoggedIn
                ? 'bg-pink-500/12 border-pink-500/35 text-pink-300'
                : 'bg-slate-800/80 border-slate-700 text-slate-400'
            "
          >
            <span
              class="w-1.5 h-1.5 rounded-full"
              :class="isBiliLoggedIn ? 'bg-pink-400' : 'bg-slate-500'"
            />
            {{ initializing ? '检查中…' : isBiliLoggedIn ? '已登录' : '未登录' }}
          </span>
        </div>

        <div class="mt-5">
          <div
            v-if="isBiliLoggedIn && biliStatus.profile"
            class="flex items-center justify-between gap-3 rounded-xl bg-slate-950/60 border border-slate-800/90 p-3.5"
          >
            <div class="flex items-center gap-3 min-w-0">
              <img
                v-if="biliStatus.profile.face && !biliAvatarError"
                :src="biliStatus.profile.face"
                :alt="biliStatus.profile.uname"
                referrerpolicy="no-referrer"
                class="w-11 h-11 rounded-full object-cover border border-pink-500/40 shrink-0"
                @error="biliAvatarError = true"
              />
              <div
                v-else
                class="w-11 h-11 rounded-full bg-pink-500/15 border border-pink-500/30 flex items-center justify-center text-pink-300 shrink-0"
              >
                <span class="i-lucide-user text-lg" />
              </div>
              <div class="min-w-0">
                <p class="text-sm font-semibold text-slate-100 truncate">
                  {{ biliStatus.profile.uname }}
                </p>
                <p class="text-xs font-mono text-slate-400 mt-0.5">
                  UID: {{ biliStatus.profile.mid }}
                </p>
              </div>
            </div>
            <button
              type="button"
              class="btn-secondary text-xs px-3 py-1.5 text-rose-300 hover:text-rose-200 hover:border-rose-500/40 shrink-0"
              :disabled="loggingOutBili"
              @click="emit('logout-bili')"
            >
              <span v-if="loggingOutBili" class="i-lucide-loader-2 animate-spin text-xs" />
              <span v-else class="i-lucide-log-out text-xs" />
              退出登录
            </button>
          </div>

          <div
            v-else
            class="flex items-center justify-between gap-3 rounded-xl bg-slate-950/50 border border-dashed border-slate-800 p-4"
          >
            <p class="text-xs text-slate-400 leading-relaxed">
              使用哔哩哔哩手机 App 扫码登录，用于提升检索稳定性及写入个人收藏夹。
            </p>
            <button
              type="button"
              class="btn-base bg-pink-500 hover:bg-pink-400 active:scale-[0.99] text-white font-semibold px-4 py-2 text-xs shadow-sm shadow-pink-500/25 shrink-0"
              @click="emit('open-qr', 'bili')"
            >
              <span class="i-lucide-qr-code text-sm" />
              B站扫码登录
            </button>
          </div>
        </div>
      </section>
    </div>

    <!-- LLM Config Card -->
    <section class="glass-card p-6 relative overflow-hidden">
      <div
        class="pointer-events-none absolute -top-20 right-10 w-52 h-52 rounded-full bg-indigo-500/10 blur-3xl"
      />
      <div class="flex flex-wrap items-start justify-between gap-3 pb-5 border-b border-slate-800/80">
        <div class="flex items-center gap-3">
          <div
            class="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/35 flex items-center justify-center text-indigo-400"
          >
            <span class="i-lucide-sparkles text-xl" />
          </div>
          <div>
            <h2 class="text-base font-semibold text-slate-100">大模型 API 配置</h2>
            <p class="text-xs text-slate-400 mt-0.5">
              兼容 OpenAI Chat Completions 协议（默认示例为 DeepSeek），用于从 B 站候选中智能甄选最佳音乐视频
            </p>
          </div>
        </div>
        <span
          class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium border"
          :class="
            isLlmConfigured
              ? 'bg-indigo-500/12 border-indigo-500/35 text-indigo-300'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
          "
        >
          <span
            class="w-1.5 h-1.5 rounded-full"
            :class="isLlmConfigured ? 'bg-indigo-400' : 'bg-amber-400'"
          />
          {{ isLlmConfigured ? '已配置' : '待填写 API Key' }}
        </span>
      </div>

      <!-- Primary API Fields -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-5">
        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1.5">Base URL</label>
          <input
            v-model="llmConfig.baseUrl"
            type="text"
            class="input-field font-mono text-xs"
            :placeholder="DEFAULT_LLM_BASE_URL"
          />
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1.5">API Key</label>
          <div class="relative">
            <input
              v-model="llmConfig.apiKey"
              :type="showApiKey ? 'text' : 'password'"
              class="input-field pr-10 font-mono text-xs"
              placeholder="sk-..."
              autocomplete="off"
            />
            <button
              type="button"
              class="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-200 p-1"
              :title="showApiKey ? '隐藏 API Key' : '显示 API Key'"
              @click="showApiKey = !showApiKey"
            >
              <span :class="showApiKey ? 'i-lucide-eye-off' : 'i-lucide-eye'" class="text-sm" />
            </button>
          </div>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1.5">Model</label>
          <input
            v-model="llmConfig.model"
            type="text"
            class="input-field font-mono text-xs"
            :placeholder="DEFAULT_LLM_MODEL"
          />
        </div>
      </div>

      <!-- Matching Parameters -->
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mt-4">
        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1.5">
            每批匹配歌曲数 <span class="text-slate-500 font-mono">(batchSize)</span>
          </label>
          <input
            v-model.number="llmConfig.batchSize"
            type="number"
            min="1"
            max="50"
            class="input-field"
          />
          <p class="text-[11px] text-slate-500 mt-1">每次请求交给大模型批量甄选的歌曲数量（建议 8~15）</p>
        </div>

        <div>
          <label class="block text-xs font-medium text-slate-300 mb-1.5">
            每首 B 站候选数 <span class="text-slate-500 font-mono">(candidateLimit)</span>
          </label>
          <input
            v-model.number="llmConfig.candidateLimit"
            type="number"
            min="1"
            max="20"
            class="input-field"
          />
          <p class="text-[11px] text-slate-500 mt-1">每首歌从 B 站检索并提交给模型的候选视频条数（建议 5~10）</p>
        </div>

        <div class="flex flex-col justify-between rounded-xl bg-slate-950/60 border border-slate-800/90 px-3.5 py-2.5">
          <div class="flex items-center justify-between gap-3">
            <span class="text-xs font-medium text-slate-200">
              补全精准点赞数 <span class="text-slate-500 font-mono">(enrichLikes)</span>
            </span>
            <button
              type="button"
              role="switch"
              :aria-checked="llmConfig.enrichLikes"
              class="relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none"
              :class="llmConfig.enrichLikes ? 'bg-indigo-500' : 'bg-slate-700'"
              @click="llmConfig.enrichLikes = !llmConfig.enrichLikes"
            >
              <span
                class="pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition duration-200"
                :class="llmConfig.enrichLikes ? 'translate-x-4' : 'translate-x-0'"
              />
            </button>
          </div>
          <p class="text-[11px] text-slate-400 leading-relaxed mt-1.5">
            开启后会额外请求每条视频详情接口以补全精准点赞数，信息更完整但整体速度较慢。
          </p>
        </div>
      </div>

      <!-- Collapsible System Prompt Editor -->
      <div class="mt-5 rounded-xl border border-slate-800/90 bg-slate-950/55 overflow-hidden">
        <div class="flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-900/70 border-b border-slate-800/80">
          <button
            type="button"
            class="flex items-center gap-2 text-xs font-medium text-slate-200 hover:text-white cursor-pointer"
            @click="promptExpanded = !promptExpanded"
          >
            <span
              class="i-lucide-chevron-down text-sm text-slate-400 transition-transform duration-200"
              :class="{ '-rotate-90': !promptExpanded }"
            />
            <span>系统提示词（System Prompt）</span>
            <span class="text-[11px] text-slate-500 font-normal">
              {{ promptExpanded ? '点击折叠' : '点击展开编辑' }}
            </span>
          </button>

          <button
            type="button"
            class="btn-ghost text-xs py-1 px-2.5 text-indigo-300 hover:text-indigo-200"
            @click="emit('reset-prompt')"
          >
            <span class="i-lucide-rotate-ccw text-xs" />
            恢复默认提示词
          </button>
        </div>

        <div v-show="promptExpanded" class="p-3.5">
          <textarea
            v-model="llmConfig.systemPrompt"
            rows="11"
            class="input-field min-h-56 font-mono text-xs leading-relaxed resize-y"
            placeholder="请输入选曲系统提示词…"
          />
        </div>
      </div>

      <!-- Action Row & Feedback -->
      <div class="mt-5 flex flex-wrap items-center justify-between gap-3">
        <div class="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            class="btn-primary"
            :disabled="savingLlm"
            @click="emit('save-llm')"
          >
            <span v-if="savingLlm" class="i-lucide-loader-2 animate-spin text-sm" />
            <span v-else class="i-lucide-save text-sm" />
            保存配置
          </button>

          <button
            type="button"
            class="btn-secondary"
            :disabled="testingLlm || !llmConfig.apiKey.trim()"
            @click="emit('test-llm')"
          >
            <span v-if="testingLlm" class="i-lucide-loader-2 animate-spin text-sm" />
            <span v-else class="i-lucide-plug-zap text-sm text-indigo-400" />
            测试连通性
          </button>
        </div>

        <div class="flex flex-wrap items-center gap-2 text-xs">
          <span
            v-if="llmSaveStatus"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border"
            :class="
              llmSaveStatus.type === 'success'
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-rose-500/10 border-rose-500/30 text-rose-300'
            "
          >
            <span
              :class="
                llmSaveStatus.type === 'success'
                  ? 'i-lucide-check-circle-2'
                  : 'i-lucide-alert-circle'
              "
            />
            {{ llmSaveStatus.message }}
          </span>
        </div>
      </div>

      <!-- Connectivity Test Result -->
      <div
        v-if="llmTestResult"
        class="mt-3.5 rounded-xl px-4 py-3 border text-xs flex flex-wrap items-center justify-between gap-2"
        :class="
          llmTestResult.ok
            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
            : 'bg-rose-500/10 border-rose-500/30 text-rose-200'
        "
      >
        <div class="flex items-center gap-2 min-w-0">
          <span
            :class="
              llmTestResult.ok
                ? 'i-lucide-check-circle-2 text-emerald-400'
                : 'i-lucide-x-circle text-rose-400'
            "
            class="text-base shrink-0"
          />
          <span class="font-medium">{{ llmTestResult.message }}</span>
          <span
            v-if="llmTestResult.replyPreview"
            class="text-slate-400 truncate max-w-md"
            :title="llmTestResult.replyPreview"
          >
            · 回复预览：{{ llmTestResult.replyPreview }}
          </span>
        </div>
        <span
          v-if="llmTestResult.latencyMs != null"
          class="font-mono px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 shrink-0"
        >
          {{ llmTestResult.latencyMs }} ms
        </span>
      </div>
    </section>

    <!-- Bottom Next Step Bar -->
    <div
      class="glass-card px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-slate-800"
    >
      <div class="text-xs text-slate-400 space-y-0.5">
        <p class="text-sm font-medium text-slate-200">
          {{
            isQqLoggedIn
              ? 'QQ 音乐已就绪，可以前往挑选要迁移的歌单'
              : '请先登录 QQ 音乐账号以加载您的歌单列表'
          }}
        </p>
        <p v-if="isQqLoggedIn && (!isBiliLoggedIn || !isLlmConfigured)" class="text-amber-300/90">
          提示：开始 AI 选曲前需同时完成 Bilibili 登录与大模型 API Key 配置（也可先去预览歌单）。
        </p>
      </div>

      <button
        type="button"
        class="btn-primary px-5 py-2.5"
        :disabled="!isQqLoggedIn"
        @click="emit('next-step')"
      >
        下一步：选择 QQ 音乐歌单
        <span class="i-lucide-arrow-right text-sm" />
      </button>
    </div>
  </div>
</template>
