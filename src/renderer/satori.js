import satori from 'satori';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, paths, loadFontFamilies } from '../../config.mjs';

let fontsCache = null;
function loadFonts() {
  if (fontsCache) return fontsCache;
  // 字体清单来自 assets/fonts/index.json（后期加字体只改那个文件，不用碰代码）
  const families = loadFontFamilies();
  const read = (f) => {
    const abs = path.isAbsolute(f) ? f : path.join(paths.fonts, f);
    const b = fs.readFileSync(abs);
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  };
  fontsCache = families.map((f) => ({
    name: f.id,
    data: read(f.file),
    weight: f.weight,
    style: 'normal',
  }));
  return fontsCache;
}

/** 页面上能选的字体族（去重，首个同族字重作为「有加粗」的判断依据） */
export function fontFamilyIds() {
  const ids = [];
  for (const f of loadFontFamilies()) if (!ids.includes(f.id)) ids.push(f.id);
  return ids;
}

const MIME_BY_EXT = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  gif: 'image/gif',
};

const imgCache = new Map();
function dataUri(rel) {
  const p = path.join(paths.root, rel);
  if (!imgCache.has(p)) {
    const ext = path.extname(p).slice(1).toLowerCase();
    const mime = MIME_BY_EXT[ext] || 'application/octet-stream';
    imgCache.set(p, `data:${mime};base64,${fs.readFileSync(p).toString('base64')}`);
  }
  return imgCache.get(p);
}

const h = (type, props, children) => {
  const next = { type, props: { ...props } };
  if (children !== undefined) next.props.children = children;
  return next;
};

const place = (op) => ({
  position: 'absolute',
  left: `${op.x}px`,
  top: `${op.y}px`,
  width: `${op.w}px`,
  height: `${op.h}px`,
  ...(op.rotate
    ? { transform: `rotate(${op.rotate}deg)`, transformOrigin: 'center center' }
    : {}),
});

function opNode(op) {
  if (op.kind === 'rect') {
    return h('div', {
      style: {
        ...place(op),
        backgroundColor: op.fill,
        borderRadius: `${op.radius}px`,
        opacity: op.opacity,
        ...(op.border
          ? { border: `${op.border.width}px solid ${op.border.color}` }
          : {}),
        ...(op.shadow ? { boxShadow: `0 ${op.shadow.y}px ${op.shadow.blur}px ${op.shadow.color}` } : {}),
      },
    });
  }

  if (op.kind === 'image') {
    return h('img', {
      src: dataUri(op.src),
      width: Math.round(op.w),
      height: Math.round(op.h),
      style: {
        ...place(op),
        objectFit: op.fit,
        borderRadius: `${op.radius}px`,
        opacity: op.opacity,
      },
    });
  }

  if (op.kind === 'text') {
    const lh = op.size * op.lineHeight;
    const lines = op.lines.map((line, i) =>
      h('div', {
        style: {
          position: 'absolute',
          left: 0,
          top: `${Math.round(i * lh)}px`,
          width: '100%',
          fontSize: `${op.size}px`,
          lineHeight: `${Math.round(lh)}px`,
          color: op.color,
          fontWeight: op.weight,
          fontFamily: op.fontFamily || 'CJK',
          textAlign: op.align,
          letterSpacing: op.tracking ? `${op.tracking}px` : undefined,
          whiteSpace: 'pre',
        },
      }, line),
    );
    return h('div', { style: { ...place(op), display: 'flex', opacity: op.opacity } }, lines);
  }

  if (op.kind === 'pill') {
    return h('div', {
      style: {
        ...place(op),
        backgroundColor: op.fill,
        borderRadius: `${op.radius}px`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      },
    }, h('div', {
      style: typeof op.size === 'number'
        ? { fontSize: `${op.size}px`, color: op.color, fontWeight: op.weight, fontFamily: op.fontFamily || 'CJK', whiteSpace: 'pre' }
        : { color: op.color, fontFamily: op.fontFamily || 'CJK' },
    }, op.text));
  }

  return null;
}

export async function renderSvg(doc) {
  const root = h('div', {
    style: {
      position: 'relative',
      width: `${doc.w}px`,
      height: `${doc.h}px`,
      backgroundColor: doc.background,
      display: 'flex',
      overflow: 'hidden',
    },
  }, doc.ops.map(opNode).filter(Boolean));

  return satori(root, {
    width: doc.w,
    height: doc.h,
    fonts: loadFonts(),
  });
}
