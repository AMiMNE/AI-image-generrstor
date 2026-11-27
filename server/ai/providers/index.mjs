import { createMockProvider } from './mock.mjs';
import { createOpenAIProvider } from './openai.mjs';
import { createVolcengineProvider } from './volcengine.mjs';

let cache = null;

function looksLikeArk(base) {
  return /volces\.com|ark\.cn-beijing|volcengine/i.test(base);
}

export function getImageProvider() {
  if (cache) return cache;

  const id = String(process.env.IMAGEGEN_PROVIDER || 'auto').toLowerCase();
  const base = String(process.env.IMAGEGEN_BASE_URL || '').trim();
  const key = String(process.env.IMAGEGEN_API_KEY || process.env.ARK_API_KEY || '').trim();

  if (id === 'mock' || !key) {
    // 没 key（或显式 mock）就走本地演示，不花钱
    cache = createMockProvider();
  } else if (id === 'volcengine' || id === 'ark') {
    cache = createVolcengineProvider();
  } else if (id === 'openai') {
    cache = createOpenAIProvider();
  } else {
    // auto：看 base 是不是方舟域名，否则按 OpenAI 兼容处理
    cache = looksLikeArk(base) ? createVolcengineProvider() : createOpenAIProvider();
  }
  return cache;
}

export function imageProviderStatus() {
  const p = getImageProvider();
  return {
    id: p.id,
    label: p.label,
    model: p.model,
    configured: Boolean(p.configured),
    baseHost: p.baseHost || '',
    mock: p.id === 'mock',
    maxPerDay: Number(process.env.IMAGEGEN_MAX_PER_DAY || 40),
    apiMode: process.env.IMAGEGEN_API_MODE || 'auto',
    size: process.env.IMAGEGEN_SIZE || '1024x1024',
  };
}

export function resetImageProvider() {
  cache = null;
}
