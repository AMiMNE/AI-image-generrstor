import { renderSvg } from '../../../src/renderer/satori.js';
import { svgToPng } from '../../../src/renderer/raster.js';
import { layoutText } from '../../../src/solver/text.js';

const THEMES = [
  { bg: '#1F3A2E', circle: '#E9A05C', circle2: '#7FB069', ink: '#F7F2E8' },
  { bg: '#2E2A24', circle: '#D9C7A7', circle2: '#B04A18', ink: '#F7F2E8' },
  { bg: '#3A2420', circle: '#E9A05C', circle2: '#F2D7B6', ink: '#FFF7EC' },
  { bg: '#1B2A33', circle: '#8FB8A8', circle2: '#E9A05C', ink: '#F7F2E8' },
];

function sizeOf(size) {
  const m = /^(\d{2,4})\s*[x×]\s*(\d{2,4})$/i.exec(String(size || ''));
  if (m) return { w: Number(m[1]), h: Number(m[2]) };
  return { w: 1536, h: 1536 };
}

function buildDoc({ w, h, theme, source, textMode, slogan }) {
  const W = w;
  const H = h;
  const ops = [];

  // 背景上的光斑，让 mock 看起来像实景底图
  ops.push({ kind: 'rect', x: -0.10 * W, y: -0.08 * H, w: 0.55 * W, h: 0.55 * W, fill: theme.circle, opacity: 0.10, radius: 999 });
  ops.push({ kind: 'rect', x: 0.62 * W, y: 0.58 * H, w: 0.55 * W, h: 0.55 * W, fill: theme.circle2, opacity: 0.10, radius: 999 });
  ops.push({ kind: 'rect', x: 0.48 * W, y: -0.18 * H, w: 0.40 * W, h: 0.40 * W, fill: '#FFFFFF', opacity: 0.05, radius: 999 });

  if (source) {
    // 商品下方一块柔和阴影，避免完全悬浮
    ops.push({
      kind: 'rect',
      x: 0.26 * W,
      y: 0.74 * H,
      w: 0.48 * W,
      h: 0.075 * H,
      fill: 'rgba(0,0,0,0.28)',
      opacity: 1,
      radius: 999,
    });
    ops.push({
      kind: 'image',
      src: source,
      x: 0.14 * W,
      y: 0.10 * H,
      w: 0.72 * W,
      h: 0.66 * H,
      fit: 'contain',
      radius: 26,
      opacity: 1,
    });
  } else {
    ops.push({
      kind: 'rect',
      x: 0.18 * W,
      y: 0.16 * H,
      w: 0.64 * W,
      h: 0.62 * H,
      fill: theme.circle,
      opacity: 0.16,
      radius: 32,
    });
  }

  if (textMode === 'in_image' && slogan) {
    const size = Math.round(W * 0.052);
    const maxW = W * 0.46;
    const layout = layoutText({
      text: slogan,
      maxW,
      maxH: H * 0.18,
      sizes: [size],
      lineHeight: 1.15,
      weight: 700,
      maxLines: 2,
    });
    const lh = layout.size * layout.lineHeight;
    const padX = W * 0.022;
    const padY = W * 0.014;
    const textW = Math.min(maxW, layout.lines.reduce((m, l) => Math.max(m, l.length * layout.size), 0)) + padX * 2;
    const boxW = Math.max(textW, W * 0.30);
    const boxH = layout.lines.length * lh + padY * 2;
    const x = W - boxW - W * 0.06;
    const y = H * 0.08;
    ops.push({
      kind: 'rect',
      x,
      y,
      w: boxW,
      h: boxH,
      fill: 'rgba(10,16,12,0.58)',
      radius: 18,
      opacity: 1,
    });
    ops.push({
      kind: 'text',
      x: x + padX,
      y: y + padY,
      w: boxW - padX * 2,
      h: boxH - padY * 2,
      lines: layout.lines,
      size: layout.size,
      lineHeight: layout.lineHeight,
      weight: 700,
      color: '#FFFFFF',
      align: 'center',
      tracking: 0,
      opacity: 1,
    });
  }

  return { w: W, h: H, background: theme.bg, ops };
}

export function createMockProvider() {
  return {
    id: 'mock',
    label: '本地演示',
    model: 'mock-scene-v1',
    configured: false,
    async generate({ prompt, size, n = 4, image, textMode = 'overlay', slogan = '' } = {}) {
      const { w, h } = sizeOf(size);
      const count = Math.max(1, Math.min(4, Number(n) || 1));
      const out = [];
      for (let i = 0; i < count; i += 1) {
        const theme = THEMES[i % THEMES.length];
        const doc = buildDoc({ w, h, theme, source: image, textMode, slogan });
        const svg = await renderSvg(doc);
        const png = svgToPng(svg, w, 1);
        out.push({ buffer: png, mime: 'image/png', seed: i + 1, prompt });
      }
      // 模拟生图延迟，让页面上的异步流程可被看到
      await new Promise((r) => setTimeout(r, 600));
      return { images: out, raw: { provider: 'mock', prompt } };
    },
  };
}
