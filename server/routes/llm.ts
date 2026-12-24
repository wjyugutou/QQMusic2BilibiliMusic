import { Hono } from 'hono';
import type { LlmConfig, LlmTestRequest } from '../../shared/types.js';
import { testLlmConnection } from '../services/llm/matcher.js';
import { loadLlmConfig, saveLlmConfig } from '../services/storage/store.js';

export const llmRoutes = new Hono();

llmRoutes.get('/config', async (c) => {
  try {
    const config = await loadLlmConfig();
    return c.json(config);
  } catch (err) {
    const message = err instanceof Error ? err.message : '读取大模型配置失败';
    return c.json({ error: message }, 500);
  }
});

llmRoutes.put('/config', async (c) => {
  try {
    const patch = (await c.req.json()) as Partial<LlmConfig>;
    const updated = await saveLlmConfig(patch);
    return c.json(updated);
  } catch (err) {
    const message = err instanceof Error ? err.message : '保存大模型配置失败';
    return c.json({ error: message }, 400);
  }
});

llmRoutes.post('/test', async (c) => {
  try {
    let body: LlmTestRequest = {};
    try {
      body = (await c.req.json()) as LlmTestRequest;
    } catch {
      body = {};
    }

    const saved = await loadLlmConfig();
    const baseUrl =
      typeof body.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl.trim() : saved.baseUrl;
    const apiKey =
      typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : saved.apiKey;
    const model =
      typeof body.model === 'string' && body.model.trim() ? body.model.trim() : saved.model;

    const result = await testLlmConnection({ baseUrl, apiKey, model });
    return c.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : '测试大模型连通性失败';
    return c.json({ ok: false, message }, 500);
  }
});
