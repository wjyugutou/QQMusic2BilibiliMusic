import { computed, ref } from 'vue';
import {
  DEFAULT_LLM_BASE_URL,
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_SYSTEM_PROMPT,
  type BiliAuthStatus,
  type BiliUserProfile,
  type LlmConfig,
  type LlmTestResponse,
  type QqAuthStatus,
  type QqUserProfile,
} from '@shared/types';
import {
  extractErrorMessage,
  getBiliStatus,
  getLlmConfig,
  getQqStatus,
  logoutBili,
  logoutQq,
  testLlmConfig,
  updateLlmConfig,
} from '@/api/client';

function createDefaultLlmConfig(): LlmConfig {
  return {
    baseUrl: DEFAULT_LLM_BASE_URL,
    apiKey: '',
    model: DEFAULT_LLM_MODEL,
    systemPrompt: DEFAULT_LLM_SYSTEM_PROMPT,
    batchSize: 10,
    candidateLimit: 8,
    enrichLikes: false,
  };
}

export function useAuthAndConfig() {
  const initializing = ref(true);
  const qqStatus = ref<QqAuthStatus>({ loggedIn: false, profile: null });
  const biliStatus = ref<BiliAuthStatus>({ loggedIn: false, profile: null });
  const llmConfig = ref<LlmConfig>(createDefaultLlmConfig());

  const loggingOutQq = ref(false);
  const loggingOutBili = ref(false);
  const savingLlm = ref(false);
  const testingLlm = ref(false);

  const authError = ref('');
  const llmSaveStatus = ref<{ type: 'success' | 'error'; message: string } | null>(null);
  const llmTestResult = ref<LlmTestResponse | null>(null);

  const isQqLoggedIn = computed(() => qqStatus.value.loggedIn && Boolean(qqStatus.value.profile));
  const isBiliLoggedIn = computed(
    () => biliStatus.value.loggedIn && Boolean(biliStatus.value.profile),
  );
  const isLlmConfigured = computed(() =>
    Boolean(
      llmConfig.value.baseUrl.trim() &&
        llmConfig.value.apiKey.trim() &&
        llmConfig.value.model.trim(),
    ),
  );
  const isAllReady = computed(
    () => isQqLoggedIn.value && isBiliLoggedIn.value && isLlmConfigured.value,
  );

  async function refreshQqStatus(): Promise<void> {
    try {
      qqStatus.value = await getQqStatus();
    } catch (err) {
      authError.value = `获取 QQ 音乐状态失败：${extractErrorMessage(err)}`;
    }
  }

  async function refreshBiliStatus(): Promise<void> {
    try {
      biliStatus.value = await getBiliStatus();
    } catch (err) {
      authError.value = `获取 Bilibili 状态失败：${extractErrorMessage(err)}`;
    }
  }

  async function loadLlmConfig(): Promise<void> {
    try {
      const remote = await getLlmConfig();
      llmConfig.value = {
        ...createDefaultLlmConfig(),
        ...remote,
        systemPrompt: remote.systemPrompt || DEFAULT_LLM_SYSTEM_PROMPT,
      };
    } catch (err) {
      llmSaveStatus.value = {
        type: 'error',
        message: `加载模型配置失败：${extractErrorMessage(err)}`,
      };
    }
  }

  async function initAll(): Promise<void> {
    initializing.value = true;
    authError.value = '';
    try {
      await Promise.allSettled([refreshQqStatus(), refreshBiliStatus(), loadLlmConfig()]);
    } finally {
      initializing.value = false;
    }
  }

  function setQqProfile(profile: QqUserProfile): void {
    qqStatus.value = { loggedIn: true, profile };
    authError.value = '';
  }

  function setBiliProfile(profile: BiliUserProfile): void {
    biliStatus.value = { loggedIn: true, profile };
    authError.value = '';
  }

  async function handleLogoutQq(): Promise<boolean> {
    loggingOutQq.value = true;
    authError.value = '';
    try {
      await logoutQq();
      qqStatus.value = { loggedIn: false, profile: null };
      return true;
    } catch (err) {
      authError.value = `退出 QQ 音乐失败：${extractErrorMessage(err)}`;
      return false;
    } finally {
      loggingOutQq.value = false;
    }
  }

  async function handleLogoutBili(): Promise<boolean> {
    loggingOutBili.value = true;
    authError.value = '';
    try {
      await logoutBili();
      biliStatus.value = { loggedIn: false, profile: null };
      return true;
    } catch (err) {
      authError.value = `退出 Bilibili 失败：${extractErrorMessage(err)}`;
      return false;
    } finally {
      loggingOutBili.value = false;
    }
  }

  function buildNormalizedLlmPayload(): LlmConfig {
    const batchSize = Math.min(50, Math.max(1, Math.round(Number(llmConfig.value.batchSize) || 10)));
    const candidateLimit = Math.min(
      20,
      Math.max(1, Math.round(Number(llmConfig.value.candidateLimit) || 8)),
    );
    return {
      baseUrl: llmConfig.value.baseUrl.trim() || DEFAULT_LLM_BASE_URL,
      apiKey: llmConfig.value.apiKey.trim(),
      model: llmConfig.value.model.trim() || DEFAULT_LLM_MODEL,
      systemPrompt: llmConfig.value.systemPrompt.trim() || DEFAULT_LLM_SYSTEM_PROMPT,
      batchSize,
      candidateLimit,
      enrichLikes: Boolean(llmConfig.value.enrichLikes),
    };
  }

  async function saveLlmConfig(): Promise<boolean> {
    savingLlm.value = true;
    llmSaveStatus.value = null;
    try {
      const payload = buildNormalizedLlmPayload();
      const saved = await updateLlmConfig(payload);
      llmConfig.value = {
        ...payload,
        ...saved,
      };
      llmSaveStatus.value = { type: 'success', message: '配置已保存到本地服务端' };
      return true;
    } catch (err) {
      llmSaveStatus.value = {
        type: 'error',
        message: `保存失败：${extractErrorMessage(err)}`,
      };
      return false;
    } finally {
      savingLlm.value = false;
    }
  }

  async function testLlmConnection(): Promise<void> {
    testingLlm.value = true;
    llmTestResult.value = null;
    try {
      const payload = buildNormalizedLlmPayload();
      const res = await testLlmConfig({
        baseUrl: payload.baseUrl,
        apiKey: payload.apiKey,
        model: payload.model,
      });
      llmTestResult.value = res;
    } catch (err) {
      llmTestResult.value = {
        ok: false,
        message: extractErrorMessage(err, '连通性测试失败'),
      };
    } finally {
      testingLlm.value = false;
    }
  }

  function resetSystemPrompt(): void {
    llmConfig.value.systemPrompt = DEFAULT_LLM_SYSTEM_PROMPT;
  }

  return {
    initializing,
    qqStatus,
    biliStatus,
    llmConfig,
    loggingOutQq,
    loggingOutBili,
    savingLlm,
    testingLlm,
    authError,
    llmSaveStatus,
    llmTestResult,
    isQqLoggedIn,
    isBiliLoggedIn,
    isLlmConfigured,
    isAllReady,
    initAll,
    refreshQqStatus,
    refreshBiliStatus,
    setQqProfile,
    setBiliProfile,
    handleLogoutQq,
    handleLogoutBili,
    saveLlmConfig,
    testLlmConnection,
    resetSystemPrompt,
  };
}
