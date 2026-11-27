// 图片修改独立调试台：只调 /api/ai/preview，不触发任何生图。
// 控件逻辑与主页面共用 web/decor-core.js，调好了搬回主页面就是同一套行为。
import {
  renderTemplateOptions,
  renderFrameOptions,
  renderSizeTabs,
  renderLayerRows,
  renderProxies,
  makeTextLayer,
  requestPreview,
  baseDraft,
  mountLayerStylePanel,
} from './decor-core.js';

const $ = (s) => document.querySelector(s);

const state = {
  config: null,
  samples: [],
  imgPath: '',
  size: '1:1',
  templateId: 'overlay-bottom-01',
  styleId: 'hand-white', // 新加文字的默认样式（页面上不再让你选预置样式）
  selId: '',
  draft: baseDraft(),
  previewUrl: '',
  seq: 0,
};

let copyTimer = null;
let toastTimer = null;
let layerPanel = null;

function toast(message, type = 'info') {
  const el = $('#toast');
  if (!el) return;
  el.textContent = message;
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    el.hidden = true;
  }, 3000);
}

function setMeta(text) {
  const el = $('#render-meta');
  if (el) el.textContent = text;
}

/* ---------------- 预览 ---------------- */
async function preview() {
  if (!state.imgPath) return;
  const token = ++state.seq;
  state.draft.aiImage = { path: state.imgPath, provider: 'lab' };
  state.draft.source = state.imgPath;
  try {
    const { blob, ms, warnings } = await requestPreview({
      templateId: state.templateId,
      size: state.size,
      draft: state.draft,
    });
    if (token !== state.seq) return;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = URL.createObjectURL(blob);
    $('#preview').src = state.previewUrl;
    $('#canvas').classList.add('has-preview');
    $('#placeholder').hidden = true;
    $('#warn').textContent = warnings.length ? `注意：${warnings.join('；')}` : '';
    setMeta(`${ms} ms`);
    renderProxies($('#overlay-layer'), state.draft.overlay.textLayers, $('#canvas'), () => preview());
  } catch (err) {
    toast(err.message, 'error');
  }
}

const schedulePreview = () => {
  clearTimeout(copyTimer);
  copyTimer = setTimeout(preview, 250);
};

/* ---------------- 文案与开关 ---------------- */
function bindCopy(sel, key) {
  const el = $(sel);
  if (!el) return;
  el.addEventListener('input', (e) => {
    state.draft.copy[key] = e.target.value;
    schedulePreview();
  });
}

function readCopyIntoInputs() {
  $('#c-title').value = state.draft.copy.title || '';
  $('#c-origin').value = state.draft.copy.originLabel || '';
  $('#c-price').value = state.draft.copy.price || '';
  $('#c-badge').value = state.draft.copy.badge || '';
  $('#c-subtitle').value = state.draft.copy.subtitle || '';
  $('#c-points').value = (state.draft.copy.points || []).join('\n');
}

function bindSwitches() {
  const map = [
    ['#t-badge', 'badge'],
    ['#t-points', 'points'],
    ['#t-price', 'price'],
  ];
  for (const [sel, key] of map) {
    const el = $(sel);
    if (!el) continue;
    el.checked = state.draft.toggles[key] !== false;
    el.addEventListener('change', (e) => {
      state.draft.toggles[key] = e.target.checked;
      preview();
    });
  }
  const ai = $('#t-ailabel');
  if (ai) {
    ai.checked = state.draft.aiLabel === true;
    ai.addEventListener('change', (e) => {
      state.draft.aiLabel = e.target.checked;
      preview();
    });
  }
}

/* ---------------- 排版大小 ---------------- */
function bindSliders() {
  const panel = $('#panel-scale');
  const text = $('#text-scale');
  const sync = () => {
    state.draft.layout = {
      panelScale: Number(panel.value),
      textScale: Number(text.value),
    };
    $('#panel-val').textContent = `×${Number(panel.value).toFixed(2)}`;
    $('#text-val').textContent = `×${Number(text.value).toFixed(2)}`;
    schedulePreview();
  };
  panel.addEventListener('input', sync);
  text.addEventListener('input', sync);
  sync();
}

/* ---------------- 图层：选中 + 单层样式（面板来自 decor-core） ---------------- */
const layerById = (id) => state.draft.overlay.textLayers.find((l) => l.id === id) || null;
const selectedLayer = () => layerById(state.selId);

/** 这一层没被单独覆盖时，回落到它的默认样式 */
function effectiveStyle(layer) {
  const styles = state.config?.textStyles || [];
  return styles.find((s) => s.id === layer.styleId) || styles[0] || {};
}

function initLayerPanel() {
  if (layerPanel) return;
  layerPanel = mountLayerStylePanel({
    root: $('#layer-style'),
    getLayer: selectedLayer,
    getStyle: effectiveStyle,
    fonts: state.config?.fonts || [],
    onChange: () => schedulePreview(),
  });
}

function renderLayers() {
  renderLayerRows($('#text-layers'), state.draft.overlay.textLayers, {
    selectedId: state.selId,
    onSelect: (id) => {
      state.selId = state.selId === id ? '' : id;
      renderLayers();
    },
    onDelete: (id) => {
      state.draft.overlay.textLayers = state.draft.overlay.textLayers.filter((x) => x.id !== id);
      if (state.selId === id) state.selId = '';
      renderLayers();
      preview();
    },
  });
  initLayerPanel();
  layerPanel?.sync();
}

/* ---------------- 图源 ---------------- */
function renderSamples() {
  const sel = $('#sample-select');
  if (!sel) return;
  sel.innerHTML = '';
  for (const s of state.samples) {
    const opt = document.createElement('option');
    opt.value = s.path;
    opt.textContent = s.label;
    sel.appendChild(opt);
  }
  if (state.imgPath) sel.value = state.imgPath;
}

async function loadSamples() {
  const res = await fetch('/api/ai/samples');
  const json = await res.json();
  if (!json.ok) throw new Error(json.error || '取图片列表失败');
  state.samples = json.data || [];
  renderSamples();
  if (!state.imgPath && state.samples.length) {
    state.imgPath = state.samples[0].path;
    $('#sample-select').value = state.imgPath;
  }
}

async function uploadLocal(file) {
  if (!file) return;
  const res = await fetch('/api/ingest', {
    method: 'POST',
    headers: { 'Content-Type': file.type || 'image/jpeg' },
    body: file,
  });
  const json = await res.json();
  if (!json.ok && !json.use) throw new Error(json.error || '上传失败');
  const path = json.use || json.cutout || json.original;
  if (!path) throw new Error('上传后没拿到图片路径');
  state.imgPath = path;
  await loadSamples();
  toast('已换上本机图片');
  preview();
}

/* ---------------- 启动 ---------------- */
async function boot() {
  try {
    const res = await fetch('/api/ai/config');
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '配置读取失败');
    state.config = json.data;
    state.templateId = json.data.templates?.[0]?.id || 'overlay-bottom-01';
    state.styleId = json.data.textStyles?.[0]?.id || 'hand-white';

    const p = json.data.product || {};
    state.draft.copy = {
      title: p.title || '',
      originLabel: p.originLabel || '',
      price: p.price || '',
      subtitle: p.subtitle || '',
      points: Array.isArray(p.points) ? p.points : [],
      badge: p.badge || '',
    };
    readCopyIntoInputs();

    renderSizeTabsLab();
    renderTemplateOptions($('#template-select'), json.data.templates || [], state.templateId);
    renderFrameOptions($('#frame-select'), json.data.materials || [], state.draft.overlay.frameId);
    renderLayers();

    bindCopy('#c-title', 'title');
    bindCopy('#c-origin', 'originLabel');
    bindCopy('#c-price', 'price');
    bindCopy('#c-badge', 'badge');
    bindCopy('#c-subtitle', 'subtitle');
    $('#c-points').addEventListener('input', (e) => {
      state.draft.copy.points = e.target.value.split('\n').map((s) => s.trim()).filter(Boolean);
      schedulePreview();
    });
    bindSwitches();
    bindSliders();

    $('#template-select').addEventListener('change', (e) => {
      state.templateId = e.target.value;
      preview();
    });
    $('#frame-select').addEventListener('change', (e) => {
      state.draft.overlay.frameId = e.target.value;
      preview();
    });
    $('#sample-select').addEventListener('change', (e) => {
      state.imgPath = e.target.value;
      preview();
    });
    $('#btn-pick-file')?.addEventListener('click', () => $('#file').click());
    $('#file')?.addEventListener('change', (e) => uploadLocal(e.target.files?.[0]));

    $('#btn-add-text').addEventListener('click', () => {
      const input = $('#text-input');
      const text = input.value.trim();
      if (!text) return toast('先输入一句话', 'error');
      const layer = makeTextLayer({ text, styleId: state.styleId });
      state.draft.overlay.textLayers.push(layer);
      state.selId = layer.id; // 新加的这层直接选中，马上能调
      input.value = '';
      renderLayers();
      preview();
    });
    $('#text-input').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') $('#btn-add-text').click();
    });

    $('#btn-download').addEventListener('click', () => {
      if (!state.previewUrl) return toast('还没有预览', 'error');
      const a = document.createElement('a');
      a.href = state.previewUrl;
      a.download = `lab-${state.size.replace(':', 'x')}.png`;
      a.click();
    });

    await loadSamples();
    preview();
    setMeta('就绪');
  } catch (err) {
    toast(err.message, 'error');
    setMeta('启动失败');
  }
}

function renderSizeTabsLab() {
  const sizes = state.config?.sizes || ['1:1', '3:4', 'detail'];
  renderSizeTabs($('#size-tabs'), sizes, state.size, (s) => {
    state.size = s;
    renderSizeTabsLab();
    const c = $('#canvas');
    c.classList.remove('size-3-4', 'size-detail');
    if (s === '3:4') c.classList.add('size-3-4');
    if (s === 'detail') c.classList.add('size-detail');
    preview();
  });
}

window.__lab = state;
boot();
