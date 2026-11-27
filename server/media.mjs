import sharp from 'sharp';
import { cfg } from '../config.mjs';
import { modelAvailable, matte } from './birefnet.mjs';

// ---- 可替换点：抠图有两套实现 ----
//   cutoutFlood  : 传统算法（纯色背景泛洪），零依赖、毫秒级
//   matte        : BiRefNet 神经网络（server/birefnet.mjs），实景也能抠，但慢
//   cutout       : 调度器，按 config.matting.provider 选择，失败自动回退泛洪

let lastAiError = null;

export async function ingest(buf) {
  const meta = await sharp(buf, { failOn: 'none' }).metadata();
  // 有 alpha 就保留（PNG 透明底再上传时不能压白），没有才当普通照片处理
  const keepAlpha = Boolean(meta.hasAlpha);
  let pipeline = sharp(buf, { failOn: 'none' })
    .rotate()
    .resize(1600, 1600, { fit: 'inside', withoutEnlargement: true });

  if (!keepAlpha) pipeline = pipeline.flatten({ background: '#ffffff' });

  const out = keepAlpha
    ? await pipeline.png({ compressionLevel: 9 }).toBuffer()
    : await pipeline.jpeg({ quality: 92, chromaSubsampling: '4:4:4' }).toBuffer();

  const m2 = await sharp(out).metadata();
  return {
    buffer: out,
    width: m2.width,
    height: m2.height,
    inputFormat: meta.format,
    hadAlpha: Boolean(meta.hasAlpha),
    keptAlpha: keepAlpha,
    orientation: meta.orientation ?? 1,
    ext: keepAlpha ? 'png' : 'jpg',
  };
}

function borderColor(data, w, h, channels) {
  const samples = [];
  const push = (x, y) => {
    const i = (y * w + x) * channels;
    samples.push([data[i], data[i + 1], data[i + 2]]);
  };
  for (let x = 0; x < w; x += 4) {
    push(x, 0);
    push(x, h - 1);
  }
  for (let y = 0; y < h; y += 4) {
    push(0, y);
    push(w - 1, y);
  }
  const n = samples.length;
  const mean = samples.reduce((a, s) => [a[0] + s[0] / n, a[1] + s[1] / n, a[2] + s[2] / n], [0, 0, 0]);
  const dev =
    samples.reduce(
      (a, s) =>
        a + (Math.abs(s[0] - mean[0]) + Math.abs(s[1] - mean[1]) + Math.abs(s[2] - mean[2])) / 3 / n,
      0,
    ) || 0;
  return { mean, dev, count: n };
}

export async function cutoutFlood(buf, { tolerance = 42 } = {}) {
  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  const border = borderColor(data, w, h, channels);
  const bg = border.mean;

  // 背景必须接近纯色，否则泛洪会吃掉前景的成片区域
  if (border.dev > 26) {
    return { ok: false, bgRatio: 0, buffer: null, width: w, height: h, reason: '背景不是纯色' };
  }

  const near = (i) => {
    const d =
      Math.abs(data[i] - bg[0]) + Math.abs(data[i + 1] - bg[1]) + Math.abs(data[i + 2] - bg[2]);
    return d < tolerance * 3;
  };

  const visited = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  let sp = 0;
  const pushSeed = (x, y) => {
    const p = y * w + x;
    if (!visited[p] && near(p * channels)) {
      visited[p] = 1;
      stack[sp++] = p;
    }
  };
  for (let x = 0; x < w; x += 1) {
    pushSeed(x, 0);
    pushSeed(x, h - 1);
  }
  for (let y = 0; y < h; y += 1) {
    pushSeed(0, y);
    pushSeed(w - 1, y);
  }

  let bgCount = 0;
  while (sp > 0) {
    const p = stack[--sp];
    bgCount += 1;
    const x = p % w;
    const y = (p - x) / w;
    if (x > 0) pushSeed(x - 1, y);
    if (x < w - 1) pushSeed(x + 1, y);
    if (y > 0) pushSeed(x, y - 1);
    if (y < h - 1) pushSeed(x, y + 1);
  }

  const bgRatio = bgCount / (w * h);
  if (bgRatio < 0.02 || bgRatio > 0.97) {
    return { ok: false, bgRatio, buffer: null, width: w, height: h };
  }

  const alpha = new Uint8Array(w * h);
  for (let p = 0; p < w * h; p += 1) alpha[p] = visited[p] ? 0 : 255;

  // 3x3 均值羽化，去掉锯齿
  const soft = new Uint8Array(w * h);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      let sum = 0;
      let n = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        for (let dx = -1; dx <= 1; dx += 1) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy < 0 || yy >= h || xx < 0 || xx >= w) continue;
          sum += alpha[yy * w + xx];
          n += 1;
        }
      }
      soft[y * w + x] = Math.round(sum / n);
    }
  }

  // 找到与背景相邻的前景像素，向内 BFS 120 步，圈出「可能是投影」的带
  const depth = new Int16Array(w * h).fill(-1);
  const queue = new Int32Array(w * h);
  let qh = 0;
  let qt = 0;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = y * w + x;
      if (soft[p] === 0) continue;
      const nearBg =
        (x > 0 && soft[p - 1] === 0) ||
        (x < w - 1 && soft[p + 1] === 0) ||
        (y > 0 && soft[p - w] === 0) ||
        (y < h - 1 && soft[p + w] === 0);
      if (nearBg && depth[p] === -1) {
        depth[p] = 0;
        queue[qt++] = p;
      }
    }
  }
  const MAX_DEPTH = 120;
  while (qh < qt) {
    const p = queue[qh++];
    const d = depth[p];
    if (d >= MAX_DEPTH) continue;
    const x = p % w;
    const y = (p - x) / w;
    const push = (np) => {
      if (depth[np] === -1 && soft[np] > 0) {
        depth[np] = d + 1;
        queue[qt++] = np;
      }
    };
    if (x > 0) push(p - 1);
    if (x < w - 1) push(p + 1);
    if (y > 0) push(p - w);
    if (y < h - 1) push(p + w);
  }

  if (process.env.DEBUG_MEDIA) {
    let reached = 0;
    for (let p = 0; p < w * h; p += 1) if (depth[p] >= 0) reached += 1;
    console.log(`[cutout] bg=${bgRatio.toFixed(3)} seeds=${qt} band=${reached}`);
  }

  const rgba = Buffer.alloc(w * h * 4);
  for (let p = 0; p < w * h; p += 1) {
    let a = soft[p];
    let r = data[p * channels];
    let g = data[p * channels + 1];
    let b = data[p * channels + 2];

    // 投影：带内、低饱和、偏亮的像素，按亮度换算成半透明，贴任何底色都自然
    if (depth[p] >= 0 && a === 255) {
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      const sat = mx - mn;
      const lum = (r * 0.299 + g * 0.587 + b * 0.114);
      if (sat < 22 && lum > 150 && lum < 240) {
        a = Math.max(0, Math.min(255, Math.round(255 * Math.min(0.85, (240 - lum) / 90))));
      }
    }

    // 去白边：半透明像素是「前景 + 白底」混出来的，按 alpha 反解回前景色
    if (a > 0 && a < 255) {
      const k = a / 255;
      r = Math.max(0, Math.min(255, (r - (1 - k) * 255) / k));
      g = Math.max(0, Math.min(255, (g - (1 - k) * 255) / k));
      b = Math.max(0, Math.min(255, (b - (1 - k) * 255) / k));
    }

    rgba[p * 4] = r;
    rgba[p * 4 + 1] = g;
    rgba[p * 4 + 2] = b;
    rgba[p * 4 + 3] = a;
  }

  // 自动裁到主体边界，避免商品在画面里只占一小块
  let minX = w;
  let minY = h;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (soft[y * w + x] > 8) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  let img = sharp(rgba, { raw: { width: w, height: h, channels: 4 } });
  if (maxX > minX && maxY > minY) {
    const pad = Math.round(Math.max(maxX - minX, maxY - minY) * 0.05);
    const left = Math.max(0, minX - pad);
    const top = Math.max(0, minY - pad);
    const width = Math.min(w, maxX + pad) - left;
    const height = Math.min(h, maxY + pad) - top;
    img = img.extract({ left, top, width, height });
  }

  const out = await img.png({ compressionLevel: 9 }).toBuffer();

  return { ok: true, bgRatio, buffer: out, width: w, height: h };
}

async function laplacianVariance(buf) {
  const { data, info } = await sharp(buf)
    .greyscale()
    .resize(420, 420, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h } = info;
  let sum = 0;
  let sum2 = 0;
  let n = 0;
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const i = y * w + x;
      const v = -4 * data[i] + data[i - 1] + data[i + 1] + data[i - w] + data[i + w];
      sum += v;
      sum2 += v * v;
      n += 1;
    }
  }
  if (!n) return 0;
  const mean = sum / n;
  return Math.max(0, sum2 / n - mean * mean);
}

async function whiteRatio(buf) {
  const { data, info } = await sharp(buf)
    .resize(300, 300, { fit: 'inside' })
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width: w, height: h, channels } = info;
  let white = 0;
  for (let p = 0; p < w * h; p += 1) {
    const i = p * channels;
    if (data[i] > 238 && data[i + 1] > 238 && data[i + 2] > 238) white += 1;
  }
  return white / (w * h);
}

// 质检三档：block / warn / pass
export async function inspect(buf, { cut } = {}) {
  const meta = await sharp(buf).metadata();
  const sharpness = await laplacianVariance(buf);
  const white = await whiteRatio(buf);
  const subjectRatio = cut && cut.ok ? Number((1 - cut.bgRatio).toFixed(3)) : null;

  const metrics = {
    width: meta.width,
    height: meta.height,
    sharpness: Math.round(sharpness),
    subjectRatio,
    whiteRatio: Number(white.toFixed(3)),
  };

  const hints = [];
  let level = 'pass';

  if ((meta.width ?? 0) < 600 || (meta.height ?? 0) < 600) {
    level = 'block';
    hints.push('分辨率低于 600px，平台主图会糊；这张只能换图。');
  } else if (subjectRatio != null && subjectRatio < 0.08) {
    level = 'block';
    hints.push('几乎找不到商品主体，确认是不是拍错了。');
  }

  if (level !== 'block') {
    if (subjectRatio != null && subjectRatio < 0.7) {
      hints.push(`主图里主体只占 ${Math.round(subjectRatio * 100)}%，已自动裁到主体边界；想更满可以靠近再拍。`);
    }
    if (sharpness < 60) {
      level = 'warn';
      hints.push('画面偏软，可能有轻微手抖；能换个角度更好。');
    }
    if (white < 0.35 && (!cut || !cut.ok)) {
      level = 'warn';
      hints.push('背景比较杂，扣不干净；建议加个干净背景或换一张。');
    }
    if (!cut || !cut.ok) {
      hints.push('背景不是纯色，自动抠图没把握——已保留原图，可手动换素材背景。');
    }
  }

  if (!hints.length) hints.push('这张可以直接用。');

  return { level, metrics, hints, cutoutOk: Boolean(cut && cut.ok) };
}

export async function thumbnail(buf, size = 240) {
  return sharp(buf).resize(size, size, { fit: 'inside' }).jpeg({ quality: 82 }).toBuffer();
}

/**
 * 抠图调度器。三种模式（config.matting.provider）：
 *   flood  : 只用泛洪（毫秒级，只认纯色背景）
 *   birefnet: 只用神经网络（实景也行，但每张 10s+）
 *   auto   : 先泛洪，失败才上模型 —— 白底图仍然秒出，实景图才付 AI 的代价
 * 任何情况下模型报错都回退泛洪，保证接口不炸。
 */
export async function cutout(buf, opts = {}) {
  const provider = cfg.matting?.provider || 'auto';

  if (provider === 'birefnet') {
    if (modelAvailable()) {
      try {
        const r = await matte(buf, opts.size ? { size: opts.size } : undefined);
        if (r.ok) return { ...r, provider: 'birefnet', fallback: null };
        lastAiError = r.reason || 'empty mask';
      } catch (err) {
        lastAiError = String(err?.message || err);
      }
    }
    const r = await cutoutFlood(buf, opts);
    return { ...r, provider: 'flood', fallback: lastAiError };
  }

  const flood = await cutoutFlood(buf, opts);
  if (provider === 'flood' || flood.ok) return { ...flood, provider: 'flood', fallback: null };

  // auto：泛洪没把握时才调用模型
  if (modelAvailable()) {
    try {
      const r = await matte(buf, opts.size ? { size: opts.size } : undefined);
      if (r.ok) return { ...r, provider: 'birefnet', fallback: null, floodReason: flood.reason };
      lastAiError = r.reason || 'empty mask';
    } catch (err) {
      lastAiError = String(err?.message || err);
    }
  }

  return { ...flood, provider: 'flood', fallback: lastAiError };
}
