import path from 'node:path';
import fs from 'node:fs';
import sharp from 'sharp';
import { paths } from '../../config.mjs';
import { resolveDoc, SIZES } from '../../src/solver/resolve.js';
import { renderSvg } from '../../src/renderer/satori.js';
import { svgToPng } from '../../src/renderer/raster.js';
import { makeZip } from '../zip.mjs';

const SIZE_LABEL = { '1:1': '主图', '3:4': '竖版', detail: '详情', poster: '海报' };

// 文件名的商品名：优先用用户填的标题，清掉 Windows 不允许的字符；空了才回落示例档案 id
function fileBaseName(product, copy) {
  const raw = String(copy?.title || '').replace(/\s+/g, ' ').trim();
  const safe = raw
    .replace(/[\\/:*?"<>|]/g, '')
    .replace(/[.。]+$/g, '')
    .slice(0, 20)
    .trim();
  return safe || product.id || '商品';
}

// AI 海报：把生成图按 3:4 居中裁切压到 900×1200（2x 导出）
async function aiPosterPng(relPath) {
  const abs = path.join(paths.root, relPath);
  if (!fs.existsSync(abs)) return null;
  return sharp(abs)
    .resize(900, 1200, { fit: 'cover', position: 'attention' })
    .png()
    .toBuffer();
}

/**
 * 打包：只放成品图（用户勾选的尺寸 + 可选海报）。
 * manifest 默认不打包（EXPORT_META=1 才带），避免农户解压后看到无关文件。
 */
export async function buildAIExport({ product, template, posterTemplate, draft }) {
  const files = [];
  // 海报有两种引擎：ai=图像模型直接生成（默认）；template=旧的实拍抠图+模板排版（保留但页面已切断）
  const posterEngine = draft.poster?.engine === 'template' ? 'template' : 'ai';
  const aiPosterPath = posterEngine === 'ai' ? draft.poster?.path || draft.aiImages?.poster || '' : '';
  const posterEnabled = Boolean(
    draft.poster?.enabled && (posterEngine === 'ai' ? aiPosterPath : posterTemplate),
  );
  const posterDraft =
    posterEnabled && posterEngine === 'template'
      ? {
          ...draft,
          copy: draft.poster?.copy || draft.copy,
          image: draft.source,
          imageKind: draft.poster?.imageKind || 'cutout',
          aiImage: null,
          aiLabel: false,
        }
      : null;

  const baseName = fileBaseName(product, draft.copy);

  const requested = Array.isArray(draft.sizes) && draft.sizes.length ? draft.sizes : ['1:1'];
  const sizeKeys = requested.filter((k) => SIZES[k] && k !== 'poster');

  const manifest = {
    product: baseName,
    exampleProfile: product.id,
    title: draft.copy?.title || product.title,
    engine: 'ai',
    template: template.id,
    generatedAt: new Date().toISOString(),
    sizes: sizeKeys,
    poster: posterEnabled
      ? {
          enabled: true,
          engine: posterEngine,
          template: posterEngine === 'template' ? posterTemplate.id : null,
          size: '900x1200',
          aiGenerated: posterEngine === 'ai',
          source: posterEngine === 'ai' ? '图像模型生成' : '实拍抠图 + 模板排版',
          prompt: posterEngine === 'ai' ? draft.brief?.posterPrompt || '' : '',
          copy: posterDraft ? posterDraft.copy : draft.copy,
        }
      : { enabled: false },
    ai: {
      generated: Boolean(draft.aiImages && Object.keys(draft.aiImages).length),
      label: draft.aiLabel === true ? 'explicit' : 'implicit-only',
      textMode: draft.brief?.textMode || draft.textMode || 'overlay',
      slogan: draft.brief?.slogan || draft.slogan || '',
      provider: draft.aiImage?.provider || '',
      model: draft.aiImage?.model || '',
      seed: draft.aiImage?.seed ?? null,
      prompt: draft.brief?.imagePrompt || '',
      source: draft.source || '',
    },
    files: [],
  };

  for (const sizeKey of sizeKeys) {
    const doc = resolveDoc(template, product, sizeKey, draft);
    const svg = await renderSvg(doc);
    const png = svgToPng(svg, doc.w, 2);
    const label = SIZE_LABEL[sizeKey] || sizeKey;
    const name = `${baseName}_${label}_${doc.w}x${doc.h}.png`;
    files.push({ name, data: png });
    manifest.files.push({ name, size: `${doc.w}x${doc.h}@2x`, bytes: png.length, slot: sizeKey });
  }

  if (posterEnabled) {
    if (posterEngine === 'ai') {
      const png = await aiPosterPng(aiPosterPath);
      if (png) {
        const name = `${baseName}_海报_900x1200.png`;
        files.push({ name, data: png });
        manifest.files.push({ name, size: '900x1200', bytes: png.length, slot: 'poster' });
      }
    } else {
      const doc = resolveDoc(posterTemplate, product, 'poster', posterDraft);
      const svg = await renderSvg(doc);
      const png = svgToPng(svg, doc.w, 2);
      const name = `${baseName}_海报_${doc.w}x${doc.h}.png`;
      files.push({ name, data: png });
      manifest.files.push({ name, size: `${doc.w}x${doc.h}@2x`, bytes: png.length, slot: 'poster' });
    }
  }

  // 溯源信息默认不进压缩包；需要留档时设 EXPORT_META=1
  if (String(process.env.EXPORT_META || '') === '1') {
    files.push({ name: 'manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') });
  }

  return { zip: makeZip(files), manifest };
}
