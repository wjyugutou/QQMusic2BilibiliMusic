<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import type { BiliUserProfile, QqUserProfile } from '@shared/types';
import {
  createBiliQr,
  createQqQr,
  extractErrorMessage,
  pollBiliQr,
  pollQqQr,
} from '@/api/client';

export type QrLoginSuccessPayload =
  | { platform: 'qq'; profile: QqUserProfile }
  | { platform: 'bili'; profile: BiliUserProfile };

const props = defineProps<{
  open: boolean;
  platform: 'qq' | 'bili';
}>();

const emit = defineEmits<{
  (e: 'close'): void;
  (e: 'success', payload: QrLoginSuccessPayload): void;
}>();

type ModalStatus = 'loading' | 'waiting' | 'scanned' | 'confirmed' | 'expired' | 'error';

const status = ref<ModalStatus>('loading');
const statusMessage = ref('正在生成登录二维码…');
const qrImage = ref('');
const tokenKey = ref('');
const remainingSeconds = ref(0);

let pollTimer: ReturnType<typeof setTimeout> | null = null;
let countdownTimer: ReturnType<typeof setInterval> | null = null;
let autoCloseTimer: ReturnType<typeof setTimeout> | null = null;
let sessionSeq = 0;

const isQq = computed(() => props.platform === 'qq');

const meta = computed(() =>
  isQq.value
    ? {
        title: 'QQ 音乐扫码登录',
        subtitle: '请使用手机 QQ 或 QQ 音乐 App 扫描下方二维码并确认登录',
        badge: 'QQ Music',
        accentText: 'text-emerald-400',
        accentBorder: 'border-emerald-500/35',
        accentBg: 'bg-emerald-500/12',
        accentBtn: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
      }
    : {
        title: 'Bilibili 扫码登录',
        subtitle: '请使用哔哩哔哩手机客户端扫描下方二维码并确认授权',
        badge: 'Bilibili',
        accentText: 'text-pink-400',
        accentBorder: 'border-pink-500/35',
        accentBg: 'bg-pink-500/12',
        accentBtn: 'bg-pink-500 hover:bg-pink-400 text-white',
      },
);

function clearTimers(): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (autoCloseTimer !== null) {
    clearTimeout(autoCloseTimer);
    autoCloseTimer = null;
  }
}

function startCountdown(seconds: number): void {
  if (countdownTimer !== null) {
    clearInterval(countdownTimer);
  }
  remainingSeconds.value = Math.max(0, Math.floor(seconds));
  if (remainingSeconds.value <= 0) return;

  countdownTimer = setInterval(() => {
    if (remainingSeconds.value <= 1) {
      remainingSeconds.value = 0;
      if (countdownTimer !== null) {
        clearInterval(countdownTimer);
        countdownTimer = null;
      }
      if (status.value === 'waiting' || status.value === 'scanned') {
        status.value = 'expired';
        statusMessage.value = '二维码已过期，请点击刷新重新获取';
        if (pollTimer !== null) {
          clearTimeout(pollTimer);
          pollTimer = null;
        }
      }
    } else {
      remainingSeconds.value -= 1;
    }
  }, 1000);
}

async function pollOnce(seq: number): Promise<void> {
  if (!props.open || seq !== sessionSeq || !tokenKey.value) return;

  try {
    if (props.platform === 'qq') {
      const res = await pollQqQr(tokenKey.value);
      if (!props.open || seq !== sessionSeq) return;

      if (res.status === 'confirmed' && res.profile) {
        clearTimers();
        status.value = 'confirmed';
        statusMessage.value = `欢迎回来，${res.profile.nick}！`;
        emit('success', { platform: 'qq', profile: res.profile });
        autoCloseTimer = setTimeout(() => {
          emit('close');
        }, 700);
        return;
      }

      if (res.status === 'expired') {
        clearTimers();
        status.value = 'expired';
        statusMessage.value = res.message || '二维码已过期，请刷新重试';
        return;
      }

      if (res.status === 'error') {
        clearTimers();
        status.value = 'error';
        statusMessage.value = res.message || '扫码状态异常，请刷新重试';
        return;
      }

      status.value = res.status;
      statusMessage.value =
        res.message ||
        (res.status === 'scanned' ? '已扫码，请在手机端确认登录' : '等待手机扫码中…');
    } else {
      const res = await pollBiliQr(tokenKey.value);
      if (!props.open || seq !== sessionSeq) return;

      if (res.status === 'confirmed' && res.profile) {
        clearTimers();
        status.value = 'confirmed';
        statusMessage.value = `欢迎回来，${res.profile.uname}！`;
        emit('success', { platform: 'bili', profile: res.profile });
        autoCloseTimer = setTimeout(() => {
          emit('close');
        }, 700);
        return;
      }

      if (res.status === 'expired') {
        clearTimers();
        status.value = 'expired';
        statusMessage.value = res.message || '二维码已过期，请刷新重试';
        return;
      }

      if (res.status === 'error') {
        clearTimers();
        status.value = 'error';
        statusMessage.value = res.message || '扫码状态异常，请刷新重试';
        return;
      }

      status.value = res.status;
      statusMessage.value =
        res.message ||
        (res.status === 'scanned' ? '已扫码，请在 B 站 App 中确认登录' : '等待手机扫码中…');
    }

    pollTimer = setTimeout(() => {
      void pollOnce(seq);
    }, 1800);
  } catch (err) {
    if (!props.open || seq !== sessionSeq) return;
    status.value = 'error';
    statusMessage.value = `轮询失败：${extractErrorMessage(err)}`;
    clearTimers();
  }
}

async function initQrSession(): Promise<void> {
  clearTimers();
  const seq = ++sessionSeq;
  status.value = 'loading';
  statusMessage.value = '正在生成登录二维码…';
  qrImage.value = '';
  tokenKey.value = '';
  remainingSeconds.value = 0;

  try {
    if (props.platform === 'qq') {
      const res = await createQqQr();
      if (!props.open || seq !== sessionSeq) return;
      qrImage.value = res.imageDataUrl;
      tokenKey.value = res.qrId;
      status.value = 'waiting';
      statusMessage.value = '请使用手机 QQ / QQ 音乐扫描二维码';
      startCountdown(res.expiresIn || 180);
    } else {
      const res = await createBiliQr();
      if (!props.open || seq !== sessionSeq) return;
      qrImage.value = res.imageDataUrl;
      tokenKey.value = res.qrcodeKey;
      status.value = 'waiting';
      statusMessage.value = '请使用哔哩哔哩 App 扫描二维码';
      startCountdown(res.expiresIn || 180);
    }

    pollTimer = setTimeout(() => {
      void pollOnce(seq);
    }, 1500);
  } catch (err) {
    if (!props.open || seq !== sessionSeq) return;
    status.value = 'error';
    statusMessage.value = `获取二维码失败：${extractErrorMessage(err)}`;
  }
}

function handleKeydown(e: KeyboardEvent): void {
  if (e.key === 'Escape' && props.open) {
    emit('close');
  }
}

watch(
  () => [props.open, props.platform] as const,
  ([isOpen]) => {
    if (isOpen) {
      window.addEventListener('keydown', handleKeydown);
      void initQrSession();
    } else {
      window.removeEventListener('keydown', handleKeydown);
      sessionSeq += 1;
      clearTimers();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
  sessionSeq += 1;
  clearTimers();
});
</script>

<template>
  <Teleport to="body">
    <Transition name="modal">
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm"
        @click.self="emit('close')"
      >
        <div
          class="modal-surface w-full max-w-md rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl shadow-black/60 overflow-hidden"
        >
          <!-- Header -->
          <div class="flex items-start justify-between gap-3 px-6 pt-5 pb-4 border-b border-slate-800/80">
            <div>
              <span
                class="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border mb-2"
                :class="[meta.accentText, meta.accentBorder, meta.accentBg]"
              >
                <span class="i-lucide-qr-code text-xs" />
                {{ meta.badge }}
              </span>
              <h3 class="text-lg font-semibold text-slate-100">{{ meta.title }}</h3>
              <p class="text-xs text-slate-400 mt-1">{{ meta.subtitle }}</p>
            </div>
            <button
              type="button"
              class="btn-ghost p-1.5 rounded-lg text-slate-400 hover:text-slate-100"
              aria-label="关闭弹窗"
              @click="emit('close')"
            >
              <span class="i-lucide-x text-lg" />
            </button>
          </div>

          <!-- Body -->
          <div class="px-6 py-6 flex flex-col items-center">
            <!-- QR Container with white quiet zone -->
            <div
              class="relative w-56 h-56 rounded-2xl bg-white p-3.5 shadow-xl shadow-black/30 flex items-center justify-center select-none"
            >
              <div
                v-if="status === 'loading'"
                class="flex flex-col items-center gap-2 text-slate-500"
              >
                <span class="i-lucide-loader-2 animate-spin text-3xl text-indigo-500" />
                <span class="text-xs font-medium">正在生成二维码…</span>
              </div>

              <img
                v-else-if="qrImage"
                :src="qrImage"
                alt="登录二维码"
                class="w-full h-full object-contain rounded-lg"
                :class="{ 'opacity-25 blur-[2px]': status === 'expired' || status === 'error' }"
              />

              <div
                v-else-if="status !== 'expired' && status !== 'error'"
                class="flex flex-col items-center gap-2 text-slate-500"
              >
                <span class="i-lucide-alert-circle text-3xl text-rose-500" />
                <span class="text-xs">暂无二维码</span>
              </div>

              <!-- Overlay for scanned -->
              <div
                v-if="status === 'scanned'"
                class="absolute inset-0 rounded-2xl bg-slate-950/75 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 px-4 text-center"
              >
                <span class="w-11 h-11 rounded-full bg-indigo-500/20 border border-indigo-400/40 flex items-center justify-center text-indigo-300">
                  <span class="i-lucide-smartphone text-xl" />
                </span>
                <p class="text-sm font-medium text-white">已扫描二维码</p>
                <p class="text-xs text-slate-300">请在手机端点击确认登录</p>
              </div>

              <!-- Overlay for confirmed -->
              <div
                v-if="status === 'confirmed'"
                class="absolute inset-0 rounded-2xl bg-emerald-950/85 backdrop-blur-[2px] flex flex-col items-center justify-center gap-2 px-4 text-center"
              >
                <span class="w-12 h-12 rounded-full bg-emerald-500/25 border border-emerald-400/50 flex items-center justify-center text-emerald-300">
                  <span class="i-lucide-check text-2xl" />
                </span>
                <p class="text-sm font-semibold text-emerald-200">登录成功</p>
              </div>

              <!-- Overlay for expired / error -->
              <div
                v-if="status === 'expired' || status === 'error'"
                class="absolute inset-0 rounded-2xl bg-slate-950/80 backdrop-blur-[2px] flex flex-col items-center justify-center gap-3 px-4 text-center"
              >
                <span
                  class="text-2xl"
                  :class="status === 'expired' ? 'i-lucide-clock text-amber-400' : 'i-lucide-alert-triangle text-rose-400'"
                />
                <p class="text-xs text-slate-200 leading-relaxed">
                  {{ status === 'expired' ? '二维码已过期' : '二维码加载或轮询异常' }}
                </p>
                <button
                  type="button"
                  class="btn-base px-3.5 py-1.5 text-xs font-semibold shadow-sm"
                  :class="meta.accentBtn"
                  @click="initQrSession"
                >
                  <span class="i-lucide-refresh-cw text-xs" />
                  一键刷新二维码
                </button>
              </div>
            </div>

            <!-- Live status bar -->
            <div
              class="mt-5 w-full rounded-xl px-4 py-2.5 border flex items-center justify-between gap-2 text-xs"
              :class="{
                'bg-slate-950/70 border-slate-800 text-slate-300':
                  status === 'loading' || status === 'waiting',
                'bg-indigo-500/10 border-indigo-500/30 text-indigo-200': status === 'scanned',
                'bg-emerald-500/10 border-emerald-500/35 text-emerald-200': status === 'confirmed',
                'bg-amber-500/10 border-amber-500/35 text-amber-200': status === 'expired',
                'bg-rose-500/10 border-rose-500/35 text-rose-200': status === 'error',
              }"
            >
              <div class="flex items-center gap-2 min-w-0">
                <span
                  v-if="status === 'waiting' || status === 'loading'"
                  class="w-2 h-2 rounded-full bg-indigo-400 animate-pulse shrink-0"
                />
                <span
                  v-else-if="status === 'scanned'"
                  class="i-lucide-smartphone text-sm shrink-0"
                />
                <span
                  v-else-if="status === 'confirmed'"
                  class="i-lucide-check-circle-2 text-sm shrink-0"
                />
                <span v-else class="i-lucide-alert-circle text-sm shrink-0" />
                <span class="truncate">{{ statusMessage }}</span>
              </div>
              <span
                v-if="remainingSeconds > 0 && (status === 'waiting' || status === 'scanned')"
                class="font-mono text-slate-400 shrink-0"
              >
                {{ remainingSeconds }}s
              </span>
            </div>
          </div>

          <!-- Footer -->
          <div class="px-6 py-3.5 bg-slate-950/60 border-t border-slate-800/80 flex items-center justify-between">
            <button
              type="button"
              class="btn-ghost text-xs"
              :disabled="status === 'loading'"
              @click="initQrSession"
            >
              <span class="i-lucide-refresh-cw text-xs" />
              刷新二维码
            </button>
            <button type="button" class="btn-secondary text-xs py-1.5" @click="emit('close')">
              关闭
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
