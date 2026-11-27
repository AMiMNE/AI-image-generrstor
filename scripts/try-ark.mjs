// 真调一次方舟，验证 provider 与参数（会花一点钱：一张 2K 图）
import fs from 'node:fs';
import sharp from 'sharp';
import { createVolcengineProvider } from '../server/ai/providers/volcengine.mjs';

const t0 = Date.now();
const provider = createVolcengineProvider();
if (!provider.configured) {
  console.error('provider 未配置：检查 IMAGEGEN_API_KEY');
  process.exit(1);
}

const prompt = '把图中的苹果放到浅灰色无缝背景上，柔和侧光，商业产品摄影，主体居中，画面干净，不要添加任何文字。';
const source = process.env.TRY_IMAGE || 'data/uploads/cut-1795411706755.png';

try {
  const out = await provider.generate({
    prompt,
    negativePrompt: '文字、水印、logo、多余水果、变形',
    size: '2K',
    n: 1,
    image: source,
  });
  const img = out.images[0];
  const meta = await sharp(img.buffer).metadata();
  const { data, info } = await sharp(img.buffer).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let transparent = 0;
  for (let p = 0; p < info.width * info.height; p += 1) {
    if (data[p * 4 + 3] < 250) transparent += 1;
  }
  fs.writeFileSync('out/ark-real.png', img.buffer);
  console.log(JSON.stringify({
    ok: true,
    ms: Date.now() - t0,
    bytes: img.buffer.length,
    size: `${meta.width}x${meta.height}`,
    format: meta.format,
    hasAlpha: Boolean(meta.hasAlpha),
    transparentRatio: +(transparent / (info.width * info.height)).toFixed(3),
    raw: out.raw,
  }, null, 2));
} catch (err) {
  console.error('FAIL', err.status || '', String(err.message).slice(0, 600));
  process.exit(1);
}
