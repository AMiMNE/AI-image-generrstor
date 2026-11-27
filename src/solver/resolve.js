import { layoutText } from './text.js';
import { findMaterial } from '../assets/materials.mjs';
import { findTextStyle } from '../assets/textstyles.mjs';

export const SIZES = {
  '1:1': [800, 800],
  '3:4': [750, 1000],
  detail: [750, 1400],
  poster: [900, 1200],
};

export const POSTER_SIZE_KEY = 'poster';

export function canvasFor(sizeKey) {
  const s = SIZES[sizeKey];
  if (!s) throw new Error(`unknown size: ${sizeKey}`);
  return { w: s[0], h: s[1] };
}

function pick(obj, dotted) {
  return dotted.split('.').reduce((acc, k) => (acc == null ? acc : acc[k]), obj);
}

export function fillTemplate(str, data) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_, path) => {
    const v = pick(data, path);
    if (Array.isArray(v)) return v.join('\n');
    return v == null ? '' : String(v);
  });
}

function applyDraft(product, draft = {}) {
  const copy = draft.copy || {};
  // 显式传了键（哪怕是空串）就以传入为准——用户清空 = 图上不显示，不再回落到商品档案。
  // 没传这个键才用档案默认值（保持 /api/ai/preview 老调用方可用）。
  const pick = (key) => (Object.prototype.hasOwnProperty.call(copy, key) ? copy[key] : product[key]);
  const merged = {
    ...product,
    title: pick('title'),
    subtitle: pick('subtitle'),
    originLabel: pick('originLabel'),
    spec: pick('spec'),
    price: pick('price'),
    badge: pick('badge'),
    points: Array.isArray(copy.points) ? copy.points : product.points,
    images: { ...(product.images || {}), product: draft.image || product.images?.product },
  };
  // in_image：商品名 / 产地 / 价格已经被生图模型画进像素，模板不再重复画一遍（否则重影）。
  // 这三项在 in_image 下不可改，要改只能回流程重新生成。
  if (draft.textMode === 'in_image') {
    merged.title = '';
    merged.originLabel = '';
    merged.price = '';
  }
  return merged;
}

// 哪些图层绑了 in_image 已经画进像素的字段——这类图层直接跳过，且不产生 warning
const IN_IMAGE_PIXEL_FIELDS = ['product.title', 'product.originLabel', 'product.price'];
function paintedInPixels(layer, draft) {
  if (draft.textMode !== 'in_image') return false;
  const t = typeof layer.text === 'string' ? layer.text : '';
  return IN_IMAGE_PIXEL_FIELDS.some((f) => t.includes(f));
}


function toggledOff(layer, draft) {
  const t = draft.toggles || {};
  const text = layer.text || '';
  if (text.includes('product.badge') && t.badge === false) return true;
  if (text.includes('product.price') && t.price === false) return true;
  if (text.includes('product.points') && t.points === false) return true;
  return false;
}

function clamp01(v) {
  return Math.min(1, Math.max(0, v));
}

function normScale(value, lo, hi) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 1;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * 找出模板里那块「信息区底板」——一维满、另一维 0.2–0.6 的大 rect。
 * 底部版式是横向底条（贴底），左侧版式是纵向栏（贴左）。
 * 用户拖动「信息区大小」时，只缩放这块底板，并把它内部的文字/角标等比跟着走。
 */
function findPanel(template) {
  for (const layer of template.layers || []) {
    if (layer.type !== 'rect' || layer.hideWhenEmpty) continue;
    const b = Array.isArray(layer.box) ? layer.box : layer.box?.default;
    if (!Array.isArray(b)) continue;
    const [x, y, w, h] = b;
    if (w >= 0.95 && h >= 0.2 && h < 0.95) return { layer, axis: 'v', top: y, thick: h };
    if (h >= 0.95 && w >= 0.2 && w < 0.95) return { layer, axis: 'h', left: x, thick: w };
  }
  return null;
}

export function resolveDoc(template, product, sizeKey, draft = {}) {
  const { w: W, h: H } = canvasFor(sizeKey);
  const scale = Math.min(W / template.canvas.w, H / template.canvas.h);
  const data = { product: applyDraft(product, draft) };
  const ops = [];
  const warnings = [];
  // 文字排布可调：信息区厚度 0.7–1.3 倍，模板字号 0.8–1.4 倍（缺省 1，不影响老调用方）
  const panelScale = normScale(draft.layout?.panelScale, 0.7, 1.3);
  const textScale = normScale(draft.layout?.textScale, 0.8, 1.4);
  const panel = findPanel(template);

  let index = -1;
  for (const layer of template.layers) {
    index += 1;
    if (Array.isArray(layer.hideOn) && layer.hideOn.includes(sizeKey)) continue;
    if (layer.onlyOn && !layer.onlyOn.includes(sizeKey)) continue;
    if (toggledOff(layer, draft)) continue;
    // in_image 已经把商品名/产地/价格画进像素，模板跳过对应图层（不重复画、不报 warning）
    if (paintedInPixels(layer, draft)) continue;
    // 装饰块跟着文字走：hideWhenEmpty 里的模板算出来是空串，就连底块一起不画
    if (typeof layer.hideWhenEmpty === 'string' && !fillTemplate(layer.hideWhenEmpty, data).trim()) continue;

    const boxSpec = Array.isArray(layer.box) ? layer.box : (layer.box[sizeKey] ?? layer.box.default);
    let [nx, ny, nw, nh] = boxSpec;
    // 细装饰线（如产地下的橙色短横）也算信息区的一部分，跟着底板一起走
    const thinDeco = layer.type === 'rect' && (boxSpec[2] <= 0.02 || boxSpec[3] <= 0.02);
    // 信息区缩放：底板改厚度，底板内部的文字/角标按同一比例跟着走（相对位置不变）
    if (panel && panel.layer === layer) {
      const t = panel.thick * panelScale;
      if (panel.axis === 'v') {
        ny = 1 - t;
        nh = t;
      } else {
        nx = panel.left;
        nw = t;
      }
    } else if (panel && (layer.type === 'text' || layer.type === 'pill' || thinDeco)) {
      // 装饰线只跟着挪位置，不跟着变长/变粗（否则横线会被拉成一条长条）
      const resize = layer.type === 'text' || layer.type === 'pill';
      if (panel.axis === 'v' && ny >= panel.top - 0.02) {
        const newTop = 1 - panel.thick * panelScale;
        ny = newTop + (ny - panel.top) * panelScale;
        if (resize) nh = nh * panelScale;
      } else if (panel.axis === 'h' && nx >= panel.left - 0.02 && nx <= panel.left + panel.thick + 0.02) {
        nx = panel.left + (nx - panel.left) * panelScale;
        if (resize) nw = nw * panelScale;
      }
    }
    nx = clamp01(nx);
    ny = clamp01(ny);
    nw = Math.min(1 - nx, Math.max(0.02, nw));
    nh = Math.min(1 - ny, Math.max(0.01, nh));
    const box = { x: nx * W, y: ny * H, w: nw * W, h: nh * H };

    // 图层顺序：显式 z 优先；否则按数组顺序，但——
    // 边框（material role=frame）默认置顶，标注（pill）压在图片之上。
    // 这就是「爆款」能盖在水果上、而边框又能压住一切的原因。
    const isFrame = layer.type === 'material' && (layer.role || 'bg') === 'frame';
    const z = Number.isFinite(layer.z)
      ? layer.z
      : index * 10 + (isFrame ? 900 : layer.type === 'pill' ? 100 : 0);
    const common = { z, rotate: layer.rotate ?? 0, autoAvoid: layer.avoidOverlap === true };

    if (layer.type === 'rect') {
      ops.push({
        ...common,
        kind: 'rect',
        ...box,
        fill: layer.fill ?? template.theme.panel ?? '#ffffff',
        radius: (layer.radius ?? 0) * scale,
        opacity: layer.opacity ?? 1,
        shadow: layer.shadow ? { blur: layer.shadow.blur * scale, y: layer.shadow.y * scale, color: layer.shadow.color } : null,
      });
      continue;
    }

    if (layer.type === 'image') {
      const rel = pick(data.product.images ?? {}, layer.src);
      if (!rel) {
        warnings.push(`image missing: ${layer.src}`);
        continue;
      }
      // 整张实拍图（抠图失败）不做「悬浮商品」处理：
      // 四周内收 + cover 裁切，看起来像一张装裱好的照片，而不是溢出画面的图。
      const isPhoto = draft.imageKind === 'photo';
      const inset = isPhoto ? 0.045 : 0;
      const bx = box.x + box.w * inset;
      const by = box.y + box.h * inset;
      const bw = box.w * (1 - inset * 2);
      const bh = box.h * (1 - inset * 2);
      ops.push({
        ...common,
        kind: 'image',
        x: bx,
        y: by,
        w: bw,
        h: bh,
        src: rel,
        fit: isPhoto ? 'cover' : (layer.fit ?? 'contain'),
        radius: (layer.radius ?? 0) * scale + (isPhoto ? 6 : 0),
        opacity: layer.opacity ?? 1,
      });
      continue;
    }

    if (layer.type === 'scene') {
      // 每个尺寸用自己那张 AI 图（生成时按尺寸出图）；没有就回退到 aiImage
      const rel = draft.aiImages?.[sizeKey] || draft.aiImage?.path;
      if (!rel) {
        warnings.push('scene missing: generate an AI image first');
        continue;
      }
      ops.push({
        ...common,
        kind: 'image',
        ...box,
        src: rel,
        fit: layer.fit ?? 'cover',
        radius: 0,
        opacity: layer.opacity ?? 1,
        z: Number.isFinite(layer.z) ? layer.z : -1000,
      });
      continue;
    }

    if (layer.type === 'text') {
      const raw = layer.text != null ? fillTemplate(layer.text, data) : '';
      if (!raw) {
        warnings.push(`empty text: ${layer.key ?? layer.text ?? JSON.stringify(layer.box)}`);
        continue;
      }
      const style = layer.style ?? {};
      const weight = style.weight ?? 400;
      // textScale：模板字号整体缩放；再补两档降级字号，放大后放不下时自动缩一点，避免折成孤零零一个字
      const baseSizes = (style.sizes ?? [style.size ?? 28]).map((s) => s * scale * textScale);
      const sizes = [...new Set([...baseSizes, baseSizes[0] * 0.88, baseSizes[0] * 0.78].map((s) => Math.max(8, Math.round(s))))];
      const layoutArgs = {
        text: raw,
        maxW: box.w,
        maxH: box.h,
        lineHeight: style.lineHeight ?? 1.3,
        weight,
        maxLines: layer.maxLines ?? 1,
      };
      let layout = layoutText({ ...layoutArgs, sizes });
      // 避免「孤字换行」：最后一行只剩一个字时，逐档降字号重排，直到末行不是单字
      const lastLen = (l) => String(l.lines[l.lines.length - 1] ?? '').length;
      if (layout.lines.length > 1 && lastLen(layout) <= 1 && !layout.truncated) {
        for (const s of sizes) {
          const alt = layoutText({ ...layoutArgs, sizes: [s] });
          if (alt.truncated) continue;
          if (alt.lines.length === 1 || lastLen(alt) > 1) {
            layout = alt;
            break;
          }
        }
      }
      if (layout.truncated) warnings.push(`text truncated: ${raw.slice(0, 12)}…`);
      ops.push({
        ...common,
        kind: 'text',
        ...box,
        lines: layout.lines,
        size: layout.size,
        lineHeight: layout.lineHeight,
        weight,
        color: style.color ?? template.theme.ink ?? '#1b2621',
        align: style.align ?? 'left',
        tracking: (style.tracking ?? 0) * scale,
        opacity: layer.opacity ?? 1,
      });
      continue;
    }

    if (layer.type === 'material') {
      const role = layer.role || 'bg';
      const override = draft.materials?.[role];
      const id = override === null ? null : (override || layer.materialId || null);
      if (!id) continue;
      const m = findMaterial(id);
      if (!m || m.blocked) {
        warnings.push(`material blocked: ${id}`);
        continue;
      }
      ops.push({
        ...common,
        kind: 'image',
        ...box,
        src: m.path,
        fit: layer.fit ?? 'cover',
        radius: (layer.radius ?? 0) * scale,
        opacity: layer.opacity ?? 1,
        material: { id: m.id, role },
      });
      continue;
    }

    if (layer.type === 'pill') {
      const raw = fillTemplate(layer.text ?? '', data);
      // 空角标不再画一块没有字的色块（除非模板显式 keepWhenEmpty）
      if (!String(raw).trim() && layer.keepWhenEmpty !== true) continue;
      const padX = (layer.padX ?? 18) * scale;
      const size = Math.max(8, Math.round((layer.style?.size ?? 20) * scale * textScale));
      ops.push({
        ...common,
        kind: 'pill',
        ...box,
        text: raw,
        size,
        padX,
        fill: layer.fill ?? template.theme.accent ?? '#b04a18',
        color: layer.color ?? '#ffffff',
        radius: (layer.radius ?? 999) * scale,
        weight: layer.style?.weight ?? 600,
      });
      continue;
    }
  }

  // 角标自适应：被图片大面积压住时，换到不挡主体的角
  // 角标避让（仅当图层显式声明 avoidOverlap: true 时才生效）。
  // 默认不挪：标注本来就画在图片之上，压在商品上是有意的，不是 bug。
  const imageOps = ops.filter((o) => o.kind === 'image');
  if (imageOps.length) {
    const obstacles = [...imageOps, ...ops.filter((o) => o.kind === 'text')];
    for (const op of ops) {
      if (op.kind !== 'pill' || !op.autoAvoid) continue;
      const area = op.w * op.h;
      const covered = imageOps.reduce((m, img) => Math.max(m, overlapArea(op, img)), 0);
      if (covered < area * 0.3) continue;
      const spot = findSpot(op, obstacles, W, H);
      if (spot) {
        op.x = spot.x;
        op.y = spot.y;
      }
    }
  }

  // AI 底图之上：用户可拖拽的文字 / 素材层
  const overlay = draft.overlay || {};
  const u = W / 800;
  const freeTexts = Array.isArray(overlay.textLayers) ? overlay.textLayers : [];
  freeTexts.forEach((item, i) => {
    const text = String(item?.text || '').trim();
    if (!text) return;
    const style = findTextStyle(item.styleId) || findTextStyle('hand-white');
    if (!style) return;
    const num = (v, fallback) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
    const w = Math.max(0.08, Math.min(0.9, num(item.w, 0.32))) * W;
    const x = Math.max(0, Math.min(0.98, num(item.x, 0.55))) * W;
    const y = Math.max(0, Math.min(0.98, num(item.y, 0.1))) * H;
    // 每层可单独覆盖：填充色 / 背景 / 边框 / 字体 / 字号 / 字重 / 圆角 / 内边距
    const padX = num(item.padX, style.padding?.[0] ?? 14) * u;
    const padY = num(item.padY, style.padding?.[1] ?? 9) * u;
    const size = Math.round(num(item.size, style.size || 30) * u);
    const weight = num(item.weight, style.weight ?? 700);
    const lh = style.lineHeight ?? 1.25;
    const radius = num(item.radius, style.radius ?? 10) * u;
    const bg = item.bg === undefined ? style.bg : item.bg;
    const color = item.color || style.color || '#ffffff';
    const fontFamily = item.fontFamily || style.fontFamily || 'CJK';
    const border = item.border && Number(item.border.width) > 0
      ? { color: item.border.color || '#ffffff', width: Number(item.border.width) * u }
      : null;
    const layout = layoutText({
      text,
      maxW: Math.max(20, w - padX * 2),
      maxH: H * 0.45,
      sizes: [size],
      lineHeight: lh,
      weight,
      maxLines: style.maxLines ?? 2,
    });
    const boxH = layout.lines.length * layout.size * lh + padY * 2;
    if (bg && bg !== 'none') {
      ops.push({
        kind: 'rect',
        x,
        y,
        w,
        h: boxH,
        fill: bg,
        radius,
        opacity: 1,
        border,
        z: 600 + i * 2,
      });
    } else if (border) {
      // 只有边框没有底色时，也画一层透明的壳
      ops.push({
        kind: 'rect',
        x,
        y,
        w,
        h: boxH,
        fill: 'transparent',
        radius,
        opacity: 1,
        border,
        z: 600 + i * 2,
      });
    }
    ops.push({
      kind: 'text',
      x: x + padX,
      y: y + padY,
      w: Math.max(10, w - padX * 2),
      h: Math.max(10, layout.lines.length * layout.size * lh),
      lines: layout.lines,
      size: layout.size,
      lineHeight: lh,
      weight,
      color,
      fontFamily,
      align: style.align ?? 'center',
      tracking: 0,
      opacity: 1,
      z: 601 + i * 2,
    });
  });

  if (overlay.frameId) {
    const m = findMaterial(overlay.frameId);
    if (m && !m.blocked) {
      ops.push({
        kind: 'image',
        x: 0,
        y: 0,
        w: W,
        h: H,
        src: m.path,
        fit: 'fill',
        radius: 0,
        opacity: 1,
        z: 900,
        material: { id: m.id, role: 'frame' },
      });
    } else {
      warnings.push(`material blocked: ${overlay.frameId}`);
    }
  }

  // 显式可见标识：默认不加（用户要求画面干净）。
  // 需要时前端把 draft.aiLabel 设为 true；溯源信息仍写进 manifest。
  if (draft.aiLabel === true && draft.aiImage?.path) {
    const labelW = Math.round(W * 0.2);
    const labelH = Math.round(H * 0.05);
    ops.push({
      kind: 'pill',
      x: W - labelW - Math.round(W * 0.03),
      y: H - labelH - Math.round(H * 0.025),
      w: labelW,
      h: labelH,
      text: 'AI 生成',
      size: Math.max(10, Math.round(12 * u)),
      padX: 8,
      fill: 'rgba(10,14,12,0.62)',
      color: '#FFFFFF',
      radius: 999,
      weight: 600,
      z: 950,
    });
  }

  ops.sort((a, b) => a.z - b.z);

  return { w: W, h: H, background: template.theme.bg ?? '#ffffff', ops, warnings };
}

function overlapArea(a, b) {
  const x = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const y = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  return x * y;
}

function findSpot(op, obstacles, W, H) {
  const m = Math.round(W * 0.035);
  const spots = [
    [W - m - op.w, m],
    [m, m],
    [W - m - op.w, H - m - op.h],
    [m, H - m - op.h],
    [Math.round((W - op.w) / 2), m],
  ];
  for (const [x, y] of spots) {
    const cand = { x, y, w: op.w, h: op.h };
    if (x < 0 || y < 0) continue;
    const blocked = obstacles.some((o) => overlapArea(cand, o) > op.w * op.h * 0.15);
    if (!blocked) return { x, y };
  }
  return null;
}
