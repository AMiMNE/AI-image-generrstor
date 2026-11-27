import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { paths } from '../../../config.mjs';

const MIME_BY_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' };

function normalizeBase(raw) {
  let base = String(raw || '').trim().replace(/\/+$/, '');
  base = base.replace(/\/images\/(generations|edits)$/i, '');
  return base;
}

function baseCandidates(base) {
  const list = [base];
  if (!/\/v\d+(\/|$)/i.test(base)) list.push(`${base}/v1`);
  return [...new Set(list)];
}

async function fileToDataUrl(rel) {
  const abs = path.resolve(paths.root, String(rel || ''));
  if (!abs.startsWith(paths.root)) throw new Error('invalid image path');
  if (!fs.existsSync(abs)) throw new Error(`source image not found: ${rel}`);
  const meta = await sharp(abs).metadata();
  const buf = await sharp(abs)
    .rotate()
    .resize(1536, 1536, { fit: 'inside', withoutEnlargement: true })
    .toFormat(meta.hasAlpha ? 'png' : 'jpeg', meta.hasAlpha ? {} : { quality: 92 })
    .toBuffer();
  const ext = meta.hasAlpha ? 'png' : 'jpg';
  const mime = MIME_BY_EXT[ext];
  return { dataUrl: `data:${mime};base64,${buf.toString('base64')}`, mime };
}

function parseData(json, timeoutMs) {
  const items = Array.isArray(json?.data) ? json.data : [];
  return items.map((item) => {
    if (item?.b64_json) {
      return { buffer: Buffer.from(item.b64_json, 'base64'), mime: 'image/png', revised: item.revised_prompt };
    }
    if (item?.url) return { url: item.url, revised: item.revised_prompt };
    if (item?.image_url) return { url: item.image_url, revised: item.revised_prompt };
    return null;
  }).filter(Boolean);
}

async function fetchImage(url, timeoutMs) {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`下载生成图失败 HTTP ${res.status}`);
  return { buffer: Buffer.from(await res.arrayBuffer()), mime: res.headers.get('content-type') || 'image/png' };
}

function fullPrompt(prompt, negativePrompt) {
  const text = String(prompt || '').trim();
  const neg = String(negativePrompt || '').trim();
  return neg ? `${text}\n避免出现：${neg}` : text;
}

export function createOpenAIProvider() {
  const base = normalizeBase(process.env.IMAGEGEN_BASE_URL);
  const key = process.env.IMAGEGEN_API_KEY || '';
  const model = process.env.IMAGEGEN_MODEL || 'gpt-image-1';
  const apiMode = (process.env.IMAGEGEN_API_MODE || 'auto').toLowerCase();
  const timeoutMs = Number(process.env.IMAGEGEN_TIMEOUT_MS || 120000);
  const wantWatermark = process.env.IMAGEGEN_WATERMARK;
  const extra = (() => {
    try {
      return process.env.IMAGEGEN_EXTRA_JSON ? JSON.parse(process.env.IMAGEGEN_EXTRA_JSON) : {};
    } catch {
      return {};
    }
  })();

  async function requestJson(url, body) {
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` };
    const res = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`生图接口 HTTP ${res.status}: ${text.slice(0, 400)}`);
      err.status = res.status;
      err.body = text;
      // 有些兼容端点不认 response_format，去掉再试一次
      if (res.status === 400 && body.response_format && /response_format|unknown|unsupported/i.test(text)) {
        const { response_format, ...rest } = body;
        return requestJson(url, rest);
      }
      throw err;
    }
    return JSON.parse(text);
  }

  async function requestEdits(url, { prompt, n, size, dataUrl, mime }) {
    const form = new FormData();
    form.append('model', model);
    form.append('prompt', prompt);
    form.append('n', String(n));
    if (size) form.append('size', size);
    form.append('response_format', 'b64_json');
    const buf = Buffer.from(String(dataUrl).split(',')[1] || '', 'base64');
    form.append('image', new Blob([buf], { type: mime || 'image/png' }), 'source.png');
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}` },
      body: form,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`生图编辑接口 HTTP ${res.status}: ${text.slice(0, 400)}`);
      err.status = res.status;
      err.body = text;
      throw err;
    }
    return JSON.parse(text);
  }

  async function generate({ prompt, negativePrompt, size, n = 4, image, seed } = {}) {
    if (!base || !key) throw new Error('未配置生图模型：请填 IMAGEGEN_BASE_URL / IMAGEGEN_API_KEY');
    const finalPrompt = fullPrompt(prompt, negativePrompt);
    const count = Math.max(1, Math.min(4, Number(n) || 1));
    const payload = {
      model,
      prompt: finalPrompt,
      n: count,
      size,
      response_format: 'b64_json',
      ...extra,
    };
    if (seed) payload.seed = seed;
    if (wantWatermark !== undefined) payload.watermark = wantWatermark === 'true';
    let source = null;
    if (image) source = await fileToDataUrl(image);
    if (source) payload.image = source.dataUrl;

    let json = null;
    let lastErr = null;
    const bases = baseCandidates(base);

    if (apiMode !== 'edits') {
      for (const b of bases) {
        try {
          json = await requestJson(`${b}/images/generations`, payload);
          if (json) break;
        } catch (err) {
          lastErr = err;
          // 404 换 base；其它错误如果带了参考图，尝试 /images/edits
          if (err.status === 404) continue;
          if (source && (err.status === 400 || err.status === 422)) break;
          if (err.status === 401 || err.status === 403) throw err;
        }
      }
    }

    if (!json && source) {
      // 通用兜底：multipart /images/edits
      const editPayload = { prompt: finalPrompt, n: count, size, dataUrl: source.dataUrl, mime: source.mime };
      for (const b of bases) {
        try {
          json = await requestEdits(`${b}/images/edits`, editPayload);
          if (json) break;
        } catch (err) {
          lastErr = err;
          if (err.status === 404) continue;
          if (err.status === 401 || err.status === 403) throw err;
          // 有些模型不支持 n>1，逐个生成
          if (err.status === 400 && count > 1) {
            const images = [];
            for (let i = 0; i < count; i += 1) {
              const one = await requestEdits(`${b}/images/edits`, { ...editPayload, n: 1 });
              images.push(...parseData(one, timeoutMs));
            }
            json = { data: images.map((x) => (x.buffer ? { b64_json: x.buffer.toString('base64') } : { url: x.url })) };
            break;
          }
        }
      }
    }

    if (!json) throw lastErr || new Error('生图接口没有返回结果');

    const items = parseData(json, timeoutMs);
    if (!items.length) throw new Error('生图接口返回里没有图片');
    const images = [];
    for (const item of items) {
      if (item.buffer) {
        images.push({ buffer: item.buffer, mime: item.mime, revised: item.revised });
      } else if (item.url) {
        const got = await fetchImage(item.url, timeoutMs);
        images.push({ buffer: got.buffer, mime: got.mime, revised: item.revised });
      }
    }
    if (!images.length) throw new Error('生图结果为空');
    return { images, raw: { provider: 'openai-compatible', model, endpoint: 'images/generations' } };
  }

  return {
    id: 'openai',
    label: 'OpenAI 兼容',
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

export { fileToDataUrl };
