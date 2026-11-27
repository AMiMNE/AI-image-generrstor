import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, paths, ensureDirs, assertFonts } from '../config.mjs';
import { resolveDoc, SIZES } from '../src/solver/resolve.js';
import { renderSvg } from '../src/renderer/satori.js';
import { svgToPng } from '../src/renderer/raster.js';
import { runBrief } from './ai/brief.mjs';
import { createJob, getJob, jobStats, dailyUsage } from './ai/jobs.mjs';
import { buildAIExport } from './ai/export.mjs';
import { recognize } from './ai/recognize.mjs';
import { imageProviderStatus } from './ai/providers/index.mjs';
import { ingest, cutout, inspect } from './media.mjs';
import { listMaterials } from '../src/assets/materials.mjs';
import { listTextStyles } from '../src/assets/textstyles.mjs';
import { loadChipLib } from '../src/assets/chips.mjs';
import { loadCombos } from '../src/assets/combos.mjs';
import { loadFontFamilies } from '../config.mjs';
import { loadUI } from '../src/assets/uiconfig.mjs';

ensureDirs();
assertFonts();

const WEB = paths.web;
const PORT = cfg.port;
const HOST = cfg.host;

const readJson = (p) => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
// 示例档案：只在用户什么都没填时兜底（用户填的永远优先，见 brief.mjs 的 effectiveProduct）
const productFile = ['example.json', 'apple.json'].find((f) => fs.existsSync(path.join(paths.products, f)));
const product = productFile
  ? readJson(path.join(paths.products, productFile))
  : { id: 'example', title: '', originLabel: '', price: '', points: [], images: {} };

// 模板按目录签名缓存：内容或文件名一变就重读，改完刷新页面就能看到新版式，不用重启
let tplCache = { sig: '', overlay: [], poster: [] };
function templatesSig() {
  try {
    return fs
      .readdirSync(paths.templates)
      .sort()
      .map((f) => {
        try {
          return `${f}:${fs.statSync(path.join(paths.templates, f)).mtimeMs}`;
        } catch {
          return f;
        }
      })
      .join('|');
  } catch {
    return '';
  }
}
function loadTemplates() {
  const sig = templatesSig();
  if (tplCache.sig === sig) return tplCache;
  const files = fs.readdirSync(paths.templates).sort();
  const read = (re) =>
    files
      .filter((f) => re.test(f))
      .map((f) => readJson(path.join(paths.templates, f)))
      .filter(Boolean);
  tplCache = { sig, overlay: read(/^overlay-.*\.json$/i), poster: read(/^poster-.*\.json$/i) };
  return tplCache;
}
const getTemplates = () => loadTemplates().overlay;
const getPosterTemplates = () => loadTemplates().poster;
const findTemplate = (id) => [...getTemplates(), ...getPosterTemplates()].find((t) => t.id === id) || null;

async function renderPng(template, sizeKey, draft, width = null, dpr = 2) {
  const doc = resolveDoc(template, product, sizeKey, draft);
  const svg = await renderSvg(doc);
  if (!width) return { png: svgToPng(svg, doc.w, dpr), doc, svg };
  return { png: svgToPng(svg, doc.w, width / doc.w), doc, svg };
}

function send(res, code, body, type = 'application/json; charset=utf-8') {
  const buf = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(code, { 'Content-Type': type, 'Content-Length': buf.length, 'Cache-Control': 'no-store' });
  res.end(buf);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => {
      size += c.length;
      if (size > 12 * 1024 * 1024) {
        reject(new Error('body too large'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function readJsonBody(req) {
  return JSON.parse((await readBody(req)).toString('utf8') || '{}');
}

function safeDataPath(rel) {
  const value = String(rel || '');
  if (!value.startsWith('data/')) return null;
  const abs = path.resolve(paths.root, value);
  if (!abs.startsWith(paths.root) || !fs.existsSync(abs)) return null;
  return value;
}

function sanitizeAIDraft(draft = {}) {
  const out = { ...draft };
  if (out.source && !safeDataPath(out.source)) out.source = null;
  if (out.aiImage && typeof out.aiImage === 'object') {
    const p = safeDataPath(out.aiImage.path);
    out.aiImage = p ? { ...out.aiImage, path: p } : null;
  }
  if (out.aiImages && typeof out.aiImages === 'object') {
    const clean = {};
    for (const [slot, p] of Object.entries(out.aiImages)) {
      const safe = safeDataPath(p);
      if (safe) clean[slot] = safe;
    }
    out.aiImages = clean;
  }
  // 海报：ai=图像模型生成的图；template=旧的模板排版（页面已切断，保留兼容）
  if (out.poster && typeof out.poster === 'object') {
    const posterPath = safeDataPath(out.poster.path);
    out.poster = {
      ...out.poster,
      engine: out.poster.engine === 'template' ? 'template' : 'ai',
      path: posterPath || null,
    };
  }
  return out;
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

function serveStatic(res, base, rel) {
  const p = path.join(base, rel);
  if (!p.startsWith(base) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) {
    send(res, 404, 'not found', 'text/plain; charset=utf-8');
    return;
  }
  const ext = path.extname(p).toLowerCase();
  const buf = fs.readFileSync(p);
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Content-Length': buf.length });
  res.end(buf);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);
  const p = url.pathname;

  try {
    if (p === '/' || p === '/studio' || p === '/index.html') {
      serveStatic(res, WEB, 'studio.html');
      return;
    }

    if (p.startsWith('/web/')) {
      serveStatic(res, WEB, p.slice(5));
      return;
    }

    if (p.startsWith('/data/')) {
      serveStatic(res, paths.data, p.slice(6));
      return;
    }

    if (p.startsWith('/assets/materials/')) {
      serveStatic(res, path.join(paths.root, 'assets/materials'), p.slice('/assets/materials/'.length));
      return;
    }

    if (p === '/api/health') {
      const ai = imageProviderStatus();
      send(res, 200, {
        ok: true,
        app: 'ai-studio',
        templates: getTemplates().length,
        posterTemplates: getPosterTemplates().length,
        fonts: [cfg.fontRegular, cfg.fontBold],
        textModel: { configured: Boolean(cfg.model.base && cfg.model.key), name: cfg.model.name },
        vision: {
          configured: Boolean(process.env.VISION_BASE_URL && process.env.VISION_API_KEY && process.env.VISION_MODEL),
          model: process.env.VISION_MODEL || '',
        },
        ai: { provider: ai.id, mock: ai.mock, configured: ai.configured, model: ai.model },
      });
      return;
    }

    // 装饰调试页（/web/decor-lab.html）用：列出可以拿来试编辑的图片，不触发任何生图
    if (p === '/api/ai/samples') {
      const out = [];
      const pushFile = (rel, label, kind) => {
        try {
          const st = fs.statSync(path.join(paths.root, rel));
          if (st.isFile()) out.push({ path: rel, label, kind, mtime: st.mtimeMs });
        } catch {
          /* 文件没了就跳过 */
        }
      };

      // 1) 已生成的任务图（最新任务在前，最多 12 个任务）
      if (fs.existsSync(paths.aiJobs)) {
        const jobs = fs
          .readdirSync(paths.aiJobs, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => ({ id: d.name, t: fs.statSync(path.join(paths.aiJobs, d.name)).mtimeMs }))
          .sort((a, b) => b.t - a.t)
          .slice(0, 12);
        for (const job of jobs) {
          const dir = path.join(paths.aiJobs, job.id);
          for (const f of fs.readdirSync(dir)) {
            if (!/\.(png|jpe?g)$/i.test(f)) continue;
            pushFile(path.posix.join('data/ai/jobs', job.id, f), `${job.id} · ${f}`, 'job');
          }
        }
      }

      // 2) 上传过的抠图
      if (fs.existsSync(paths.uploads)) {
        fs.readdirSync(paths.uploads)
          .filter((f) => /^cut-.*\.png$/i.test(f))
          .map((f) => ({ f, t: fs.statSync(path.join(paths.uploads, f)).mtimeMs }))
          .sort((a, b) => b.t - a.t)
          .slice(0, 8)
          .forEach((it) => pushFile(path.posix.join('data/uploads', it.f), `上传 · ${it.f}`, 'upload'));
      }

      // 3) 示例商品图
      if (fs.existsSync(paths.products)) {
        for (const f of fs.readdirSync(paths.products)) {
          if (/\.(png|jpe?g)$/i.test(f)) pushFile(path.posix.join('data/products', f), `示例 · ${f}`, 'product');
        }
      }

      out.sort((a, b) => b.mtime - a.mtime);
      send(res, 200, { ok: true, data: out.map((it) => ({ path: it.path, label: it.label, kind: it.kind })) });
      return;
    }

    if (p === '/api/ingest' && req.method === 'POST') {      const buf = await readBody(req);
      try {
        const ing = await ingest(buf);
        const cut = await cutout(ing.buffer);
        const qc = await inspect(ing.buffer, { cut });
        const ts = Date.now();
        const orig = `data/uploads/orig-${ts}.${ing.ext}`;
        const cutPath = cut.ok ? `data/uploads/cut-${ts}.png` : null;
        fs.writeFileSync(path.join(paths.root, orig), ing.buffer);
        if (cutPath) fs.writeFileSync(path.join(paths.root, cutPath), cut.buffer);
        send(res, 200, {
          ...qc,
          original: orig,
          cutout: cutPath,
          use: cutPath || orig,
          sourceFormat: ing.inputFormat,
          size: `${ing.width}x${ing.height}`,
        });
      } catch (err) {
        send(res, 400, { error: `无法解析这张图（${err.message}）。HEIC 请先转成 JPG。` });
      }
      return;
    }

    if (p === '/api/ai/config') {
      // 只读一次文件：词库、品类、分组、推荐组合共用同一份
      const chipLib = loadChipLib();
      send(res, 200, {
        ok: true,
        data: {
          product,
          sizes: Object.keys(SIZES).filter((k) => k !== 'poster'),
          posterSize: 'poster',
          templates: getTemplates().map((t) => ({ id: t.id, name: t.name, tags: t.tags || [], family: t.family || 'overlay' })),
          posterTemplates: getPosterTemplates().map((t) => ({ id: t.id, name: t.name, tags: t.tags || [] })),
          textStyles: listTextStyles(),
          materials: listMaterials(),
          chips: chipLib.chips,
          chipCategories: chipLib.categories,
          chipGroups: chipLib.groups,
          combos: loadCombos(chipLib.chips),
          fonts: (() => {
            const m = new Map();
            for (const f of loadFontFamilies()) if (!m.has(f.id)) m.set(f.id, { id: f.id, label: f.label });
            return [...m.values()];
          })(),
          ui: loadUI(),
          imageProvider: imageProviderStatus(),
          textModel: { configured: Boolean(cfg.model.base && cfg.model.key), name: cfg.model.name },
          vision: {
            configured: Boolean(process.env.VISION_BASE_URL && process.env.VISION_API_KEY && process.env.VISION_MODEL),
            model: process.env.VISION_MODEL || '',
          },
          limits: { n: 4, maxPerDay: dailyUsage().max, usedToday: dailyUsage().used },
        },
      });
      return;
    }

    if (p === '/api/ai/brief' && req.method === 'POST') {
      const body = await readJsonBody(req);
      // 照片识别结果只有来自视觉模型才算数；档案兜底的 recognition.source === 'profile' 直接丢掉
      const recRaw = body.recognition && typeof body.recognition === 'object' && body.recognition.source !== 'profile'
        ? body.recognition
        : {};
      const recognition = {
        name: String(recRaw.name || '').slice(0, 30),
        category: String(recRaw.category || '').slice(0, 20),
        origin: String(recRaw.origin || '').slice(0, 30),
        spec: String(recRaw.spec || '').slice(0, 20),
        price: String(recRaw.price || '').slice(0, 20),
        sellingPoints: (Array.isArray(recRaw.sellingPoints) ? recRaw.sellingPoints : [])
          .map((p) => String(p || '').slice(0, 20))
          .filter(Boolean)
          .slice(0, 3),
      };
      const out = await runBrief({
        product,
        demand: String(body.demand || '').slice(0, 800),
        mode: ['auto', 'in_image', 'overlay'].includes(body.mode) ? body.mode : 'auto',
        source: safeDataPath(body.source),
        sloganHint: String(body.slogan || '').slice(0, 24),
        texts: {
          title: String(body.texts?.title || '').slice(0, 30),
          originLabel: String(body.texts?.originLabel || '').slice(0, 30),
          price: String(body.texts?.price || '').slice(0, 20),
        },
        recognition,
        wantPoster: Boolean(body.poster),
        allowedTemplates: getTemplates().map((t) => t.id),
        allowedStyles: listTextStyles().map((s) => s.id),
      });
      send(res, 200, { ok: true, data: out });
      return;
    }

    if (p === '/api/ai/recognize' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const source = safeDataPath(body.source);
      if (!source) return send(res, 400, { ok: false, error: '请先上传一张原图' });
      const out = await recognize({
        source,
        product,
        demand: String(body.demand || '').slice(0, 800),
      });
      send(res, 200, { ok: true, data: out });
      return;
    }

    if (p === '/api/ai/generate' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const source = safeDataPath(body.source);
      if (!source) return send(res, 400, { ok: false, error: '请先上传一张原图' });
      if (!body.brief || typeof body.brief !== 'object') return send(res, 400, { ok: false, error: '缺少设计简报（brief）' });
      const job = createJob({
        brief: body.brief,
        source,
        textMode: (body.textMode || body.brief.textMode) === 'in_image' ? 'in_image' : 'overlay',
        n: Number(body.n) || 4,
        sizes: body.sizes,
      });
      send(res, 202, { ok: true, data: { id: job.id, status: job.status } });
      return;
    }

    if (p.startsWith('/api/ai/jobs/') && req.method === 'GET') {
      const id = decodeURIComponent(p.slice('/api/ai/jobs/'.length));
      if (!/^ai-[a-z0-9-]+$/i.test(id)) return send(res, 400, { ok: false, error: '非法任务 id' });
      const job = getJob(id);
      if (!job) return send(res, 404, { ok: false, error: '任务不存在' });
      send(res, 200, { ok: true, data: job });
      return;
    }

    if (p === '/api/ai/stats') {
      send(res, 200, { ok: true, data: jobStats() });
      return;
    }

    if (p === '/api/ai/preview' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const tpl = findTemplate(body.templateId) || getTemplates()[0];
      if (!tpl) return send(res, 404, { ok: false, error: '没有可用的 AI 浮层模板' });
      const sizeKey = body.size && SIZES[body.size] ? body.size : '1:1';
      const draft = sanitizeAIDraft(body.draft || {});
      const t0 = Date.now();
      const { png, doc } = await renderPng(tpl, sizeKey, draft, 720);
      res.setHeader('X-Render-Ms', String(Date.now() - t0));
      res.setHeader('X-Warnings', encodeURIComponent(JSON.stringify(doc.warnings)));
      send(res, 200, png, 'image/png');
      return;
    }

    if (p === '/api/ai/export' && req.method === 'POST') {
      const body = await readJsonBody(req);
      const tpl = findTemplate(body.templateId) || getTemplates()[0];
      if (!tpl) return send(res, 404, { ok: false, error: '没有可用的 AI 浮层模板' });
      // 主图和海报是两套模板；客户端误传海报 id 时，主图仍用浮层模板
      const mainTemplate = tpl.family === 'poster' ? getTemplates()[0] : tpl;
      const draft = sanitizeAIDraft(body.draft || {});
      const { zip, manifest } = await buildAIExport({ product, template: mainTemplate, posterTemplate: getPosterTemplates()[0] || null, draft });
      if (url.searchParams.get('format') === 'json') {
        send(res, 200, { ok: true, data: manifest });
        return;
      }
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${product.id}-ai-pack.zip"`,
        'Content-Length': zip.length,
      });
      res.end(zip);
      return;
    }

    send(res, 404, { ok: false, error: 'not found' });
  } catch (err) {
    console.error(err);
    send(res, 500, { ok: false, error: String(err?.message || err) });
  }
});

server.listen(PORT, HOST, () => {
  console.log('AI 商品图工作台');
  console.log(`  地址：http://${HOST}:${PORT}`);
  console.log(`  浮层模板：${getTemplates().length} 个｜海报模板：${getPosterTemplates().length} 个｜字体：${cfg.fontRegular} / ${cfg.fontBold}`);
  console.log(`  文案模型：${cfg.model.base ? cfg.model.name : '未配置（规则兜底）'}`);
});
