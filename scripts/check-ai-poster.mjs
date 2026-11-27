// 验证：brief 带 poster → 出 posterPrompt/posterTexts；generate 带 poster slot → 出海报图；export → 打包 900x1200 海报
const BASE = process.env.BASE || 'http://127.0.0.1:8791';

const post = async (p, body) => {
  const r = await fetch(`${BASE}${p}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await r.text();
  try {
    return { ok: r.ok, status: r.status, json: JSON.parse(text) };
  } catch {
    return { ok: r.ok, status: r.status, json: null, text };
  }
};

const health = await (await fetch(`${BASE}/api/health`)).json();
console.log('health:', health.provider, 'mock=', health.mock);

const brief = await post('/api/ai/brief', {
  demand: '苹果，放到餐厅桌上，高端一点，把「现摘现发」写上',
  mode: 'auto',
  source: 'data/products/apple.jpg',
  texts: { title: '烟台栖霞红富士', originLabel: '山东 · 烟台栖霞', price: '¥ 39.9' },
  poster: true,
});
const b = brief.json?.data?.brief || {};
console.log('textMode:', b.textMode);
console.log('posterTexts:', JSON.stringify(b.posterTexts));
console.log('posterPrompt 前 160 字:', String(b.posterPrompt || '').slice(0, 160));
console.log('posterPrompt 含标题/价格:', String(b.posterPrompt).includes('红富士'), String(b.posterPrompt).includes('39.9'));

const gen = await post('/api/ai/generate', {
  brief: b,
  source: 'data/products/apple.jpg',
  textMode: b.textMode,
  sizes: ['1:1', 'poster'],
});
const jobId = gen.json?.data?.id;
console.log('job:', jobId, gen.json?.data?.status);

for (let i = 0; i < 60; i += 1) {
  await new Promise((r) => setTimeout(r, 500));
  const j = await (await fetch(`${BASE}/api/ai/jobs/${jobId}`)).json();
  if (j.data.status === 'done' || j.data.status === 'failed') {
    console.log('status:', j.data.status, 'error:', j.data.error || '-');
    console.log('images:', j.data.images.map((im) => `${im.slot}:${im.width}x${im.height}`).join(' | '));
    const poster = j.data.images.find((im) => im.slot === 'poster');
    console.log('poster url:', poster?.url);

    if (poster) {
      const exp = await fetch(`${BASE}/api/ai/export`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          templateId: b.templateId,
          draft: {
            source: 'data/products/apple.jpg',
            sizes: ['1:1'],
            aiImages: { '1:1': j.data.images.find((im) => im.slot === '1:1')?.path },
            aiImage: { path: j.data.images.find((im) => im.slot === '1:1')?.path },
            copy: b.copy,
            brief: b,
            poster: { enabled: true, engine: 'ai', path: poster.path },
          },
        }),
      });
      const buf = Buffer.from(await exp.arrayBuffer());
      const fs = await import('node:fs');
      fs.writeFileSync('out/test-poster.zip', buf);
      console.log('export zip bytes:', buf.length);
    }
    break;
  }
}
