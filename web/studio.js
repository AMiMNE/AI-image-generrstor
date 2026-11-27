import {
  esc,
  uid,
  renderTemplateOptions,
  renderFrameOptions,
  mountLayerStylePanel,
  renderSizeTabs,
  renderLayerRows,
  renderProxies,
  makeTextLayer,
  requestPreview,
} from './decor-core.js';

const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];

const state = {
  config: null,
  product: null,
  source: null,
  sourceQc: null,
  sourceUrl: null,
  demand: '',
  mode: 'auto',
  brief: null,
  intent: null,
  job: null,
  candidates: [],
  selectedIndex: -1,
  templateId: 'overlay-bottom-01',
  size: '1:1',
  autoSizes: ['1:1'],
  chipOffset: 0,
  chipCat: 'auto',
  chipGroup: 'all',
  chipPin: null,
  styleId: 'hand-white',
  selLayerId: '',
  draft: {
    copy: {},
    toggles: { badge: true, points: true, price: true },
    aiLabel: false,
    sizes: ['1:1'],
    aiImages: {},
    overlay: { textLayers: [], frameId: '' },
    source: null,
    aiImage: null,
    brief: null,
    poster: { enabled: false, templateId: null, copy: null },
  },
  previewUrl: null,
  previewSeq: 0,
  compare: false,
  exported: false,
  busy: false,
  posterEnabled: false,
  posterTemplateId: null,
  posterCopy: null,
  posterImage: null,
  posterPath: null,
  recognition: null,
  posterUrl: null,
  posterSeq: 0,
};

// 调试用：控制台里能看当前状态（也方便 CDP 脚本断言）
if (typeof window !== 'undefined') window.__studio = state;

function toast(message, type = 'info') {
  const el = $('#toast');
  el.textContent = message;
  el.className = `toast ${type === 'error' ? 'error' : ''}`;
  el.hidden = false;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    el.hidden = true;
  }, 3600);
}

function setStatus(text) {
  $('#status').textContent = text;
}

function setBusy(on, label = '处理中…') {
  state.busy = on;
  for (const sel of ['#btn-brief', '#btn-generate', '#btn-add-text', '#btn-export', '#btn-recognize', '#btn-refresh-poster']) {
    const el = $(sel);
    if (el) el.disabled = on;
  }
  const loading = $('#stage-loading');
  if (!loading) return;
  if (on) {
    loading.hidden = false;
    loading.textContent = label;
  } else {
    loading.hidden = true;
  }
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const ct = res.headers.get('content-type') || '';
  const json = ct.includes('json') ? await res.json() : null;
  if (!res.ok || (json && json.ok === false)) {
    const msg = json?.error?.message || json?.error || `请求失败 HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

function renderProvider() {
  const p = state.config?.imageProvider || {};
  const badge = $('#provider-badge');
  if (p.mock) {
    badge.textContent = '演示模式 · mock';
    badge.className = 'badge mock';
  } else {
    badge.textContent = `生图 · ${p.label || p.model || '在线'}`;
    badge.className = 'badge live';
  }
  const note = $('#provider-note');
  const textModel = state.config?.textModel || {};
  const lines = [];
  if (p.mock) {
    lines.push('<b>当前为演示模式</b>：底图由本地 mock 生成，不会调用真实生图 API，也不产生费用。');
    lines.push('配好 IMAGEGEN_BASE_URL / IMAGEGEN_API_KEY / IMAGEGEN_MODEL 后，刷新页面自动切到真实模型。');
  } else {
    lines.push(`生图：<b>${esc(p.label || p.id)}</b> · ${esc(p.model || '—')}`);
    lines.push(
      `接口：${esc(p.baseHost || '—')} · ${esc(p.apiMode || 'auto')} · 今日已用 ${
        state.config?.limits?.usedToday ?? 0
      } / ${p.maxPerDay || 40} 张`,
    );
  }
  lines.push(`文案模型：${textModel.configured ? `<b>${esc(textModel.name || '已配置')}</b>` : '未配置（自动走规则兜底）'}`);
  const vision = state.config?.vision || {};
  lines.push(`商品识别：${vision.configured ? `<b>${esc(vision.model || '视觉模型')}</b>` : '商品档案兜底（可直接改）'}`);
  note.innerHTML = lines.join('<br>');
}

// ---- 页面提示文案（assets/prompts/ui.json，改完刷新即可）----
const PH_FALLBACK = {
  demand: '例如：放到厨房台面上，暖光，把「产地直发」写上',
  slogan: '如：产地直发',
  title: '如：{title}',
  titleEmpty: '商品名（可不填）',
  origin: '如：{origin}',
  originEmpty: '产地（可不填）',
  price: '如：{price}',
  priceEmpty: '价格（可不填）',
  posterTitle: '如：{title}',
  posterTitleEmpty: '商品名（可不填）',
  posterOrigin: '如：{origin}',
  posterOriginEmpty: '产地（可不填）',
  posterSpec: '如：{spec}',
  posterSpecEmpty: '规格（可不填）',
  posterPrice: '如：{price}',
  posterPriceEmpty: '价格（可不填）',
  posterPoints: '如：{points}',
  posterPointsEmpty: '每行一条卖点（可不填）',
  decorText: '例如：产地直发',
};

function ph(key, vars = {}) {
  const tpl = state.config?.ui?.placeholders?.[key] ?? PH_FALLBACK[key] ?? '';
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

// 灰字只写"这一单的真实值"：用户填的、照片识别出来的。
// 示例档案（苹果）不参与，否则不填商品名时，灰字会把人带偏。
function factValue(key) {
  const rec = state.recognition?.source === 'vision' ? state.recognition : {};
  const brief = state.brief?.copy || {};
  return String(rec[key] || brief[key] || '').trim();
}

function factPlaceholder(kind, uiKey, varName = kind) {
  const value = factValue(kind);
  return value ? ph(uiKey, { [varName]: value }) : ph(`${uiKey}Empty`);
}

// 动态文案（随状态变化的那种）也从 ui.json 取，取不到用代码里的兜底
function uiText(key, fallback = '', vars = {}) {
  const tpl = state.config?.ui?.text?.[key] ?? fallback;
  return String(tpl).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

/* ---------- 假进度弹窗 ----------
 * 只给"在干活"的感觉：进度按时间衰减逼近 92%，真实请求回来才补到 100%。
 * 文案与预估时长在 assets/prompts/ui.json 的 progress 段，改完刷新即生效。
 * 不锁滚动、没有关闭按钮；用户切标签页不受影响。
 */
const prog = {
  seq: 0,
  timer: null,
  showTimer: null,
  startedAt: 0,
  expectedMs: 6000,
  mode: 'brief',
  shown: false,
  pct: 0, // 当前显示的百分比（收尾动画从这里补到 100）
  raf: null,
  doneTimer: null,
  leaveTimer: null,
};

function progressCfg(mode) {
  const cfg = state.config?.ui?.progress?.[mode] || {};
  const fallbackTitle =
    mode === 'upload' ? '正在处理这张照片' : mode === 'brief' ? '正在看图，想怎么摆' : '正在画图，请稍等';
  return {
    title: cfg.title || fallbackTitle,
    expectedMs: Number(cfg.expectedMs) || 6000,
    expectedMsPerImage: Number(cfg.expectedMsPerImage) || 25000,
    steps: Array.isArray(cfg.steps) && cfg.steps.length ? cfg.steps : ['准备中', '快好了'],
    hint: cfg.hint || '',
    slowHint: cfg.slowHint || '',
    done: cfg.done || '好了',
  };
}

function progressPaint(pct, stepText, hintText) {
  const bar = $('#progress-bar');
  const pctEl = $('#progress-pct');
  const stepEl = $('#progress-step');
  const hintEl = $('#progress-hint');
  prog.pct = pct;
  if (bar) bar.style.width = `${pct.toFixed(1)}%`;
  if (pctEl) pctEl.textContent = `${Math.round(pct)}%`;
  if (stepEl && stepText) stepEl.textContent = stepText;
  if (hintEl && hintText !== undefined) hintEl.textContent = hintText;
}

// 彻底清空弹窗状态（失败收起、淡出结束后用）
function progressReset() {
  progressPaint(0, ' ', '');
  const stepEl = $('#progress-step');
  const pctEl = $('#progress-pct');
  const hintEl = $('#progress-hint');
  if (stepEl) stepEl.textContent = '';
  if (pctEl) pctEl.textContent = '0%';
  if (hintEl) hintEl.textContent = '';
}

// 把当前进度用缓动补到 100%（完成时用，别让进度条"啪"一下消失）
// 补满期间保持原来的步骤文案，补到 100% 才切「完成」那句——不然会出现"文案说好了、进度才 7%"的怪感
function progressTo100(onDone) {
  const cfg = progressCfg(prog.mode);
  const bar = $('#progress-bar');
  if (bar) bar.style.transition = 'none'; // 逐帧自己算，避免和 CSS 过渡打架
  const stepEl = $('#progress-step');
  const keepStep = stepEl ? stepEl.textContent : '';
  const settle = () => {
    progressPaint(100, cfg.done, cfg.hint); // 补满了，这才宣布完成
    if (onDone) onDone();
  };
  const from = Math.min(100, prog.pct || 0);
  if (from >= 99.5) {
    settle();
    return;
  }
  // 剩余越多走得越久，但整体控制在 500–900ms，够看出"补满了"
  const duration = Math.min(900, Math.max(500, (100 - from) * 12));
  const t0 = performance.now();
  const seq = prog.seq;
  const step = () => {
    if (seq !== prog.seq) return;
    const k = Math.min(1, (performance.now() - t0) / duration);
    const eased = 1 - (1 - k) ** 2.2; // easeOutQuad 再陡一点
    progressPaint(from + (100 - from) * eased, keepStep, cfg.hint);
    if (k < 1) {
      prog.raf = requestAnimationFrame(step);
      return;
    }
    settle();
  };
  prog.raf = requestAnimationFrame(step);
}

function progressTick() {
  const cfg = progressCfg(prog.mode);
  const elapsed = Date.now() - prog.startedAt;
  const pct = Math.min(92, 92 * (1 - Math.exp(-elapsed / prog.expectedMs)));
  const steps = cfg.steps;
  const idx = Math.min(steps.length - 1, Math.floor((pct / 92) * steps.length));
  const slow = elapsed > prog.expectedMs * 1.5;
  progressPaint(pct, steps[idx], slow && cfg.slowHint ? cfg.slowHint : cfg.hint);
}

function startProgress(mode = 'brief', { total = 1, immediate = false } = {}) {
  const cfg = progressCfg(mode);
  prog.seq += 1;
  const seq = prog.seq;
  clearInterval(prog.timer);
  clearTimeout(prog.showTimer);
  clearTimeout(prog.doneTimer);
  clearTimeout(prog.leaveTimer);
  cancelAnimationFrame(prog.raf);
  prog.mode = mode;
  prog.startedAt = Date.now();
  prog.expectedMs = mode === 'image'
    ? Math.max(4000, cfg.expectedMsPerImage * Math.max(1, total))
    : Math.max(2000, cfg.expectedMs);
  const modal = $('#progress-modal');
  const title = $('#progress-title');
  const bar = $('#progress-bar');
  if (modal) {
    modal.classList.remove('is-leaving');
    modal.classList.remove('is-done');
  }
  if (bar) bar.style.transition = ''; // 恢复 CSS 过渡（正常阶段用）
  if (title) title.textContent = cfg.title;
  progressPaint(0, cfg.steps[0], cfg.hint);
  // 300ms 内返回就别闪一下（缓存命中、参数错误这类很快）；immediate 的步骤不等
  const showNow = () => {
    if (seq !== prog.seq) return;
    prog.shown = true;
    if (modal) modal.hidden = false;
    prog.timer = setInterval(progressTick, 120);
    progressTick();
  };
  if (immediate) {
    showNow();
    return;
  }
  prog.showTimer = setTimeout(showNow, 300);
}

// 收尾：先把进度缓动补到 100% → 停一下让人看到 → 淡出 → 再真正隐藏
function finishProgress(ok = true) {
  const seq = prog.seq;
  clearTimeout(prog.showTimer);
  clearInterval(prog.timer);
  prog.timer = null;
  const modal = $('#progress-modal');
  if (!prog.shown || !modal) {
    prog.shown = false;
    return;
  }
  if (!ok) {
    // 失败不假装完成，立刻收起
    prog.shown = false;
    modal.classList.remove('is-leaving');
    cancelAnimationFrame(prog.raf);
    modal.hidden = true;
    progressReset();
    return;
  }
  if (modal) modal.classList.add('is-done');
  progressTo100(() => {
    if (seq !== prog.seq) return;
    // 到 100% 后停留 420ms，再淡出 280ms
    prog.doneTimer = setTimeout(() => {
      if (seq !== prog.seq) return;
      modal.classList.add('is-leaving');
      prog.leaveTimer = setTimeout(() => {
        if (seq !== prog.seq) return;
        prog.shown = false;
        modal.hidden = true;
        modal.classList.remove('is-leaving');
        modal.classList.remove('is-done');
        progressReset();
      }, 280);
    }, 420);
  });
}

// HTML 上所有固定文案都带 data-t="key"；值来自 assets/prompts/ui.json 的 text 段。
// 取不到就保留 HTML 里的原文，JSON 写坏页面也不会白。
function applyUIText() {
  const dict = state.config?.ui?.text || {};
  document.querySelectorAll('[data-t]').forEach((el) => {
    const v = dict[el.dataset.t];
    if (typeof v === 'string' && v.trim()) el.textContent = v;
  });
  document.querySelectorAll('[data-t-title]').forEach((el) => {
    const v = dict[el.dataset.tTitle];
    if (typeof v === 'string' && v.trim()) el.title = v;
  });
  if (dict['app.pageTitle']) document.title = dict['app.pageTitle'];
}

// ---- 可选：商品海报 ----

function currentPosterCopy() {
  // 只认用户填的：没填就是空（不回落到商品档案/简报），删光就是海报上不显示
  return state.posterCopy || {};
}

function posterPlaceholders() {
  const rec = state.recognition?.source === 'vision' ? state.recognition : {};
  const brief = state.brief?.copy || {};
  return {
    '#p-name': rec.name || brief.title || '',
    '#p-origin': rec.origin || brief.originLabel || '',
    '#p-spec': rec.spec || '',
    '#p-price': rec.price || brief.price || '',
    '#p-points': (rec.sellingPoints || brief.points || []).join('、'),
  };
}

function posterDraft() {
  return {
    ...state.draft,
    copy: currentPosterCopy(),
    image: state.draft.source,
    imageKind: state.sourceQc?.cutoutOk === false ? 'photo' : 'cutout',
    aiImage: null,
    aiLabel: false,
  };
}

function renderPosterFields(fill = false) {
  const c = currentPosterCopy();
  const sugg = posterPlaceholders();
  const set = (id, value, hintText) => {
    const el = $(id);
    if (!el) return;
    if (fill) el.value = value ?? '';
    el.placeholder = hintText || '';
  };
  const hint = (uiKey, kind, value) => (value ? ph(uiKey, { [kind]: value }) : ph(`${uiKey}Empty`));
  set('#p-name', c.title, hint('posterTitle', 'title', sugg['#p-name']));
  set('#p-origin', c.originLabel, hint('posterOrigin', 'origin', sugg['#p-origin']));
  set('#p-spec', c.spec, hint('posterSpec', 'spec', sugg['#p-spec']));
  set('#p-price', c.price, hint('posterPrice', 'price', sugg['#p-price']));
  set('#p-points', (c.points || []).join('\n'), hint('posterPoints', 'points', sugg['#p-points']));
}

function updatePosterUI() {
  const on = state.posterEnabled;
  // 旧的「实拍抠图 + 模板排版」面板已切断：字段不再出现，海报改由图像模型生成
  const panel = $('#poster-panel');
  if (panel) panel.hidden = true;
  const block = $('#poster-block');
  if (block && !on) block.hidden = true;
  const btn = $('#btn-export');
  if (btn) btn.textContent = on ? '下载商品图和海报' : uiText('step4.download', '下载三个尺寸的图');
  const hint = $('#export-hint');
  if (hint) {
    hint.textContent = on
      ? uiText('hint.export.poster', '图已经做好了，点下面会把商品图和海报一起打包。')
      : uiText('hint.export.plain', '图已经做好了，点下面直接下载。');
  }
  state.draft.poster = {
    enabled: on,
    engine: 'ai',
    path: on ? state.posterPath || null : null,
  };
}

function mergePosterCopy(rec) {
  const base = state.brief?.copy || state.draft.copy || {};
  // 只用视觉识别结果和这次简报的文案；示例档案的兜底识别（source=profile）不算
  const r = rec && rec.source !== 'profile' ? rec : {};
  const points = (Array.isArray(r.sellingPoints) && r.sellingPoints.length ? r.sellingPoints : base.points) || [];
  state.posterCopy = {
    title: r.name || base.title || '',
    subtitle: base.subtitle || '',
    originLabel: r.origin || base.originLabel || '',
    spec: r.spec || base.spec || '',
    price: r.price || base.price || '',
    points: points.slice(0, 3),
    badge: base.badge || '',
  };
}

async function recognizeProduct({ fill = true } = {}) {
  if (!state.source) {
    toast(uiText('toast.needSource', '先上传一张产品照片'), 'error');
    return;
  }
  const status = $('#recognize-status');
  const btn = $('#btn-recognize');
  if (status) status.textContent = uiText('hint.recognize.running', '正在识别商品…');
  if (btn) btn.disabled = true;
  try {
    const json = await api('/api/ai/recognize', {
      method: 'POST',
      body: JSON.stringify({ source: state.source, demand: $('#demand').value.trim() }),
    });
    const rec = json.data.recognition;
    state.recognition = rec;
    // 识别出品类后，自动模式下的快捷词跟着换到对应农产品
    if ((state.chipCat || 'auto') === 'auto') {
      lastAutoChipCat = autoChipCat();
      state.chipOffset = 0;
      state.chipPin = null;
      renderChips();
    }
    if (fill) mergePosterCopy(rec);
    // 灰字跟着换成识别到的真实值（档案兜底不算）
    $('#f-title').placeholder = factPlaceholder('title', 'title');
    $('#f-origin').placeholder = factPlaceholder('originLabel', 'origin', 'origin');
    $('#f-price').placeholder = factPlaceholder('price', 'price');
    renderPosterFields(fill);
    const sourceLabel = rec.source === 'vision'
      ? uiText('source.vision', '视觉模型识别 · 置信度 {conf}%', { conf: Math.round((rec.confidence || 0) * 100) })
      : uiText('source.profile', '商品档案兜底（没配视觉模型）');
    const filled = [rec.name, rec.origin, rec.spec, rec.price].filter(Boolean).length
      + ((rec.sellingPoints || []).length ? 1 : 0);
    if (status) {
      status.textContent = fill
        ? uiText('hint.recognize.fill', '已填入 {count} 项 · {source}', { count: filled, source: sourceLabel })
        : uiText('hint.recognize.found', '识别到「{name}」（{source}）· 点「识别并填入」可一键填上', { name: rec.name, source: sourceLabel });
      // 失败/兜底的真实原因（如 ModelNotOpen、视觉模型调用失败）挂在 title 上，鼠标停在状态行能看
      status.title = rec.notes || '';
    }
    if (fill) {
      flashPosterFields();
      toast(uiText('toast.posterFilled', '已填入 {count} 项商品信息，可以再改', { count: filled }));
    }
    updatePosterUI();
    if (state.draft.aiImage) renderPosterPreview();
  } catch (err) {
    if (status) status.textContent = uiText('hint.recognize.failed', '识别失败，可以直接填下面的商品信息');
    toast(err.message, 'error');
  } finally {
    if (btn) btn.disabled = false;
  }
}

// 填完闪一下，不然"灰字变黑"几乎看不出变化
function flashPosterFields() {
  for (const sel of ['#p-name', '#p-origin', '#p-spec', '#p-price', '#p-points']) {
    const el = $(sel);
    if (!el) continue;
    el.classList.remove('field-flash');
    void el.offsetWidth; // 强制重排，动画才能重播
    el.classList.add('field-flash');
    setTimeout(() => el.classList.remove('field-flash'), 1200);
  }
}

async function renderPosterPreview() {
  // 海报现在是 AI 生成的图：直接把 job 里 poster 那张显示出来，不再请求模板预览
  const block = $('#poster-block');
  const img = $('#poster-preview');
  if (!state.posterEnabled || !state.posterImage) return;
  if (img) img.src = state.posterImage;
  if (block) block.hidden = false;
}

let posterTimer = null;
function schedulePosterPreview() {
  clearTimeout(posterTimer);
  posterTimer = setTimeout(() => {
    if (state.posterEnabled && state.draft.aiImage) renderPosterPreview();
  }, 350);
}

// 快捷词来自 assets/prompts/chips.json（服务端每次请求重读，改完刷新即可）
// v2 词库带品类（categories）与分组（groups）：先按品类筛，再按方向筛，最后按 weight 排
const FALLBACK_CHIPS = [
  { label: '餐厅', append: '餐厅', group: 'scene', cats: ['*'], mode: 'overlay', weight: 4 },
  { label: '木桌', append: '木桌', group: 'prop', cats: ['*'], mode: null, weight: 4 },
  { label: '纯色棚拍', append: '纯色棚拍', group: 'scene', cats: ['*'], mode: 'overlay', weight: 4 },
  { label: '高端', append: '高端', group: 'style', cats: ['*'], mode: null, weight: 4 },
  { label: '新鲜', append: '新鲜', group: 'angle', cats: ['*'], mode: null, weight: 3 },
  { label: '礼盒', append: '礼盒', group: 'format', cats: ['*'], mode: null, weight: 3 },
  { label: '海报感', append: '海报感', group: 'style', cats: ['*'], mode: null, weight: 3 },
  { label: '写上宣传语', append: '写上宣传语', group: 'copy', cats: ['*'], mode: 'in_image', weight: 4 },
];
const FALLBACK_CHIP_CATS = [{ id: 'other', label: '其他农品', keywords: [] }];
const FALLBACK_CHIP_GROUPS = [{ id: 'misc', label: '常用', order: 1 }];

function chipList() {
  const list = state.config?.chips;
  return Array.isArray(list) && list.length ? list : FALLBACK_CHIPS;
}

function chipCats() {
  const list = state.config?.chipCategories;
  return Array.isArray(list) && list.length ? list : FALLBACK_CHIP_CATS;
}

function chipGroups() {
  const list = state.config?.chipGroups;
  return Array.isArray(list) && list.length ? list : FALLBACK_CHIP_GROUPS;
}

// 与服务端 detectCategory 同一套规则：命中关键词长度平方和最高的品类胜出，
// 长词优先（「山茶油」不是茶叶），且至少有一个两字词命中（score ≥ 4），
// 避免「干净」的「干」、「橙色」的「橙」把品类带偏。
function detectChipCat(text) {
  const s = String(text || '').toLowerCase().replace(/\s+/g, '');
  if (!s) return '';
  let best = '';
  let bestScore = 0;
  for (const cat of chipCats()) {
    let score = 0;
    for (const kw of cat.keywords || []) {
      const k = String(kw).toLowerCase();
      if (k && s.includes(k)) score += k.length * k.length;
    }
    if (score >= 4 && score > bestScore) {
      best = cat.id;
      bestScore = score;
    }
  }
  return best;
}

// 优先级：识别结果 > 商品名 > 需求框。示例档案只是兜底，不参与品类判断，
// 否则默认的「水果 · 苹果」会把用户刚打的「五常大米」压掉。
function autoChipCat() {
  const candidates = [
    state.recognition?.category,
    state.recognition?.name,
    $('#f-title')?.value,
    $('#demand')?.value,
  ];
  for (const c of candidates) {
    const id = detectChipCat(c);
    if (id && id !== 'other') return id;
  }
  return '';
}

function activeChipCat() {
  const chosen = state.chipCat || 'auto';
  return chosen === 'auto' ? autoChipCat() : chosen;
}

function chipPool() {
  const cat = activeChipCat();
  const group = state.chipGroup || 'all';
  const list = chipList().filter((c) => {
    if (group !== 'all' && c.group !== group) return false;
    const cats = Array.isArray(c.cats) && c.cats.length ? c.cats : ['*'];
    // 没识别出品类时只出通用词（避免「大米」还没说就先推「一口爆汁」）；
    // 想看某品类的专属词，在「品类」下拉里手动选一个即可。
    if (!cat) return cats.includes('*');
    return cats.includes('*') || cats.includes(cat);
  });
  // 刚套用过推荐组合：把组合里的标签提到最前，保证一屏就能看全并高亮
  const pinned = state.chipPin instanceof Set ? state.chipPin : null;
  if (!pinned || !pinned.size) return list;
  return [...list.filter((c) => pinned.has(c.label)), ...list.filter((c) => !pinned.has(c.label))];
}

function chipBatch(pool = chipPool()) {
  if (pool.length <= CHIPS_PER_BATCH) return pool;
  const start = state.chipOffset % pool.length;
  const out = [];
  for (let i = 0; i < CHIPS_PER_BATCH; i += 1) out.push(pool[(start + i) % pool.length]);
  return out;
}

function initChipFilters() {
  const catSel = $('#chip-cat');
  const grpSel = $('#chip-group');
  if (!catSel || !grpSel) return;

  catSel.innerHTML = '';
  catSel.appendChild(new Option(uiText('chips.catAuto', '自动'), 'auto'));
  for (const c of chipCats()) catSel.appendChild(new Option(c.label, c.id));
  catSel.value = state.chipCat;

  grpSel.innerHTML = '';
  grpSel.appendChild(new Option(uiText('chips.groupAll', '全部'), 'all'));
  for (const g of chipGroups()) grpSel.appendChild(new Option(g.label, g.id));
  grpSel.value = state.chipGroup;

  catSel.addEventListener('change', () => {
    state.chipCat = catSel.value || 'auto';
    state.chipOffset = 0;
    state.chipPin = null;
    comboIndex = -1;
    renderChips();
  });
  grpSel.addEventListener('change', () => {
    state.chipGroup = grpSel.value || 'all';
    state.chipOffset = 0;
    state.chipPin = null;
    renderChips();
  });
}

// 一次只显示 6 个，点「换一批」在当前筛选结果里往后轮换
const CHIPS_PER_BATCH = 6;

function nextChips() {
  const total = chipPool().length;
  if (total <= CHIPS_PER_BATCH) return;
  state.chipOffset = (state.chipOffset + CHIPS_PER_BATCH) % total;
  renderChips();
}

function renderChips() {
  const box = $('#chips');
  if (!box) return;

  const catSel = $('#chip-cat');
  const grpSel = $('#chip-group');
  if (catSel) catSel.value = state.chipCat;
  if (grpSel) grpSel.value = state.chipGroup;

  const pool = chipPool();
  box.innerHTML = '';
  for (const chip of chipBatch(pool)) {
    const text = String(chip.append || chip.label || '').trim();
    if (!text) continue;
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'chip';
    b.dataset.label = chip.label || text;
    b.textContent = chip.label || text;
    b.title = text === (chip.label || '') ? '' : text;
    b.onclick = () => {
      const input = $('#demand');
      const cur = input.value.trim();
      if (!cur.includes(text)) input.value = cur ? `${cur}、${text}` : text;
      state.demand = input.value;
      input.focus();
      if (chip.mode) setMode(chip.mode);
    };
    box.appendChild(b);
  }
  if (!pool.length) {
    const tip = document.createElement('span');
    tip.className = 'chip-empty';
    tip.textContent = uiText('chips.empty', '这个方向下暂时没有词，换个方向试试');
    box.appendChild(tip);
  }

  // 自动品类的当前判断结果直接写在选项上，用户知道系统认成了什么
  if (catSel && catSel.options.length) {
    const autoCat = autoChipCat();
    const label = chipCats().find((c) => c.id === autoCat)?.label;
    catSel.options[0].textContent = label
      ? uiText('chips.catAutoNamed', '自动 · {name}', { name: label })
      : uiText('chips.catAuto', '自动');
  }
  // 品类/方向看上面的下拉就够了，这里只报当前筛选出多少词
  const sum = $('#chip-summary');
  if (sum) sum.textContent = uiText('chips.summary', '{count} 个可选', { count: pool.length });
  const more = $('#btn-more-chips');
  if (more) more.hidden = pool.length <= CHIPS_PER_BATCH;
}

// 用户边打需求边改品类时，自动模式下的词库跟着换（只在品类真的变了才重绘）
let autoChipTimer = null;
let lastAutoChipCat = '';

function scheduleAutoChipRefresh() {
  if ((state.chipCat || 'auto') !== 'auto') return;
  clearTimeout(autoChipTimer);
  autoChipTimer = setTimeout(() => {
    const cat = autoChipCat();
    if (cat === lastAutoChipCat) return;
    lastAutoChipCat = cat;
    state.chipOffset = 0;
    state.chipPin = null;
    comboIndex = -1;
    renderChips();
  }, 320);
}


// ---- 推荐组合：从标签库里挑好的一组，一键填进需求框 ----
let comboIndex = -1;

function combos() {
  const list = state.config?.combos;
  return Array.isArray(list) ? list.filter((c) => c && c.text) : [];
}

// 当前品类专属的组合排前面，全品类通用的组合补位（避免点了发现跟这单货没关系）
function comboPool() {
  const list = combos();
  const cat = activeChipCat();
  if (!cat) return list;
  const exact = [];
  const generic = [];
  for (const c of list) {
    const cats = Array.isArray(c.cats) && c.cats.length ? c.cats : ['*'];
    if (cats.includes(cat)) exact.push(c);
    else if (cats.includes('*')) generic.push(c);
  }
  const out = [...exact, ...generic];
  return out.length ? out : list;
}

function applyCombo(combo) {
  const input = $('#demand');
  if (!input || !combo || !combo.text) return;
  input.value = combo.text;
  state.demand = combo.text;
  if (combo.mode) setMode(combo.mode);
  // 组合限定了品类就把词库切过去，方向回到「全部」，让这一屏的标签尽量对上组合
  const cats = Array.isArray(combo.cats) ? combo.cats : [];
  if (cats.length && !cats.includes('*')) state.chipCat = cats[0];
  state.chipGroup = 'all';
  state.chipOffset = 0;
  state.chipPin = new Set(combo.labels || []);
  renderChips();
  const labels = new Set(combo.labels || []);
  document.querySelectorAll('#chips .chip').forEach((el) => {
    el.classList.toggle('on', labels.has(el.dataset.label || ''));
  });
  toast(uiText('toast.recombo', '已填入推荐组合：{name}', { name: combo.name || '' }));
}

function syncRecomboButton() {
  const btn = $('#btn-recombo');
  if (!btn) return;
  btn.hidden = combos().length === 0;
}

function textBlockHint(mode) {
  if (mode === 'in_image') return uiText('hint.textBlock.inImage', '这些字由 AI 直接画进画面（含商品名、产地、价格），模板不再重复');
  if (mode === 'overlay') return uiText('hint.textBlock.overlay', '全部由模板排在图上，改价格随时能改');
  return uiText('hint.textBlock.auto', '宣传语、商品名、产地、价格可能由 AI 画进画面，其余由模板排');
}

// in_image 下商品名/产地/价格已被画进像素：输入框锁住，避免"填了字却在图上重影"
function syncTextFieldsLock() {
  const locked = state.brief?.textMode === 'in_image';
  for (const [sel, key] of [
    ['#f-title', 'title'],
    ['#f-origin', 'originLabel'],
    ['#f-price', 'price'],
  ]) {
    const el = $(sel);
    if (!el) continue;
    el.disabled = locked;
    el.title = locked ? '这几个字已经由 AI 画进画面，想改请重新生成' : '';
    if (locked && el.value) {
      el.value = '';
      state.draft.copy[key] = '';
    }
  }
  const tb = $('#text-block-hint');
  if (tb && locked) tb.textContent = '商品名 / 产地 / 价格已经画进画面，改不了；想改只能重新生成。';
}

function setMode(mode) {
  state.mode = mode;
  $$('#modes .mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === mode));
  const tb = $('#text-block-hint');
  if (tb) tb.textContent = textBlockHint(mode);
  const hint = $('#brief-hint');
  if (mode === 'auto') hint.textContent = '一般模型会判断你是否要让 AI 直接把字写进图里；不确定时默认只出背景。';
  else if (mode === 'in_image') hint.textContent = '文字直接画进画面（进像素）：宣传语、价格、规格都可以；极限词和功效词会被拦住不写。';
  else hint.textContent = 'AI 只出无字底图，宣传语、价格、规格全部由模板 / 你后加，方便改价。';
  if (state.brief) hint.textContent += ' 模式已改，请重新生成设计简报。';
}

// 尺寸按钮的文案也在 ui.json 里（text.size.*），取不到用兜底
const SIZE_CHOICES = [
  { key: '1:1', labelKey: 'size.1of1', hintKey: 'size.1of1.hint', label: '主图 1:1', hint: '店铺主图' },
  { key: '3:4', labelKey: 'size.3of4', hintKey: 'size.3of4.hint', label: '竖版 3:4', hint: '视频封面' },
  { key: 'detail', labelKey: 'size.detail', hintKey: 'size.detail.hint', label: '详情长图', hint: '详情页' },
];

function pickedSizes() {
  const list = (state.autoSizes || []).filter((k) => SIZE_CHOICES.some((c) => c.key === k));
  return list.length ? list : ['1:1'];
}

function renderSizePicker() {
  const box = $('#size-picker');
  if (!box) return;
  box.innerHTML = '';
  for (const choice of SIZE_CHOICES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `size-chip${state.autoSizes.includes(choice.key) ? ' active' : ''}`;
    const label = uiText(choice.labelKey, choice.label);
    const hint = uiText(choice.hintKey, choice.hint);
    b.innerHTML = `${esc(label)}<small>${esc(hint)}</small>`;
    b.onclick = () => {
      const on = state.autoSizes.includes(choice.key);
      if (on && state.autoSizes.length === 1) return toast(uiText('toast.sizeMin', '至少留一个尺寸'), 'error');
      state.autoSizes = on ? state.autoSizes.filter((k) => k !== choice.key) : [...state.autoSizes, choice.key];
      renderSizePicker();
    };
    box.appendChild(b);
  }
}

function renderSizes() {  const box = $('#size-tabs');
  if (!box) return;
  renderSizeTabs(box, state.config?.sizes || ['1:1', '3:4', 'detail'], state.size, (s) => {
    state.size = s;
    renderSizes();
    applyCanvasSize();
    preview();
  });
  applyCanvasSize();
}

function applyCanvasSize() {
  const c = $('#canvas');
  c.classList.remove('size-3-4', 'size-detail');
  if (state.size === '3:4') c.classList.add('size-3-4');
  if (state.size === 'detail') c.classList.add('size-detail');
}

// 单层样式面板：填充 / 字体 / 边框 / 背景 / 字号 / 圆角（与 lab 共用 decor-core）
let layerPanel = null;
function initLayerPanel() {
  if (layerPanel) return;
  layerPanel = mountLayerStylePanel({
    root: $('#layer-style'),
    getLayer: () => state.draft.overlay.textLayers.find((l) => l.id === state.selLayerId) || null,
    getStyle: (layer) =>
      (state.config?.textStyles || []).find((s) => s.id === layer.styleId) || state.config?.textStyles?.[0] || {},
    fonts: state.config?.fonts || [],
    onChange: () => preview(),
  });
}

function renderFrames() {
  renderFrameOptions($('#frame-select'), state.config?.materials || [], state.draft.overlay.frameId || '');
}

function renderTemplates() {
  renderTemplateOptions($('#template-select'), state.config?.templates || [], state.templateId);
}

function renderSourceMeta() {
  const box = $('#source-meta');
  box.innerHTML = '';
  if (!state.source) return;
  const img = document.createElement('img');
  img.src = `/${state.source}`;
  img.alt = '原图';
  const text = document.createElement('div');
  text.className = 'sm-text';
  text.innerHTML = `<b>原图已处理</b>${esc(state.sourceQc?.size || '')} · ${state.sourceQc?.cutoutOk ? '抠图成功' : '保留原图'}`;
  box.append(img, text);
  const st = $('#source-state');
  if (st) st.textContent = '已上传';
}

function renderQC(qc) {
  // 质检块已从页面移除；留着这个函数是为了不打断 upload() 的调用链
  const box = $('#qc');
  if (!box) return;
  if (!qc) {
    box.innerHTML = '';
    return;
  }
  const label = { pass: '可用', warn: '能出，但注意', block: '建议换图' }[qc.level] || '未知';
  const m = qc.metrics || {};
  box.innerHTML = `
    <span class="qc-badge ${esc(qc.level || '')}">${esc(label)}</span>
    <span>清晰度 ${esc(m.sharpness ?? '—')} · 主体 ${m.subjectRatio != null ? Math.round(m.subjectRatio * 100) + '%' : '—'} · 白底 ${m.whiteRatio != null ? Math.round(m.whiteRatio * 100) + '%' : '—'}</span>
    <ul>${(qc.hints || []).map((h) => `<li>${esc(h)}</li>`).join('')}</ul>`;
}

function renderIntent() {
  const line = $('#intent-mode');
  const conf = $('#intent-conf');
  const reason = $('#intent-reason');
  const actions = $('#intent-actions');
  if (!state.brief) {
    if (line) line.textContent = 'AI 会先判断：把字写进图里，还是只做背景。';
    if (conf) conf.hidden = true;
    if (reason) reason.hidden = true;
    if (actions) actions.hidden = true;
    return;
  }
  const inImage = state.brief.textMode === 'in_image';
  if (line) {
    line.textContent = inImage
      ? `AI 会把「${state.brief.slogan || '宣传语'}」写进图里`
      : 'AI 只做背景，文字由你自己加';
  }
  if (conf) {
    conf.hidden = false;
    conf.textContent = `${state.intent?.degrade === 'L0' ? '模型判断' : '规则兜底'} · 置信度 ${Math.round((state.brief.confidence || 0) * 100)}%`;
  }
  if (reason) {
    reason.hidden = false;
    reason.textContent = state.brief.reason || '';
  }
  const clarify = $('#intent-clarify');
  if (clarify) {
    if (state.brief.clarify) {
      clarify.hidden = false;
      clarify.textContent = `要不要再确认一下：${state.brief.clarify}`;
    } else {
      clarify.hidden = true;
    }
  }
  if (actions) actions.hidden = false;
  // 宣传语也不预填：留空就用 AI 定好的那句（放在 placeholder 里提示）
  const sloganInput = $('#slogan');
  if (sloganInput) {
    sloganInput.value = '';
    sloganInput.placeholder = ph('slogan');
  }
  $$('[data-intent]').forEach((b) => {
    b.classList.toggle('active', b.dataset.intent === state.brief.textMode);
  });
  const trace = Array.isArray(state.intent?.trace) ? state.intent.trace.join(' · ') : '';
  const traceEl = $('#brief-trace');
  if (traceEl) traceEl.textContent = trace;
  const peekImage = $('#prompt-image');
  const peekNegative = $('#prompt-negative');
  if (peekImage) peekImage.textContent = state.brief.imagePrompt || '—';
  if (peekNegative) peekNegative.textContent = state.brief.negativePrompt || '—';
}

function updateChecklist() {
  // 清单已收进步骤状态里，这里只负责刷新四个步骤的角标
  updateStepState();
}

/** 每一步的状态标记：未开始 / 进行中 / 已完成 —— 农户一眼知道走到哪了 */
function updateStepState() {
  const hasSource = Boolean(state.source);
  const hasBrief = Boolean(state.brief);
  const hasCandidates = state.candidates.length > 0;
  const docs = [
    [1, hasSource, false],
    [2, hasBrief, hasSource && !hasBrief],
    [3, hasCandidates, hasBrief && !hasCandidates],
    [4, state.exported, hasCandidates && !state.exported],
  ];
  for (const [n, done, doing] of docs) {
    const el = $(`#state-${n}`);
    if (!el) continue;
    el.classList.toggle('done', done);
    el.classList.toggle('doing', !done && doing);
    el.textContent = done ? '已完成' : doing ? '进行中' : '未开始';
  }
}

function scrollToStep(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const top = el.getBoundingClientRect().top + window.scrollY - 74;
  window.scrollTo({ top, behavior: 'smooth' });
}

async function upload(file) {
  if (!file) return;
  setBusy(true, '解析原图…');
  setStatus('解析中…');
  // 和简报/出图用同一个假进度弹窗（照片处理也常常要等几秒：解码 + 抠图 + 质检）
  startProgress('upload', { immediate: true });
  let uploadOk = false;
  try {
    const res = await fetch('/api/ingest', {
      method: 'POST',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: await file.arrayBuffer(),
    });
    const j = await res.json();
    if (!res.ok || j.error) throw new Error(j.error || '解析失败');
    state.source = j.use;
    state.sourceQc = j;
    state.sourceUrl = `/${j.use}`;
    state.draft.source = j.use;
    state.draft.aiImage = null;
    state.draft.brief = null;
    state.draft.overlay = { textLayers: [], frameId: '' };
    state.draft.aiLabel = false;
    state.brief = null;
    state.intent = null;
    state.candidates = [];
    state.selectedIndex = -1;
    state.job = null;
    state.exported = false;
    state.recognition = null;
    state.posterCopy = null;
    if (state.posterUrl) {
      URL.revokeObjectURL(state.posterUrl);
      state.posterUrl = null;
    }
    $('#poster-block').hidden = true;
    $('#poster-preview')?.removeAttribute('src');
    const recStatus = $('#recognize-status');
    if (recStatus) recStatus.textContent = '还没识别';
    $('#show-ai-label').checked = state.draft.aiLabel === true;
    $('#frame-select').value = '';
    $('#text-layers').innerHTML = '';
    $('#result-block').hidden = true;
    $('#ai-result')?.removeAttribute('src');
    renderIntent();
    if (state.previewUrl) {
      URL.revokeObjectURL(state.previewUrl);
      state.previewUrl = null;
    }
    $('#preview').removeAttribute('src');
    $('#canvas').classList.remove('has-preview');
    $('#placeholder').hidden = false;
    $('#overlay-layer').innerHTML = '';
    state.compare = false;
    $('#btn-compare').textContent = '对比原图';
    const st = $('#source-state');
  if (st) st.textContent = '已上传';
    renderSourceMeta();
    renderQC(j);
    setStatus('原图已处理');
    uploadOk = true;
    toast(uiText('toast.uploadDone', '原图已处理，可以写需求了'));
    updateChecklist();
    scrollToStep('step-2');
  } catch (err) {
    toast(err.message, 'error');
    setStatus('解析失败');
  } finally {
    finishProgress(uploadOk);
    setBusy(false);
  }
}

async function runBrief() {
  if (!state.source) {
    toast(uiText('toast.needSourceFirst', '先上传一张实拍原图'), 'error');
    return;
  }
  const demand = $('#demand').value.trim();
  state.demand = demand;
  setBusy(true, '生成设计简报…');
  setStatus('理解需求…');
  startProgress('brief');
  let briefOk = false;
  try {
    const json = await api('/api/ai/brief', {
      method: 'POST',
      body: JSON.stringify({
        demand,
        mode: state.mode,
        source: state.source,
        slogan: $('#slogan').value.trim(),
        // 用户填的商品名/产地/价格：in_image 时也交给 AI 写进画面
        texts: {
          title: ($('#f-title').value || '').trim(),
          originLabel: ($('#f-origin').value || '').trim(),
          price: ($('#f-price').value || '').trim(),
        },
        // 照片识别结果（真实商品）一起带上：没填商品名时，让提示词按识别到的实物写，
        // 而不是退回示例档案的苹果
        recognition: state.recognition?.source === 'vision' ? state.recognition : null,
        // 勾了海报就一起让模型产出海报提示词（posterPrompt）
        poster: Boolean(state.posterEnabled),
      }),
    });
    const data = json.data;
    state.brief = data.brief;
    state.intent = data;
    state.templateId = data.brief.templateId || state.templateId;
    state.draft.brief = data.brief;
    const pixelKeys = Array.isArray(data.brief.imageKeys) ? data.brief.imageKeys : [];
    state.draft.copy = {
      // 标题/产地/价格只认用户输入：不填就空着，brief 的文案只进 placeholder 当提示
      title: state.draft.copy?.title ?? '',
      originLabel: state.draft.copy?.originLabel ?? '',
      price: state.draft.copy?.price ?? '',
      subtitle: data.brief.copy.subtitle,
      points: data.brief.copy.points,
      badge: data.brief.copy.badge,
    };
    // in_image 时这些字已经由 AI 画进画面，模板不能再画一遍
    for (const key of pixelKeys) {
      if (key === 'title' || key === 'originLabel' || key === 'price') state.draft.copy[key] = '';
    }
    state.draft.textMode = data.brief.textMode;
    $('#f-title').placeholder = factPlaceholder('title', 'title');
    $('#f-origin').placeholder = factPlaceholder('originLabel', 'origin', 'origin');
    $('#f-price').placeholder = factPlaceholder('price', 'price');
    if (state.posterEnabled) {
      if (state.recognition && !state.posterCopy) mergePosterCopy(state.recognition);
      renderPosterFields();
      updatePosterUI();
    }
    renderIntent();
    renderTemplates();
    const tb = $('#text-block-hint');
    if (tb) tb.textContent = textBlockHint(data.brief.textMode);
    syncTextFieldsLock();
    $('#brief-hint').textContent = uiText('hint.brief.done', '简报已生成（{mode}）。改模式后请重新生成。', {
      mode: data.degrade === 'L0' ? '模型判断' : '规则兜底',
    });
    // 需求没写：服务端从推荐组合里随机取了一组，明确告诉用户这批图是按哪组出的
    if (data.brief.demandSource === 'combo' && data.brief.comboName) {
      $('#brief-hint').textContent += ` ${uiText('hint.brief.combo', '需求没写，已随机按「{combo}」这组出图。', { combo: data.brief.comboName })}`;
    }
    // 商品名/产地空着也能出图：明确告诉用户画面按实物+需求来，不会拿示例档案充数
    if (!data.brief.copy?.title) {
      $('#brief-hint').textContent += ` ${uiText('hint.brief.noFacts', '没填商品名/产地不影响出图：画面按你上传的实物和需求生成。')}`;
      // 图上文字来自中性宣传语库时，把抽到的那一句亮出来，方便用户判断要不要换
      if (data.brief.neutralSlogan && data.brief.slogan) {
        $('#brief-hint').textContent += ` ${uiText('hint.brief.neutralSlogan', '图上文字用了一句通用宣传语「{slogan}」。', { slogan: data.brief.slogan })}`;
      }
    }
    // 用户填的字命中合规点（如「富硒」需要检测报告）：只提示，不改写用户内容
    const notes = Array.isArray(data.brief.complianceNotes) ? data.brief.complianceNotes : [];
    if (notes.length) {
      const warn = notes.map((n) => `「${n.text}」${n.hint ? `（${n.hint}）` : ''}`).join('；');
      $('#brief-hint').textContent += ` 合规提示：${warn}。图上仍按你填的写，上架前请备好证明。`;
    }
    setStatus(`简报完成 · ${data.ms}ms`);
    toast(data.degrade === 'L0' ? uiText('toast.briefModel', '一般模型已给出设计简报') : uiText('toast.briefFallback', '模型不可用，已用规则兜底'));
    updateChecklist();
    scrollToStep('step-3');
    briefOk = true;
  } catch (err) {
    toast(err.message, 'error');
    setStatus('简报失败');
  } finally {
    setBusy(false);
    finishProgress(briefOk);
  }
}

async function pollJob(id) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    const timer = setInterval(async () => {
      try {
        const json = await api(`/api/ai/jobs/${id}`);
        const job = json.data;
        if (job.status === 'queued') setStatus('排队中…');
        if (job.status === 'running') setStatus('生成中…');
        if (job.status === 'done') {
          clearInterval(timer);
          state.job = job;
          const images = job.images || [];
          // 海报单独拿出来显示，不进「AI 生成的图」候选
          const posterImg = images.find((i) => i.slot === 'poster');
          if (posterImg) {
            state.posterImage = posterImg.url || `/${posterImg.path}`;
            state.posterPath = posterImg.path || null;
            updatePosterUI();
            renderPosterPreview();
          }
          state.candidates = images.filter((i) => i.slot !== 'poster');
          renderResult();
          if (state.candidates.length) selectCandidate(0);
          setBusy(false);
          setStatus(job.cached ? '命中缓存' : '生成完成');
          toast(job.cached ? uiText('toast.cached', '命中缓存，没有重复扣费') : uiText('toast.generated', '商品图已生成'));
          updateChecklist();
          resolve(job);
        } else if (job.status === 'failed') {
          clearInterval(timer);
          setBusy(false);
          setStatus('生成失败');
          toast(job.error || uiText('toast.generateFailed', '生成失败'), 'error');
          reject(new Error(job.error || '生成失败'));
        } else if (Date.now() - started > 180000) {
          clearInterval(timer);
          setBusy(false);
          toast(uiText('toast.timeout', '生成超时，请重试'), 'error');
          reject(new Error('timeout'));
        }
      } catch (err) {
        clearInterval(timer);
        setBusy(false);
        reject(err);
      }
    }, 700);
  });
}

async function generate() {
  if (!state.source) return toast(uiText('toast.needSourcePlain', '先上传原图'), 'error');
  if (!state.brief) return toast(uiText('toast.needBrief', '先生成设计简报'), 'error');
  // 勾海报是在出简报之后才勾的：补一次简报，拿到 posterPrompt
  if (state.posterEnabled && !state.brief.posterPrompt) await runBrief();
  if (!state.brief) return toast(uiText('toast.needBrief', '先生成设计简报'), 'error');
  state.posterImage = null;
  state.posterPath = null;
  setBusy(true, '生图任务已提交…');
  setStatus('提交任务…');
  let genOk = false;
  try {
    const sizes = pickedSizes();
    // 勾了海报就多出一张：同一批任务里带 poster slot，用 brief.posterPrompt
    if (state.posterEnabled) sizes.push('poster');
    startProgress('image', { total: sizes.length });
    const json = await api('/api/ai/generate', {
      method: 'POST',
      body: JSON.stringify({
        brief: state.brief,
        source: state.source,
        textMode: state.brief.textMode,
        sizes,
      }),
    });
    await pollJob(json.data.id);
    if (state.candidates.length) scrollToStep('step-3');
    genOk = true;
  } catch (err) {
    toast(err.message, 'error');
    setBusy(false);
    setStatus('生成失败');
  } finally {
    finishProgress(genOk);
  }
}

function renderResult() {
  const block = $('#result-block');
  const img = $('#ai-result');
  const picked = state.candidates[state.selectedIndex] || state.candidates[0];
  if (!picked) {
    if (block) block.hidden = true;
    return;
  }
  if (block) block.hidden = false;
  if (img) img.src = `/${picked.path}`;
  const hint = $('#result-hint');
  if (hint) hint.textContent = state.job?.cached ? uiText('hint.result.cached', '已用这张（缓存命中）') : uiText('hint.result.used', '已自动用在下一步');
}

function selectCandidate(index) {
  const img = state.candidates[index];
  if (!img) return;
  state.selectedIndex = index;
  state.aiImage = { path: img.path, provider: state.job?.provider, model: state.job?.model, seed: img.index };
  state.draft.aiImage = { ...state.aiImage };
  // 每个尺寸用自己那张图：{ '1:1': path, '3:4': path, ... }
  const bySlot = {};
  for (const item of state.candidates) {
    const slot = item.slot || '1:1';
    if (item.path) bySlot[slot] = item.path;
  }
  state.draft.aiImages = bySlot;
  state.draft.sizes = Object.keys(bySlot);
  state.draft.brief = state.brief;
  state.draft.textMode = state.brief.textMode;

  // overlay 模式：自动把宣传语作为一个可拖动文字层加进去，方便验收
  if (state.brief.textMode === 'overlay' && state.brief.slogan && !state.draft.overlay.textLayers.some((l) => l.auto)) {
    state.draft.overlay.textLayers.push({
      id: uid(),
      text: state.brief.slogan,
      styleId: state.brief.textStyle || 'tag-accent',
      x: 0.60,
      y: 0.06,
      w: 0.32,
      auto: true,
    });
  }

  renderResult();
  renderTextLayers();
  preview();
  if (state.posterEnabled) renderPosterPreview();
  updateChecklist();
  scrollToStep('step-3');
}

async function preview() {
  if (!state.draft.aiImage?.path) {
    $('#canvas').classList.remove('has-preview');
    $('#placeholder').hidden = false;
    return;
  }
  const token = ++state.previewSeq;
  state.exported = false;
  updateChecklist();
  setBusy(true, '排版中…');
  try {
    const { blob, ms, warnings } = await requestPreview({
      templateId: state.templateId,
      size: state.size,
      draft: state.draft,
    });
    if (token !== state.previewSeq) return;
    if (state.previewUrl) URL.revokeObjectURL(state.previewUrl);
    state.previewUrl = URL.createObjectURL(blob);
    $('#preview').src = state.previewUrl;
    $('#canvas').classList.add('has-preview');
    $('#placeholder').hidden = true;
    $('#render-meta').textContent = `${ms} ms`;
    $('#warn').textContent = warnings.length ? `注意：${warnings.join('；')}` : '';
    state.compare = false;
    $('#btn-compare').textContent = '对比原图';
    $('#overlay-layer').style.display = '';
    renderOverlayProxies();
    updateChecklist();
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    if (token === state.previewSeq) setBusy(false);
  }
}

function renderOverlayProxies() {
  renderProxies($('#overlay-layer'), state.draft.overlay.textLayers, $('#canvas'), () => preview());
}

function renderTextLayers() {
  renderLayerRows($('#text-layers'), state.draft.overlay.textLayers, {
    selectedId: state.selLayerId,
    onSelect: (id) => {
      state.selLayerId = state.selLayerId === id ? '' : id;
      renderTextLayers();
    },
    onDelete: (id) => {
      state.draft.overlay.textLayers = state.draft.overlay.textLayers.filter((x) => x.id !== id);
      if (state.selLayerId === id) state.selLayerId = '';
      renderTextLayers();
      preview();
    },
  });
  initLayerPanel();
  layerPanel?.sync();
}

function addText() {
  const input = $('#text-input');
  const text = input.value.trim();
  if (!text) return toast(uiText('toast.needText', '先输入一句宣传语'), 'error');
  if (!state.draft.aiImage) return toast(uiText('toast.needImage', '先生成并选一张底图'), 'error');
  const layer = makeTextLayer({ text, styleId: state.styleId });
  state.draft.overlay.textLayers.push(layer);
  state.selLayerId = layer.id; // 新加的这层直接选中，方便马上调样式
  input.value = '';
  renderTextLayers();
  preview();
}

async function exportZip() {
  if (!state.draft.aiImage) return toast(uiText('toast.needImage', '先生成并选一张底图'), 'error');
  setBusy(true, '打包中…');
  setStatus('导出中…');
  try {
    const draft = {
      ...state.draft,
      // 海报用图像模型生成的那张（engine=ai）；旧的模板排版仅在 engine=template 时才会用到
      poster: state.posterEnabled
        ? { enabled: true, engine: 'ai', path: state.posterPath || null }
        : { enabled: false },
    };
    const res = await fetch('/api/ai/export', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateId: state.templateId, draft }),
    });
    if (!res.ok) throw new Error(await res.text());
    const blob = await res.blob();
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    const baseName = String(state.draft.copy?.title || '').replace(/[\\/:*?"<>|]/g, '').trim().slice(0, 20) || '商品图';
    a.download = `${baseName}-商品图.zip`;
    a.click();
    URL.revokeObjectURL(a.href);
    state.exported = true;
    updateChecklist();
    const hint = $('#export-hint');
    if (hint) {
      hint.textContent = state.posterEnabled
        ? uiText('hint.export.done.poster', '已下载到你的「下载」文件夹，里面有商品图和一张海报。')
        : uiText('hint.export.done.plain', '已下载到你的「下载」文件夹，共三个尺寸。');
    }
    toast(
      state.posterEnabled
        ? uiText('toast.exportDone.poster', '已导出 ZIP：含三尺寸、海报、AI 底图、原图和 manifest')
        : uiText('toast.exportDone.plain', '已导出 ZIP：含三尺寸、AI 底图、原图和 manifest'),
    );
    setStatus(uiText('status.exported', '已导出'));
  } catch (err) {
    toast(err.message, 'error');
  } finally {
    setBusy(false);
  }
}

function setupEvents() {
  const file = $('#file');
  file.addEventListener('change', (e) => upload(e.target.files?.[0]));
  $('#btn-more-chips')?.addEventListener('click', () => {
    nextChips();
    toast(uiText('toast.chipsRefreshed', '换了一批'));
  });

  // 推荐组合：一次点一组，再点换下一组（替代让用户自己挑标签）
  $('#btn-recombo')?.addEventListener('click', (ev) => {
    ev.preventDefault();
    const list = comboPool();
    if (!list.length) {
      toast(uiText('toast.recomboEmpty', '还没有配置推荐组合'), 'error');
      return;
    }
    comboIndex = (comboIndex + 1) % list.length;
    applyCombo(list[comboIndex]);
  });

  const dz = $('#dropzone');
  dz.addEventListener('dragover', (e) => {
    e.preventDefault();
    dz.classList.add('dragover');
  });
  dz.addEventListener('dragleave', () => dz.classList.remove('dragover'));
  dz.addEventListener('drop', (e) => {
    e.preventDefault();
    dz.classList.remove('dragover');
    upload(e.dataTransfer?.files?.[0]);
  });

  $('#demand').addEventListener('input', (e) => {
    state.demand = e.target.value;
    scheduleAutoChipRefresh();
  });
  // 商品名也能决定品类（用户可能只填名字不写需求）
  $('#f-title')?.addEventListener('input', scheduleAutoChipRefresh);

  $$('#modes .mode').forEach((b) => {
    b.addEventListener('click', () => setMode(b.dataset.mode));
  });

  $('#btn-brief').addEventListener('click', runBrief);
  $('#btn-generate').addEventListener('click', generate);

  $$('[data-intent]').forEach((b) => {
    b.addEventListener('click', () => {
      setMode(b.dataset.intent);
      runBrief();
    });
  });

  $('#btn-add-text').addEventListener('click', addText);
  $('#text-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') addText();
  });

  let copyTimer = null;
  const scheduleCopy = () => {
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (state.draft.aiImage) preview();
    }, 350);
  };
  // 写什么就画什么：空串也写入（resolve 用 hasOwn 判定，空串 = 图上不显示）
  const bindCopy = (sel, key) => {
    $(sel).addEventListener('input', (e) => {
      state.draft.copy[key] = e.target.value;
      scheduleCopy();
    });
  };
  bindCopy('#f-title', 'title');
  bindCopy('#f-origin', 'originLabel');
  bindCopy('#f-price', 'price');

  $('#poster-toggle').addEventListener('change', async (e) => {
    state.posterEnabled = e.target.checked;
    if (!state.posterEnabled) {
      if (state.posterUrl) {
        URL.revokeObjectURL(state.posterUrl);
        state.posterUrl = null;
      }
      const block = $('#poster-block');
      if (block) block.hidden = true;
      state.exported = false;
      updatePosterUI();
      updateChecklist();
      return;
    }
    // 海报改由图像模型生成：勾选后不再识别、不填字段，导出时多一张 AI 竖版海报
    updatePosterUI();
    updateChecklist();
    if (state.posterImage) renderPosterPreview();
  });

  $('#btn-recognize')?.addEventListener('click', () => recognizeProduct({ fill: true }));
  $('#btn-refresh-poster')?.addEventListener('click', renderPosterPreview);

  const ensurePosterCopy = () => {
    state.posterCopy = state.posterCopy || { title: '', originLabel: '', spec: '', price: '', points: [] };
    return state.posterCopy;
  };
  const bindPosterField = (id, key) => {
    const el = $(id);
    if (!el) return;
    el.addEventListener('input', (e) => {
      ensurePosterCopy()[key] = e.target.value;
      schedulePosterPreview();
    });
  };
  bindPosterField('#p-name', 'title');
  bindPosterField('#p-origin', 'originLabel');
  bindPosterField('#p-spec', 'spec');
  bindPosterField('#p-price', 'price');
  $('#p-points')?.addEventListener('input', (e) => {
    ensurePosterCopy().points = e.target.value
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 3);
    schedulePosterPreview();
  });

  $('#template-select').addEventListener('change', (e) => {
    state.templateId = e.target.value;
    preview();
  });
  $('#frame-select').addEventListener('change', (e) => {
    state.draft.overlay.frameId = e.target.value;
    updateChecklist();
    preview();
  });

  $('#show-badge').addEventListener('change', (e) => {
    state.draft.toggles.badge = e.target.checked;
    preview();
  });
  $('#show-points').addEventListener('change', (e) => {
    state.draft.toggles.points = e.target.checked;
    preview();
  });
  $('#show-price').addEventListener('change', (e) => {
    state.draft.toggles.price = e.target.checked;
    preview();
  });
  $('#show-ai-label').addEventListener('change', (e) => {
    state.draft.aiLabel = e.target.checked;
    updateChecklist();
    preview();
  });

  // 排版大小：信息区厚度 / 模板字号（写进 draft.layout，服务端按缺省 1 处理）
  let layoutTimer = null;
  const applyLayout = () => {
    const panelScale = Number($('#layout-panel').value);
    const textScale = Number($('#layout-text').value);
    state.draft.layout = { panelScale, textScale };
    $('#layout-panel-val').textContent = `×${panelScale.toFixed(2)}`;
    $('#layout-text-val').textContent = `×${textScale.toFixed(2)}`;
    clearTimeout(layoutTimer);
    layoutTimer = setTimeout(() => {
      if (state.draft.aiImage) preview();
    }, 200);
  };
  $('#layout-panel').addEventListener('input', applyLayout);
  $('#layout-text').addEventListener('input', applyLayout);

  // 打开弹窗时把滑杆同步成当前值（没设过就是 ×1.00）
  const syncLayoutSliders = () => {
    const scale = state.draft.layout || {};
    const p = Number(scale.panelScale) || 1;
    const t = Number(scale.textScale) || 1;
    $('#layout-panel').value = String(p);
    $('#layout-text').value = String(t);
    $('#layout-panel-val').textContent = `×${p.toFixed(2)}`;
    $('#layout-text-val').textContent = `×${t.toFixed(2)}`;
  };
  window.__syncLayoutSliders = syncLayoutSliders;
  syncLayoutSliders();

  $('#btn-compare').addEventListener('click', () => {
    if (!state.sourceUrl || !state.previewUrl) return toast(uiText('toast.needImageCompare', '先生成一张底图'), 'error');
    state.compare = !state.compare;
    $('#preview').src = state.compare ? state.sourceUrl : state.previewUrl;
    $('#btn-compare').textContent = state.compare ? '回到成品' : '对比原图';
    $('#overlay-layer').style.display = state.compare ? 'none' : '';
  });

  $('#btn-export').addEventListener('click', exportZip);

  // 第 4 步的装饰面板：默认不出现，点了才弹
  const modal = $('#decor-modal');
  $('#btn-open-decor')?.addEventListener('click', () => {
    initLayerPanel();
    window.__syncLayoutSliders?.();
    renderFrames();
    renderTemplates();
    if (typeof modal.showModal === 'function') modal.showModal();
    else modal.setAttribute('open', '');
    applyCanvasSize();
    preview();
  });
  $('#btn-close-decor')?.addEventListener('click', () => modal.close());
  modal?.addEventListener('click', (e) => {
    if (e.target === modal) modal.close();
  });
  $('#btn-regenerate')?.addEventListener('click', () => generate());
}

async function boot() {
  try {
    const res = await fetch('/api/ai/config');
    const json = await res.json();
    if (!json.ok) throw new Error(json.error || '配置读取失败');
    state.config = json.data;
    applyUIText(); // 先用 ui.json 的文案刷一遍页面（取不到就保留 HTML 原文）
    syncRecomboButton(); // 没配推荐组合就把按钮藏起来
    state.product = json.data.product;
    state.templateId = json.data.templates?.[0]?.id || 'overlay-bottom-01';
    state.posterTemplateId = json.data.posterTemplates?.[0]?.id || 'poster-vertical-01';
    // 图上文字只认用户填写：显式置空，不继承示例档案（清空 = 图上不显示）
    state.draft.copy = {
      title: '',
      originLabel: '',
      price: '',
      subtitle: '',
      points: [],
      badge: '',
    };
    $('#f-title').value = '';
    $('#f-origin').value = '';
    $('#f-price').value = '';
    // 初始灰字也不拿示例档案的苹果充数；识别/简报之后才有真实值
    $('#f-title').placeholder = factPlaceholder('title', 'title');
    $('#f-origin').placeholder = factPlaceholder('originLabel', 'origin', 'origin');
    $('#f-price').placeholder = factPlaceholder('price', 'price');
    $('#slogan').placeholder = ph('slogan');
    $('#demand').placeholder = ph('demand');
    $('#text-input').placeholder = ph('decorText');
    state.draft.aiLabel = false;
    $('#show-ai-label').checked = state.draft.aiLabel;
    state.draft.overlay = { textLayers: [], frameId: '' };
    state.draft.poster = { enabled: false, templateId: state.posterTemplateId, copy: null };
    syncTextFieldsLock();
    renderProvider();
    initChipFilters();
    lastAutoChipCat = autoChipCat();
    renderChips();
    renderModes();
    renderSizes();
    renderSizePicker();
    initLayerPanel();
    renderFrames();
    renderTemplates();
    renderPosterFields();
    updatePosterUI();
    setupEvents();
    setMode('auto');
    updateChecklist();
    setStatus('就绪');
    const q = new URLSearchParams(location.search);
    if (q.get('demand')) {
      $('#demand').value = q.get('demand');
      state.demand = q.get('demand');
    }
  } catch (err) {
    toast(err.message, 'error');
    setStatus('启动失败');
  }
}

function renderModes() {
  $$('#modes .mode').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
}

boot();
