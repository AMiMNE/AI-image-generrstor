import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { cfg, paths } from '../config.mjs';

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

let session = null;
let loading = null;
let lastLoadMs = 0;

export function modelPath() {
  return path.resolve(paths.root, cfg.matting?.modelPath || 'assets/models/birefnet.onnx');
}

export function modelAvailable() {
  try {
    return fs.statSync(modelPath()).size > 1024 * 1024;
  } catch {
    return false;
  }
}

export function modelInfo() {
  return {
    available: modelAvailable(),
    path: modelPath(),
    loaded: Boolean(session),
    loadMs: lastLoadMs,
  };
}

async function getOrt() {
  return import('onnxruntime-node');
}

export async function loadSession() {
  if (session) return session;
  if (!loading) {
    loading = (async () => {
      const t0 = Date.now();
      const ort = await getOrt();
      const threads = Math.max(1, os.cpus()?.length || 4);
      session = await ort.InferenceSession.create(modelPath(), {
        executionProviders: ['cpu'],
        intraOpNumThreads: threads,
        graphOptimizationLevel: 'all',
      });
      lastLoadMs = Date.now() - t0;
      return session;
    })().catch((err) => {
      loading = null;
      throw err;
    });
  }
  return loading;
}

/** 预加载（可选，启动时调用可避免首次请求等 2-3 秒） */
export async function warmup() {
  if (!modelAvailable()) return { ok: false, reason: 'model missing' };
  await loadSession();
  return { ok: true, loadMs: lastLoadMs };
}

function trimBounds(alpha, w, h, floor = 8) {
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (alpha[y * w + x] > floor) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  const pad = 2;
  minX = Math.max(0, minX - pad);
  minY = Math.max(0, minY - pad);
  maxX = Math.min(w - 1, maxX + pad);
  maxY = Math.min(h - 1, maxY + pad);
  return { left: minX, top: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * BiRefNet 抠图：返回与 cutoutFlood 相同的契约。
 * 输入输出都是 Buffer，调用方不关心用的是哪套算法。
 */
export async function matte(inputBuffer, { size = null } = {}) {
  const t0 = Date.now();
  const sess = await loadSession();
  const ort = await getOrt();
  const SIZE = size || cfg.matting?.size || 1024;

  const src = sharp(inputBuffer, { failOn: 'none' }).rotate().flatten({ background: '#ffffff' }).removeAlpha();
  const { data: orig, info: oi } = await src.raw().toBuffer({ resolveWithObject: true });
  const w = oi.width;
  const h = oi.height;

  const { data: small } = await sharp(inputBuffer, { failOn: 'none' })
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .resize(SIZE, SIZE, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const plane = SIZE * SIZE;
  const input = new Float32Array(plane * 3);
  for (let i = 0; i < plane; i += 1) {
    for (let c = 0; c < 3; c += 1) {
      input[c * plane + i] = (small[i * 3 + c] / 255 - MEAN[c]) / STD[c];
    }
  }

  const tensor = new ort.Tensor('float32', input, [1, 3, SIZE, SIZE]);
  const feeds = {};
  feeds[sess.inputNames[0]] = tensor;
  const out = await sess.run(feeds);
  const outKey = sess.outputNames[0];
  const raw = out[outKey].data;

  // mask 回原尺寸（窄带灰度图）
  const maskBuf = Buffer.alloc(plane);
  for (let i = 0; i < plane; i += 1) {
    maskBuf[i] = Math.max(0, Math.min(255, Math.round(raw[i] * 255)));
  }
  const { data: mdata, info: mi } = await sharp(maskBuf, { raw: { width: SIZE, height: SIZE, channels: 1 } })
    .resize(w, h, { fit: 'fill', kernel: 'linear' })
    .raw()
    .toBuffer({ resolveWithObject: true });

  // sharp 可能把单通道数据提升成 3 通道，这里按实际通道数还原成单通道 alpha
  const ch = mi.channels;
  const mask = Buffer.alloc(w * h);
  let sum = 0;
  for (let p = 0; p < w * h; p += 1) {
    const v = mdata[p * ch];
    mask[p] = v;
    sum += v;
  }

  const rgbaBuf = await sharp(orig, { raw: { width: w, height: h, channels: 3 } })
    .joinChannel(mask, { raw: { width: w, height: h, channels: 1 } })
    .png()
    .toBuffer();

  const bgRatio = 1 - sum / 255 / (w * h);
  const bounds = trimBounds(mask, w, h);
  if (!bounds) {
    return { ok: false, buffer: null, width: w, height: h, bgRatio, reason: '主体为空' };
  }

  const trimmed = await sharp(rgbaBuf).extract(bounds).png({ compressionLevel: 6 }).toBuffer();

  return {
    ok: true,
    buffer: trimmed,
    width: bounds.width,
    height: bounds.height,
    bgRatio,
    source: 'birefnet',
    ms: Date.now() - t0,
  };
}
