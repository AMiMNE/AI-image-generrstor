import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import sharp from 'sharp';
import { paths } from '../../config.mjs';
import { getImageProvider, imageProviderStatus } from './providers/index.mjs';

const jobs = new Map();
const queue = [];
let active = 0;
const MAX_CONCURRENCY = Math.max(1, Number(process.env.IMAGEGEN_CONCURRENCY || 2));

// 每个导出尺寸对应的生图尺寸（方舟要求：总像素 921600~4624220，宽高比 1/16~16）
const ARK_SIZE_BY_SLOT = {
  '1:1': '1440x1440',
  '3:4': '1152x1536',
  detail: '1080x2016',
  poster: '1152x1536', // 海报也是 3:4，但用独立提示词（posterPrompt）
};
const VALID_SLOTS = Object.keys(ARK_SIZE_BY_SLOT);

function normalizeSizes(input) {
  const list = (Array.isArray(input) ? input : []).filter((s) => VALID_SLOTS.includes(s));
  return list.length ? [...new Set(list)] : ['1:1'];
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function jobDir(id) {
  return path.join(paths.aiJobs, id);
}

function writeMeta(job) {
  const dir = jobDir(job.id);
  ensureDir(dir);
  const { id, status, createdAt, startedAt, finishedAt, brief, source, textMode, n, provider, model, images, error, cached, ms, cacheKey, prompt, negativePrompt } = job;
  fs.writeFileSync(
    path.join(dir, 'meta.json'),
    JSON.stringify({ id, status, createdAt, startedAt, finishedAt, brief, source, textMode, n, provider, model, images, error, cached, ms, cacheKey, prompt, negativePrompt }, null, 2),
    'utf8',
  );
}

function todayKey(iso) {
  const d = new Date(iso || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function maxPerDay() {
  return Math.max(1, Number(process.env.IMAGEGEN_MAX_PER_DAY || 40));
}

// 今日已用量：按「张」统计，只算真正出图成功的任务（2026-11-27 修）
// 旧逻辑按任务数、且把失败的（包括被自己限额拒绝的）也算进去，越重试越满、当天自锁。
function dailyCount() {
  try {
    const now = todayKey();
    return fs
      .readdirSync(paths.aiJobs, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        try {
          return JSON.parse(fs.readFileSync(path.join(paths.aiJobs, d.name, 'meta.json'), 'utf8'));
        } catch {
          return null;
        }
      })
      .filter((m) => m && m.provider !== 'mock' && !m.cached && m.status === 'done' && todayKey(m.createdAt) === now)
      .reduce((sum, m) => sum + Math.max(1, (m.images || []).length), 0);
  } catch {
    return 0;
  }
}

/** 给 /api/ai/config 用：今日已用张数 + 上限 */
export function dailyUsage() {
  return { used: dailyCount(), max: maxPerDay() };
}

function hashOf(parts) {
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex');
}

function sourceStamp(source) {
  if (!source) return 'none';
  try {
    const abs = path.resolve(paths.root, source);
    const st = fs.statSync(abs);
    return `${source}:${st.size}:${Math.round(st.mtimeMs)}`;
  } catch {
    return source;
  }
}

function publicJob(job) {
  return {
    id: job.id,
    status: job.status,
    createdAt: job.createdAt,
    finishedAt: job.finishedAt || null,
    provider: job.provider,
    model: job.model,
    cached: Boolean(job.cached),
    ms: job.ms || null,
    textMode: job.textMode,
    error: job.error || null,
    brief: job.brief || null,
    images: (job.images || []).map((img, index) => ({
      index,
      slot: img.slot || '1:1',
      path: img.path,
      url: `/${img.path}`,
      width: img.width || null,
      height: img.height || null,
      textInImage: Boolean(job.brief?.textInImage),
    })),
    sizes: job.sizes || ['1:1'],
  };
}

function processQueue() {
  while (active < MAX_CONCURRENCY && queue.length) {
    const job = queue.shift();
    active += 1;
    runJob(job).finally(() => {
      active -= 1;
      processQueue();
    });
  }
}

async function runJob(job) {
  const provider = getImageProvider();
  job.provider = provider.id;
  job.model = provider.model || '';
  job.status = 'running';
  job.startedAt = Date.now();
  writeMeta(job);

  try {
    // 用户勾了哪些尺寸就只出哪些尺寸的图（不再先出一张再裁）
    const slots = Array.isArray(job.sizes) && job.sizes.length ? job.sizes : ['1:1'];

    // 额度按「张」算：已用 + 这次要出的张数 超过上限就不跑（2026-11-27 改）
    if (provider.id !== 'mock') {
      const max = maxPerDay();
      const used = dailyCount();
      if (used + slots.length > max) {
        const err = new Error(
          `今日生图额度不够了：已用 ${used} / 上限 ${max} 张，这次要 ${slots.length} 张。明天再试，或调高 IMAGEGEN_MAX_PER_DAY`,
        );
        err.code = 'LIMIT';
        throw err;
      }
    }

    const sizeFor = (slot) => ARK_SIZE_BY_SLOT[slot] || process.env.IMAGEGEN_SIZE || '1024x1024';
    const seed = Number(process.env.IMAGEGEN_SEED || Math.floor(Math.random() * 1e6));
    const cacheKey = hashOf([
      provider.id,
      provider.model || '',
      job.brief?.imagePrompt || '',
      job.brief?.negativePrompt || '',
      slots.includes('poster') ? job.brief?.posterPrompt || '' : '',
      slots.join(','),
      sizeFor(slots[0]),
      sourceStamp(job.source),
      job.textMode,
      job.brief?.slogan || '',
    ]);
    job.cacheKey = cacheKey;

    const cacheDir = path.join(paths.aiCache, cacheKey);
    if (fs.existsSync(path.join(cacheDir, 'meta.json'))) {
      const meta = JSON.parse(fs.readFileSync(path.join(cacheDir, 'meta.json'), 'utf8'));
      job.images = (meta.images || []).map((img) => ({
        slot: img.slot || '1:1',
        path: img.path,
        width: img.width,
        height: img.height,
      }));
      job.cached = true;
      job.status = 'done';
      job.finishedAt = Date.now();
      job.ms = 0;
      writeMeta(job);
      return;
    }

    const dir = jobDir(job.id);
    ensureDir(dir);
    const saved = [];
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i];
      // 海报用独立的 posterPrompt（竖版排版 + 要写的字），其余尺寸沿用 imagePrompt
      const prompt = slot === 'poster'
        ? job.promptOverrides?.poster || job.brief?.posterPrompt || job.brief?.imagePrompt || ''
        : job.promptOverrides?.[slot] || job.brief?.imagePrompt || '';
      const result = await provider.generate({
        prompt,
        // 海报有专门的负面词（别把"文字遮挡商品"这类说反了）
        negativePrompt: slot === 'poster'
          ? job.brief?.posterNegativePrompt || job.brief?.negativePrompt || ''
          : job.brief?.negativePrompt || '',
        size: sizeFor(slot),
        n: 1,
        image: job.source,
        seed: seed + i,
        textMode: slot === 'poster' ? 'in_image' : job.textMode,
        slogan: job.brief?.slogan || '',
      });
      const item = result.images[0];
      if (!item) throw new Error(`尺寸 ${slot} 没有返回图片`);
      const ext = /jpe?g/i.test(item.mime || '') ? 'jpg' : 'png';
      const rel = `data/ai/jobs/${job.id}/${slot.replace(':', 'x')}.${ext}`;
      fs.writeFileSync(path.join(paths.root, rel), item.buffer);
      const meta = await sharp(item.buffer).metadata();
      saved.push({ slot, path: rel, width: meta.width, height: meta.height, seed: item.seed || seed + i });
    }
    job.images = saved;
    job.status = 'done';
    job.finishedAt = Date.now();
    job.ms = job.finishedAt - job.startedAt;
    writeMeta(job);

    // 缓存一份，重复风格不再扣费
    try {
      ensureDir(cacheDir);
      const cached = { images: [], provider: provider.id, model: provider.model, createdAt: new Date().toISOString() };
      for (let i = 0; i < saved.length; i += 1) {
        const ext = path.extname(saved[i].path);
        const rel = `data/ai/cache/${cacheKey}/${i + 1}${ext}`;
        fs.copyFileSync(path.join(paths.root, saved[i].path), path.join(paths.root, rel));
        cached.images.push({ slot: saved[i].slot, path: rel, width: saved[i].width, height: saved[i].height });
      }
      fs.writeFileSync(path.join(cacheDir, 'meta.json'), JSON.stringify(cached, null, 2), 'utf8');
    } catch (err) {
      // 缓存失败不影响出图
      console.warn('[ai] cache write failed:', err.message);
    }
  } catch (err) {
    job.status = 'failed';
    job.error = String(err?.message || err);
    job.finishedAt = Date.now();
    job.ms = job.finishedAt - job.startedAt;
    if (err?.code === 'LIMIT') {
      // 被自己的额度挡下的任务不留痕：否则它会占掉当天统计，重试一次又 +1，额度永远回不来
      try {
        fs.rmSync(jobDir(job.id), { recursive: true, force: true });
      } catch {
        /* 删不掉也不影响出图 */
      }
      return;
    }
    writeMeta(job);
  }
}

export function createJob({ brief, source = null, textMode = 'overlay', n = 4, sizes = null }) {
  const id = `ai-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
  const job = {
    id,
    status: 'queued',
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    brief,
    source,
    textMode,
    sizes: normalizeSizes(sizes),
    n: Math.max(1, Math.min(4, Number(n) || 4)),
    provider: imageProviderStatus().id,
    model: imageProviderStatus().model,
    images: [],
    error: null,
    cached: false,
    ms: null,
    cacheKey: null,
    prompt: brief?.imagePrompt || '',
    negativePrompt: brief?.negativePrompt || '',
  };
  jobs.set(id, job);
  writeMeta(job);
  queue.push(job);
  processQueue();
  return job;
}

export function getJob(id) {
  if (jobs.has(id)) return publicJob(jobs.get(id));
  const file = path.join(jobDir(id), 'meta.json');
  if (fs.existsSync(file)) {
    try {
      return publicJob(JSON.parse(fs.readFileSync(file, 'utf8')));
    } catch {
      return null;
    }
  }
  return null;
}

export function jobStats() {
  return {
    active,
    queued: queue.length,
    today: dailyCount(), // 今日已用张数
    max: maxPerDay(),
    provider: imageProviderStatus(),
  };
}
