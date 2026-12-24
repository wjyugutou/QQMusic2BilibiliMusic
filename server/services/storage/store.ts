import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import {
  DEFAULT_LLM_BASE_URL,
  DEFAULT_LLM_MODEL,
  DEFAULT_LLM_SYSTEM_PROMPT,
  type LlmConfig,
} from '../../../shared/types.js';

const DATA_DIR = resolve(process.cwd(), '.data');

function dataFilePath(filename: string): string {
  return resolve(DATA_DIR, filename);
}

export async function readJsonStore<T>(filename: string): Promise<T | null> {
  try {
    const raw = await readFile(dataFilePath(filename), 'utf8');
    return JSON.parse(raw) as T;
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function writeJsonStore<T>(filename: string, data: T): Promise<void> {
  const filePath = dataFilePath(filename);
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
}

export async function deleteJsonStore(filename: string): Promise<void> {
  try {
    await unlink(dataFilePath(filename));
  } catch (err) {
    if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') {
      throw err;
    }
  }
}

export const DEFAULT_LLM_CONFIG: LlmConfig = {
  baseUrl: DEFAULT_LLM_BASE_URL,
  apiKey: '',
  model: DEFAULT_LLM_MODEL,
  systemPrompt: DEFAULT_LLM_SYSTEM_PROMPT,
  batchSize: 10,
  candidateLimit: 8,
  enrichLikes: false,
};

const LLM_CONFIG_FILE = 'llm-config.json';

export async function loadLlmConfig(): Promise<LlmConfig> {
  const stored = await readJsonStore<Partial<LlmConfig>>(LLM_CONFIG_FILE);
  if (!stored) {
    return { ...DEFAULT_LLM_CONFIG };
  }
  return {
    baseUrl: typeof stored.baseUrl === 'string' && stored.baseUrl.trim() ? stored.baseUrl.trim() : DEFAULT_LLM_CONFIG.baseUrl,
    apiKey: typeof stored.apiKey === 'string' ? stored.apiKey : '',
    model: typeof stored.model === 'string' && stored.model.trim() ? stored.model.trim() : DEFAULT_LLM_CONFIG.model,
    systemPrompt:
      typeof stored.systemPrompt === 'string' && stored.systemPrompt.trim()
        ? stored.systemPrompt
        : DEFAULT_LLM_CONFIG.systemPrompt,
    batchSize: clampInt(stored.batchSize, 1, 30, DEFAULT_LLM_CONFIG.batchSize),
    candidateLimit: clampInt(stored.candidateLimit, 3, 20, DEFAULT_LLM_CONFIG.candidateLimit),
    enrichLikes: Boolean(stored.enrichLikes),
  };
}

export async function saveLlmConfig(patch: Partial<LlmConfig>): Promise<LlmConfig> {
  const current = await loadLlmConfig();
  const next: LlmConfig = {
    baseUrl:
      typeof patch.baseUrl === 'string' && patch.baseUrl.trim()
        ? patch.baseUrl.trim()
        : current.baseUrl,
    apiKey: typeof patch.apiKey === 'string' ? patch.apiKey.trim() : current.apiKey,
    model:
      typeof patch.model === 'string' && patch.model.trim()
        ? patch.model.trim()
        : current.model,
    systemPrompt:
      typeof patch.systemPrompt === 'string' && patch.systemPrompt.trim()
        ? patch.systemPrompt
        : current.systemPrompt,
    batchSize:
      patch.batchSize !== undefined
        ? clampInt(patch.batchSize, 1, 30, current.batchSize)
        : current.batchSize,
    candidateLimit:
      patch.candidateLimit !== undefined
        ? clampInt(patch.candidateLimit, 3, 20, current.candidateLimit)
        : current.candidateLimit,
    enrichLikes: patch.enrichLikes !== undefined ? Boolean(patch.enrichLikes) : current.enrichLikes,
  };
  await writeJsonStore(LLM_CONFIG_FILE, next);
  return next;
}

function clampInt(value: unknown, min: number, max: number, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}
