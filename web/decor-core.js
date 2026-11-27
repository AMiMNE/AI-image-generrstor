// 装饰（图片修改）公共核心：主页面与独立调试页 web/decor-lab.html 共用同一份。
// 这里只放「纯逻辑 + DOM 小工具」，不持有任何全局 state——需要的数据由调用方传进来。
// 合并回主流程时只要保持这个文件的 API 不变，两端行为就一致。

export const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const uid = () => `t-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

export const SIZE_LABELS = { '1:1': '主图 1:1', '3:4': '竖版 3:4', detail: '详情长图' };

/** 文字排布模板下拉 */
export function renderTemplateOptions(select, templates = [], currentId = '') {
  if (!select) return;
  select.innerHTML = '';
  for (const t of templates) {
    const opt = document.createElement('option');
    opt.value = t.id;
    opt.textContent = t.name || t.id;
    select.appendChild(opt);
  }
  if (currentId) select.value = currentId;
}

/** 边框下拉（素材库里 role=frame 的那批，授权闸门已由服务端过滤） */
export function renderFrameOptions(select, materials = [], currentId = '', noneLabel = '无边框') {
  if (!select) return;
  select.innerHTML = `<option value="">${esc(noneLabel)}</option>`;
  for (const m of materials.filter((x) => x.role === 'frame')) {
    const opt = document.createElement('option');
    opt.value = m.id;
    opt.textContent = m.label || m.id;
    select.appendChild(opt);
  }
  select.value = currentId || '';
}

/** 文字样式按钮条 */
export function renderStyleButtons(box, styles = [], currentId = '', onPick = () => {}) {
  if (!box) return;
  box.innerHTML = '';
  for (const s of styles) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `style-btn${currentId === s.id ? ' active' : ''}`;
    b.innerHTML = `${esc(s.label)}<small>${esc(s.hint || s.id)}</small>`;
    b.onclick = () => onPick(s.id);
    box.appendChild(b);
  }
}

/** 尺寸 tab */
export function renderSizeTabs(box, sizes = [], current = '', onPick = () => {}) {
  if (!box) return;
  box.innerHTML = '';
  for (const s of sizes) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `tab${s === current ? ' active' : ''}`;
    b.textContent = SIZE_LABELS[s] || s;
    b.onclick = () => onPick(s);
    box.appendChild(b);
  }
}

/** 图层列表（可删、可选中） */
export function renderLayerRows(box, layers = [], { onDelete = () => {}, onSelect = null, selectedId = '' } = {}) {
  if (!box) return;
  box.innerHTML = '';
  if (!layers.length) return;
  for (const item of layers) {
    const row = document.createElement('div');
    row.className = `layer-row${selectedId && item.id === selectedId ? ' sel' : ''}`;
    row.innerHTML = `<span class="dot"></span><span class="lt">${esc(item.text)}</span>`;
    if (onSelect) {
      row.style.cursor = 'pointer';
      row.onclick = () => onSelect(item.id);
    }
    const del = document.createElement('button');
    del.type = 'button';
    del.textContent = '×';
    del.title = '删除这一层';
    del.onclick = (e) => {
      e.stopPropagation();
      onDelete(item.id);
    };
    row.appendChild(del);
    box.appendChild(row);
  }
}

/** 拖拽：只改 x/y（0–1 归一化），松手回调 onCommit */
export function bindDragProxy(el, item, canvasEl, onCommit) {
  el.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    const canvas = canvasEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const ox = item.x ?? 0.5;
    const oy = item.y ?? 0.1;
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    const move = (ev) => {
      const dx = (ev.clientX - startX) / canvas.width;
      const dy = (ev.clientY - startY) / canvas.height;
      item.x = Math.min(0.95, Math.max(0, ox + dx));
      item.y = Math.min(0.95, Math.max(0, oy + dy));
      el.style.left = `${item.x * 100}%`;
      el.style.top = `${item.y * 100}%`;
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      onCommit(item);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up, { once: true });
  });
}

/** 画布上的可拖拽热区 */
export function renderProxies(layerEl, layers = [], canvasEl, onCommit = () => {}) {
  if (!layerEl) return;
  layerEl.innerHTML = '';
  for (const item of layers) {
    const el = document.createElement('div');
    el.className = 'text-proxy';
    el.dataset.id = item.id;
    el.style.left = `${(item.x ?? 0.5) * 100}%`;
    el.style.top = `${(item.y ?? 0.1) * 100}%`;
    el.style.width = `${(item.w ?? 0.3) * 100}%`;
    el.title = `拖动：${item.text}`;
    bindDragProxy(el, item, canvasEl, onCommit);
    layerEl.appendChild(el);
  }
}

export function makeTextLayer({ text, styleId = 'hand-white', x = 0.52, y = 0.08, w = 0.34, extra = {} }) {
  return { id: uid(), text: String(text).trim(), styleId, x, y, w, ...extra };
}

/* ---------------- 单层样式面板（填充 / 字体 / 边框 / 背景 / 字号 / 圆角） ---------------- */

export const LAYER_SWATCHES = ['#FFFFFF', '#0F1B24', '#C4442B', '#E9A05C', '#F2B441', '#2C6B4C', '#0E7C86', '#7C3AED'];

const hexToRgba = (hex, alpha) => {
  const h = String(hex || '#000000').replace('#', '');
  const n = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const r = parseInt(n.slice(0, 2), 16) || 0;
  const g = parseInt(n.slice(2, 4), 16) || 0;
  const b = parseInt(n.slice(4, 6), 16) || 0;
  const a = Math.min(1, Math.max(0, Number(alpha) || 0));
  return `rgba(${r}, ${g}, ${b}, ${a})`;
};

/** rgba 字符串里取不透明度（读不回来就用 0.55） */
function alphaOf(color, fallback = 0.55) {
  const m = /rgba?\(([^)]+)\)/.exec(String(color || ''));
  if (!m) return fallback;
  const parts = m[1].split(',').map((s) => s.trim());
  const a = Number(parts[3]);
  return Number.isFinite(a) ? a : fallback;
}

/**
 * 挂一个「这一层的字」面板。主页面装饰弹窗和 decor-lab 共用这一份。
 * root: 容器；getLayer(): 当前选中层；getStyle(layer): 该层默认样式；
 * fonts: [{id,label}]；onChange(layer): 改完通知调用方重排。
 */
export function mountLayerStylePanel({ root, getLayer, getStyle = () => ({}), fonts = [], onChange = () => {} }) {
  if (!root) return { sync() {} };
  root.innerHTML = `
    <div class="ls-head">这一层的字 · <span class="ls-name">—</span></div>
    <label class="ls-row"><span>字号 <b class="ls-size-val">34</b></span>
      <input type="range" class="ls-size" min="18" max="120" step="1" value="34" /></label>
    <label class="ls-row"><span>字体</span><select class="ls-font"></select></label>
    <div class="ls-row"><span>填充（字的颜色）</span>
      <div class="ls-swatches"></div>
      <input type="color" class="ls-color" value="#ffffff" /></div>
    <label class="ls-row"><span>背景</span>
      <select class="ls-bg">
        <option value="keep">跟默认一样</option>
        <option value="transparent">透明（不要底色）</option>
        <option value="custom">自己选颜色</option>
      </select></label>
    <div class="ls-bg-custom" hidden>
      <div class="ls-swatches ls-bg-swatches"></div>
      <label class="ls-row"><span>背景色</span><input type="color" class="ls-bg-color" value="#0f1a12" /></label>
      <label class="ls-row"><span>不透明度 <b class="ls-bg-alpha-val">0.55</b></span>
        <input type="range" class="ls-bg-alpha" min="0" max="1" step="0.05" value="0.55" /></label>
    </div>
    <label class="ls-row"><span>字块边框</span>
      <select class="ls-border-mode">
        <option value="none">无边框</option>
        <option value="on">有边框</option>
      </select></label>
    <div class="ls-border-custom" hidden>
      <label class="ls-row"><span>边框宽度 <b class="ls-bw-val">3</b> px</span>
        <input type="range" class="ls-bw" min="1" max="20" step="1" value="3" /></label>
      <label class="ls-row"><span>边框颜色</span><input type="color" class="ls-border-color" value="#ffffff" /></label>
    </div>
    <label class="ls-row"><span>圆角 <b class="ls-radius-val">10</b></span>
      <input type="range" class="ls-radius" min="0" max="40" step="1" value="10" /></label>
  `;
  const $ = (s) => root.querySelector(s);

  // 字体下拉
  const fontSel = $('.ls-font');
  fontSel.innerHTML = '';
  for (const f of fonts.length ? fonts : [{ id: 'CJK', label: '默认' }]) {
    const opt = document.createElement('option');
    opt.value = f.id;
    opt.textContent = f.label || f.id;
    fontSel.appendChild(opt);
  }

  // 色板
  const swBox = $('.ls-swatches');
  for (const c of LAYER_SWATCHES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ls-swatch';
    b.dataset.color = c;
    b.style.background = c;
    b.onclick = () => {
      const layer = getLayer();
      if (!layer) return;
      layer.color = c;
      $('.ls-color').value = c.toLowerCase();
      sync();
      onChange(layer);
    };
    swBox.appendChild(b);
  }

  const push = (patch) => {
    const layer = getLayer();
    if (!layer) return;
    Object.assign(layer, patch);
    onChange(layer);
  };

  $('.ls-size').addEventListener('input', (e) => {
    $('.ls-size-val').textContent = e.target.value;
    push({ size: Number(e.target.value) });
  });
  fontSel.addEventListener('change', (e) => push({ fontFamily: e.target.value }));
  $('.ls-color').addEventListener('input', (e) => {
    push({ color: e.target.value });
    sync();
  });
  $('.ls-bg').addEventListener('change', (e) => {
    const layer = getLayer();
    if (!layer) return;
    const mode = e.target.value;
    const alpha = Number($('.ls-bg-alpha').value);
    if (mode === 'keep') delete layer.bg;
    else if (mode === 'transparent') layer.bg = 'none';
    else layer.bg = hexToRgba($('.ls-bg-color').value, alpha);
    $('.ls-bg-custom').hidden = mode !== 'custom';
    sync();
    onChange(layer);
  });
  const bgCustom = () => {
    const layer = getLayer();
    if (!layer || $('.ls-bg').value !== 'custom') return;
    layer.bg = hexToRgba($('.ls-bg-color').value, Number($('.ls-bg-alpha').value));
    onChange(layer);
  };
  $('.ls-bg-color').addEventListener('input', bgCustom);
  $('.ls-bg-alpha').addEventListener('input', (e) => {
    $('.ls-bg-alpha-val').textContent = Number(e.target.value).toFixed(2);
    bgCustom();
  });

  // 背景色板：点一下就换底色；原来是「透明」的话，点色板等于决定给它上一块底
  const bgSwBox = $('.ls-bg-swatches');
  for (const c of LAYER_SWATCHES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'ls-swatch';
    b.dataset.color = c;
    b.style.background = c;
    b.onclick = () => {
      const layer = getLayer();
      if (!layer) return;
      $('.ls-bg-color').value = c.toLowerCase();
      $('.ls-bg').value = 'custom';
      $('.ls-bg-custom').hidden = false;
      const alpha = Number($('.ls-bg-alpha').value);
      layer.bg = hexToRgba(c, alpha > 0 ? alpha : 0.55);
      if (alpha <= 0) {
        $('.ls-bg-alpha').value = '0.55';
        $('.ls-bg-alpha-val').textContent = '0.55';
      }
      sync();
      onChange(layer);
    };
    bgSwBox.appendChild(b);
  }
  // 边框：先选「无 / 有」，有边框才给宽度和颜色
  $('.ls-border-mode').addEventListener('change', (e) => {
    const layer = getLayer();
    if (!layer) return;
    if (e.target.value === 'none') {
      delete layer.border;
      $('.ls-border-custom').hidden = true;
    } else {
      const w = Math.max(1, Number($('.ls-bw').value) || 3);
      layer.border = { width: w, color: $('.ls-border-color').value || '#FFFFFF' };
      $('.ls-border-custom').hidden = false;
    }
    sync();
    onChange(layer);
  });
  $('.ls-bw').addEventListener('input', (e) => {
    const w = Math.max(1, Number(e.target.value));
    $('.ls-bw-val').textContent = String(w);
    const layer = getLayer();
    if (!layer) return;
    layer.border = { width: w, color: layer.border?.color || $('.ls-border-color').value || '#FFFFFF' };
    onChange(layer);
  });
  $('.ls-border-color').addEventListener('input', (e) => {
    const layer = getLayer();
    if (!layer) return;
    const w = Math.max(1, Number($('.ls-bw').value) || 3);
    layer.border = { width: layer.border?.width || w, color: e.target.value };
    onChange(layer);
  });
  $('.ls-radius').addEventListener('input', (e) => {
    $('.ls-radius-val').textContent = e.target.value;
    push({ radius: Number(e.target.value) });
  });

  function sync() {
    const layer = getLayer();
    root.hidden = !layer;
    if (!layer) return;
    const style = getStyle(layer) || {};
    $('.ls-name').textContent = layer.text || '';

    const size = Number(layer.size) || Number(style.size) || 34;
    $('.ls-size').value = String(Math.min(120, Math.max(18, size)));
    $('.ls-size-val').textContent = String(size);

    fontSel.value = layer.fontFamily || style.fontFamily || 'CJK';

    const color = layer.color || style.color || '#FFFFFF';
    $('.ls-color').value = String(color).toLowerCase();
    root.querySelectorAll('.ls-swatches:not(.ls-bg-swatches) .ls-swatch').forEach((b) => {
      b.classList.toggle('on', String(b.dataset.color).toLowerCase() === String(color).toLowerCase());
    });

    const bg = layer.bg === undefined ? 'keep' : layer.bg === 'none' ? 'transparent' : 'custom';
    $('.ls-bg').value = bg;
    $('.ls-bg-custom').hidden = bg !== 'custom';
    if (bg === 'custom') {
      const m = /rgba?\(([^)]+)\)/.exec(String(layer.bg || ''));
      const parts = m ? m[1].split(',').map((x) => x.trim()) : [];
      if (parts.length >= 3) {
        const toHex = (v) => Number(v).toString(16).padStart(2, '0');
        $('.ls-bg-color').value = `#${toHex(parts[0])}${toHex(parts[1])}${toHex(parts[2])}`.toLowerCase();
      }
      const a = alphaOf(layer.bg);
      $('.ls-bg-alpha').value = String(a);
      $('.ls-bg-alpha-val').textContent = a.toFixed(2);
    }

    // 边框：有 border 且宽度 > 0 才算「有边框」，否则一律当无边框（避免"选了无边框还画一条线"）
    const hasBorder = Boolean(layer.border) && Number(layer.border.width) > 0;
    $('.ls-border-mode').value = hasBorder ? 'on' : 'none';
    $('.ls-border-custom').hidden = !hasBorder;
    $('.ls-bw').value = String(hasBorder ? Math.max(1, Math.round(Number(layer.border.width))) : 3);
    $('.ls-bw-val').textContent = String(hasBorder ? Math.max(1, Math.round(Number(layer.border.width))) : 3);
    $('.ls-border-color').value = String(layer.border?.color || '#FFFFFF').toLowerCase();

    const radius = Number(layer.radius ?? style.radius ?? 10);
    $('.ls-radius').value = String(radius);
    $('.ls-radius-val').textContent = String(radius);
  }

  sync();
  return { sync };
}


/** 服务端排版（不烧生图 token） */
export async function requestPreview({ templateId, size, draft }) {
  const res = await fetch('/api/ai/preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ templateId, size, draft }),
  });
  if (!res.ok) throw new Error(`预览失败 HTTP ${res.status}`);
  const blob = await res.blob();
  let warnings = [];
  try {
    warnings = JSON.parse(decodeURIComponent(res.headers.get('X-Warnings') || '[]'));
  } catch {
    warnings = [];
  }
  return { blob, ms: res.headers.get('X-Render-Ms') || '?', warnings };
}

/** 一张空白的 draft 骨架，主页面和 lab 都从这里出发，省得字段漏掉 */
export function baseDraft(patch = {}) {
  return {
    copy: { title: '', originLabel: '', price: '', subtitle: '', points: [], badge: '' },
    toggles: { badge: true, points: true, price: true },
    aiLabel: false,
    sizes: ['1:1'],
    aiImages: {},
    overlay: { textLayers: [], frameId: '' },
    source: null,
    aiImage: null,
    brief: null,
    poster: { enabled: false, templateId: null, copy: null },
    ...patch,
  };
}
