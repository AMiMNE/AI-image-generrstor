import path from 'node:path';
import { paths } from '../../../config.mjs';
import { fileToDataUrl } from './openai.mjs';

/**
 * 火山方舟（Volcengine Ark）图片生成 provider。
 *
 * 上游接口：POST https://ark.cn-beijing.volces.com/api/v3/images/generations
 * 认证：Authorization: Bearer $ARK_API_KEY
 * 模型：doubao-seedream-5-5-261028（Seedream 5.5）
 *
 * 和 OpenAI 版的差异（这些是写专用 provider 而不是复用 openai.mjs 的原因）：
 *   1. size 推荐用分辨率档位（1K / 1.5K / 2K），或宽x高（总像素 921600~4624220，宽高比 1/16~16）；
 *   2. 参考图走同一个 `image` 字段（URL 或 data URL），没有 /images/edits 那一套；
 *   3. 多图靠 sequential_image_generation，不是 `n`；
 *   4. 默认返回 url，需要我们自己下载。
 */

const DEFAULT_BASE = 'https://ark.cn-beijing.volces.com/api/v3';
const DEFAULT_MODEL = 'doubao-seedream-5-5-261028';
const MIN_PIXELS = 921600;
const MAX_PIXELS = 4624220;

function normalizeBase(raw) {
  let base = String(raw || DEFAULT_BASE).trim().replace(/\/+$/, '');
  base = base.replace(/\/images\/(generations|edits)$/i, '');
  if (!/\/api\/v\d+$/i.test(base) && !/\/v\d+$/i.test(base)) base = `${base}/api/v3`;
  return base;
}

function pickSize(raw) {
  const size = String(raw || '').trim();
  if (/^(1k|1\.5k|2k)$/i.test(size)) return size.toUpperCase().replace('1.5K', '1.5K');
  const m = /^(\d+)\s*[x×]\s*(\d+)$/i.exec(size);
  if (m) {
    const w = Number(m[1]);
    const h = Number(m[2]);
    const pixels = w * h;
    const ratio = w / h;
    if (pixels >= MIN_PIXELS && pixels <= MAX_PIXELS && ratio >= 1 / 16 && ratio <= 16) return `${w}x${h}`;
  }
  // 我方模板的 800x800 等尺寸不满足方舟的最小像素，退回档位由模型自己决定
  return '2K';
}

async function download(url, timeoutMs) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`下载生成图失败 HTTP ${res.status}`);
  return {
    buffer: Buffer.from(await res.arrayBuffer()),
    mime: res.headers.get('content-type') || 'image/png',
  };
}

export function createVolcengineProvider() {
  const base = normalizeBase(process.env.IMAGEGEN_BASE_URL);
  const key = process.env.IMAGEGEN_API_KEY || process.env.ARK_API_KEY || '';
  const model = process.env.IMAGEGEN_MODEL || DEFAULT_MODEL;
  const timeoutMs = Number(process.env.IMAGEGEN_TIMEOUT_MS || 120000);
  const wantWatermark = process.env.IMAGEGEN_WATERMARK;
  const outputFormat = process.env.IMAGEGEN_ARK_FORMAT || 'png';
  const multi = String(process.env.IMAGEGEN_ARK_MULTI || '').toLowerCase() === 'true';
  const extra = (() => {
    try {
      return process.env.IMAGEGEN_EXTRA_JSON ? JSON.parse(process.env.IMAGEGEN_EXTRA_JSON) : {};
    } catch {
      return {};
    }
  })();

  async function generate({ prompt, negativePrompt, size, n = 1, image, seed } = {}) {
    if (!base || !key) throw new Error('未配置火山方舟：请填 IMAGEGEN_BASE_URL / IMAGEGEN_API_KEY');

    const text = String(prompt || '').trim();
    const neg = String(negativePrompt || '').trim();
    // 方舟没有独立的 negative 字段，用自然语言追加（提示词建议 ≤300 字）
    const finalPrompt = (neg ? `${text}\n避免出现：${neg}` : text).slice(0, 1200);

    const body = {
      model,
      prompt: finalPrompt,
      size: pickSize(size || process.env.IMAGEGEN_SIZE),
      response_format: process.env.IMAGEGEN_ARK_RESPONSE || 'url',
      output_format: outputFormat,
      ...extra,
    };
    if (seed) body.seed = seed;
    if (wantWatermark !== undefined) body.watermark = wantWatermark === 'true';
    if (image) {
      const src = await fileToDataUrl(image);
      body.image = src.dataUrl;
    }
    // 我方页面只采用第一张；确实要一次多张时才打开多图参数
    if (multi && Number(n) > 1) {
      body.sequential_image_generation = 'auto';
      body.sequential_image_generation_options = { max_images: Math.min(4, Number(n)) };
    }

    // 方舟对突发流量有保护（429 RequestBurstTooFast），退避重试几次再放弃
    const backoff = [8000, 20000, 40000];
    let res;
    let raw = '';
    for (let attempt = 0; attempt <= backoff.length; attempt += 1) {
      res = await fetch(`${base}/images/generations`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
      raw = await res.text();
      if (res.status !== 429) break;
      if (attempt === backoff.length) break;
      await new Promise((r) => setTimeout(r, backoff[attempt]));
    }

    if (!res.ok) {
      const err = new Error(
        res.status === 429
          ? `方舟限流 429（突发保护，需放缓请求或提高账户配额）：${raw.slice(0, 300)}`
          : `方舟生图 HTTP ${res.status}: ${raw.slice(0, 400)}`,
      );
      err.status = res.status;
      err.body = raw;
      throw err;
    }

    let json;
    try {
      json = JSON.parse(raw);
    } catch {
      throw new Error(`方舟返回不是 JSON：${raw.slice(0, 200)}`);
    }

    const items = Array.isArray(json?.data) ? json.data : [];
    const images = [];
    for (const item of items) {
      if (item?.b64_json) {
        images.push({ buffer: Buffer.from(item.b64_json, 'base64'), mime: 'image/png' });
      } else if (item?.url) {
        const got = await download(item.url, timeoutMs);
        images.push({ buffer: got.buffer, mime: got.mime });
      }
      if (!multi) break; // 默认只要一张
    }
    if (!images.length) throw new Error('方舟返回里没有图片');

    return {
      images,
      raw: { provider: 'volcengine-ark', model, endpoint: 'images/generations', size: body.size },
    };
  }

  return {
    id: 'volcengine',
    label: '火山方舟 Seedream',
    model,
    configured: Boolean(base && key),
    baseHost: (() => {
      try {
        return new URL(base).host;
      } catch {
        return base;
      }
    })(),
    generate,
  };
}

export { pickSize };
export const ARK_DEFAULTS = { base: DEFAULT_BASE, model: DEFAULT_MODEL };
