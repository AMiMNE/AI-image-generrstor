// 最小链路自测：上传 → 简报 → 生图 → 轮询 → 预览
// 用法：先 npm start，再 node scripts/smoke.mjs
import fs from 'node:fs';
import path from 'node:path';

const BASE = process.env.BASE || 'http://127.0.0.1:8790';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1')), '..');

async function postJson(route, body) {
  const res = await fetch(BASE + route, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const json = await res.json();
  if (!res.ok || json.ok === false) throw new Error(`${route}: ${JSON.stringify(json).slice(0, 400)}`);
  return json;
}

const health = await (await fetch(BASE + '/api/health')).json();
console.log('health:', health.app, 'templates=', health.templates, 'poster=', health.posterTemplates, 'ai=', health.ai?.provider, 'mock=', health.ai?.mock);
const config = (await (await fetch(BASE + '/api/ai/config')).json()).data;
const posterTemplateId = config.posterTemplates?.[0]?.id || 'poster-vertical-01';

const image = path.join(root, 'data/products/apple.jpg');
const ingestRes = await fetch(BASE + '/api/ingest', {
  method: 'POST',
  headers: { 'Content-Type': 'image/jpeg' },
  body: fs.readFileSync(image),
});
const ingest = await ingestRes.json();
if (!ingestRes.ok || ingest.error) throw new Error(`ingest: ${ingest.error || ingestRes.status}`);
console.log('ingest:', ingest.use, ingest.size, 'cutout=', ingest.cutoutOk);

const recognition = await postJson('/api/ai/recognize', { source: ingest.use, demand: '苹果，放到餐厅里' });
console.log('recognize:', recognition.data.recognition.name, 'source=', recognition.data.recognition.source);

const brief = await postJson('/api/ai/brief', {
  demand: '苹果，放到餐厅里，把「现摘现发」写上',
  mode: 'auto',
  source: ingest.use,
  slogan: '现摘现发',
});
console.log('brief:', brief.data.degrade, brief.data.brief.textMode, brief.data.brief.templateId, 'slogan=', brief.data.brief.slogan);

const created = await postJson('/api/ai/generate', {
  brief: brief.data.brief,
  source: ingest.use,
  textMode: brief.data.brief.textMode,
  n: 4,
});

let job;
for (let i = 0; i < 120; i += 1) {
  await new Promise((r) => setTimeout(r, 600));
  job = (await (await fetch(`${BASE}/api/ai/jobs/${created.data.id}`)).json()).data;
  if (job.status === 'done' || job.status === 'failed') break;
}
if (job.status !== 'done') throw new Error(`job ${job.status}: ${job.error}`);
console.log('job:', job.status, 'images=', job.images.length, 'cached=', job.cached);

const draft = {
  copy: brief.data.brief.copy,
  toggles: { badge: true, points: true, price: true },
  aiLabel: true,
  aiImage: { path: job.images[0].path, provider: job.provider, model: job.model, seed: 1 },
  source: ingest.use,
  brief: brief.data.brief,
  overlay: { textLayers: [], frameId: '' },
};
const previewRes = await fetch(BASE + '/api/ai/preview', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ templateId: brief.data.brief.templateId, size: '1:1', draft }),
});
if (!previewRes.ok) throw new Error(`preview ${previewRes.status}`);
fs.mkdirSync(path.join(root, 'out'), { recursive: true });
const out = path.join(root, 'out/smoke-preview.png');
fs.writeFileSync(out, Buffer.from(await previewRes.arrayBuffer()));
console.log('preview:', out);

const posterCopy = {
  ...brief.data.brief.copy,
  spec: brief.data.brief.copy.spec || '5 斤装 / 12–14 枚',
};
const posterDraft = {
  ...draft,
  copy: posterCopy,
  image: ingest.use,
  imageKind: 'cutout',
  aiImage: null,
  aiLabel: false,
};
const posterRes = await fetch(BASE + '/api/ai/preview', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ templateId: posterTemplateId, size: 'poster', draft: posterDraft }),
});
if (!posterRes.ok) throw new Error(`poster preview ${posterRes.status}`);
const posterOut = path.join(root, 'out/smoke-poster.png');
fs.writeFileSync(posterOut, Buffer.from(await posterRes.arrayBuffer()));
console.log('poster preview:', posterOut);

draft.poster = { enabled: true, templateId: posterTemplateId, copy: posterCopy, imageKind: 'cutout' };
const manifest = await postJson('/api/ai/export?format=json', { templateId: brief.data.brief.templateId, draft });
console.log('manifest:', manifest.data.files.length, 'files, poster=', manifest.data.poster?.enabled, 'ai=', manifest.data.ai.provider, 'labeled=', manifest.data.ai.label);
