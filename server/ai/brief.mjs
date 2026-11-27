import { check } from '../compliance.mjs';
import { BANK } from '../copywriter.mjs';
import { parseDemand } from '../suggest.mjs';
import { listTextStyles } from '../../src/assets/textstyles.mjs';
import { loadBriefSpec } from '../../src/assets/briefprompts.mjs';
import { loadChipLib } from '../../src/assets/chips.mjs';
import { loadCombos } from '../../src/assets/combos.mjs';
import { loadNeutralSlogans } from '../../src/assets/slogans.mjs';
import { chatJson } from './llm.mjs';

// 意向路由 + 设计简报
// 规则兜底永远可用；模型只负责把用户话翻译成结构化 brief。
// 提示词与文字规则在 assets/prompts/brief.json，改完不用重启。

const DEFAULT_TEMPLATES = ['overlay-bottom-01', 'overlay-left-01'];
const DEFAULT_STYLES = ['hand-white', 'tag-accent', 'title-cream', 'stamp-green', 'minimal-light', 'price-orange'];

let SPEC = loadBriefSpec();

const clean = (v, max = 400) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));

const hasBlockWord = (s) => SPEC.blockWords.some((w) => String(s || '').includes(w));
const hasForceOverlayWord = (s) => SPEC.forceOverlayWords.some((w) => String(s || '').includes(w));
const fill = (tpl, vars) => String(tpl || '').replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));

function styleOf(demand = '') {
  const styles = parseDemand(demand);
  return styles[0] || 'fresh';
}

function sceneOf(style, demand = '') {
  if (demand.includes('餐厅') || demand.includes('餐桌')) {
    return {
      label: '餐厅',
      text: '现代餐厅，白色大理石餐桌，窗边自然光，背景虚化',
    };
  }
  if (demand.includes('纯色') || demand.includes('棚拍')) {
    return { label: '棚拍', text: '纯色影棚背景，柔光箱打光，干净留白' };
  }
  if (style === 'gift') {
    return { label: '礼盒', text: '浅木色礼盒桌面，暖光，背景虚化，节日感' };
  }
  if (style === 'premium') {
    return { label: '高端', text: '深色大理石台面，侧逆光，极简背景' };
  }
  // 默认场景不再默认"果园"：没提品类时，大米/茶叶/鸡蛋都可能在用这套兜底
  return { label: '桌面', text: '简洁的木质台面，清晨自然光，背景干净虚化' };
}

function fallbackCopy(product, style) {
  // 只有"档案就是这一单"时才用水果模板句式；认不出来的商品宁可留空，也不写果肉/爆汁
  if (!product?._fromProfile) {
    return {
      title: product?.title || '',
      subtitle: '',
      originLabel: product?.originLabel || '',
      points: [],
      badge: product?.badge || '',
      price: product?.price || '',
    };
  }
  const gen = BANK[style] || BANK.fresh;
  const data = gen(product);
  return {
    title: data.titles[0],
    subtitle: data.subtitle,
    originLabel: product.originLabel,
    points: data.points.slice(0, 3),
    badge: product.badge,
    price: product.price,
  };
}

function compliant(text, fallback = '') {
  const value = clean(text, 200);
  if (!value) return fallback;
  const r = check(value);
  if (r.level !== 'high') return value;
  if (r.suggested && check(r.suggested).level !== 'high') return r.suggested;
  return fallback;
}

function normalizeCopy(raw, product, style) {
  const fb = fallbackCopy(product, style);
  const src = raw && typeof raw === 'object' ? raw : {};
  const points = Array.isArray(src.points) ? src.points : [];
  const outPoints = [];
  for (let i = 0; i < 3; i += 1) {
    const candidate = compliant(points[i], '');
    if (candidate) outPoints.push(candidate);
  }
  return {
    title: compliant(src.title, fb.title).slice(0, 24) || fb.title,
    subtitle: compliant(src.subtitle, fb.subtitle).slice(0, 24) || fb.subtitle,
    originLabel: compliant(src.originLabel, fb.originLabel).slice(0, 20) || fb.originLabel,
    points: outPoints.length ? outPoints : fb.points.map((p) => compliant(p, p)).slice(0, 3),
    badge: compliant(src.badge, fb.badge).slice(0, 8) || fb.badge,
    price: clean(src.price || fb.price, 16) || fb.price,
  };
}

// 用户填的字段直接盖到文案上：用户写的就是这一单，档案/模型都不许改它。
// 合规只做"提示"，不擅自替换（否则会出现"富硒西瓜"被换成苹果这种荒谬结果）。
function applyUserCopy(copy, texts = {}, notes = []) {
  const fields = [
    ['title', '商品名', 24],
    ['originLabel', '产地', 20],
    ['price', '价格', 16],
  ];
  for (const [key, label, max] of fields) {
    const value = clean(texts?.[key], max);
    if (!value) continue;
    copy[key] = value;
    const r = check(value);
    if (r.level === 'high' || r.level === 'medium') {
      notes.push({
        field: key,
        label,
        text: value,
        level: r.level,
        hint: (r.hits?.[0]?.why || '').slice(0, 60),
      });
    }
  }
  return copy;
}

function extractQuoted(demand = '') {
  const m = String(demand).match(/[「“"']([^」”"']{2,16})[」”"']/);
  return m ? m[1].trim() : '';
}

// 品类词表只维护一份：直接取 assets/prompts/chips.json 的 categories.keywords。
// 需求里提到哪个农产品（取最长命中，避免「山茶油」被当成「茶」）就按它写标题。
// 只认两字以上的词：单字「橙」「梨」容易在「橙色背景」这类描述里误伤。
// 这些词是场景/品类泛称，不能当商品名（否则「放在茶园里」会变成商品名「茶园」）。
const NON_PRODUCT_WORDS = new Set([
  '水果', '蔬菜', '干货', '海鲜', '水产', '菌菇', '食用菌', '菌类', '菌子', '花卉', '绿植',
  '茶山', '茶园', '茶汤', '茶青', '茶树', '泡茶', '喝茶', '花田', '花园', '花朵', '花材',
  '产地', '田间', '山野',
]);

function mentionedProductWord(demand = '') {
  const s = String(demand || '');
  if (!s) return '';
  let best = '';
  for (const cat of loadChipLib().categories) {
    for (const kw of cat.keywords || []) {
      const w = String(kw || '').trim();
      if (w.length < 2 || NON_PRODUCT_WORDS.has(w)) continue;
      if (w.length > best.length && s.includes(w)) best = w;
    }
  }
  return best;
}

function isExampleProfile(product = {}) {
  return product?._role === 'example';
}

/**
 * 这单商品信息的唯一来源：用户填写 > 照片识别结果 > 需求里提到的品类 > 非示例档案。
 * 示例档案（example.json）只用于页面演示，**绝不进提示词/文案**——
 * 否则用户不填商品名，画面就会被脑补成档案里的苹果。
 */
function effectiveProduct(product = {}, texts = {}, demand = '', recognition = {}) {
  const rec = recognition && typeof recognition === 'object' ? recognition : {};
  const mentioned = mentionedProductWord(demand);
  const profile = isExampleProfile(product) ? {} : product;
  const title = clean(texts?.title, 30) || clean(rec.name, 30) || mentioned || clean(profile.title, 30);
  const originLabel = clean(texts?.originLabel, 30) || clean(rec.origin, 30) || clean(profile.originLabel, 30);
  const price = clean(texts?.price, 20) || clean(rec.price, 20) || clean(profile.price, 20);
  const spec = clean(rec.spec, 20) || clean(profile.spec, 20);
  const categoryLabel = clean(rec.categoryLabel, 20) || clean(rec.category, 20) || mentioned || clean(profile.categoryLabel, 20);
  const points = (Array.isArray(rec.sellingPoints) && rec.sellingPoints.length ? rec.sellingPoints : profile.points) || [];
  return {
    ...profile,
    title,
    originLabel,
    price,
    spec,
    categoryLabel,
    points,
    badge: clean(profile.badge, 8),
    subtitle: clean(profile.subtitle, 30),
    // 档案就是这一单（非示例且标题一致）时，才允许用档案的水果模板文案
    _fromProfile: Boolean(profile.title && title === clean(profile.title, 30)),
    _hasFacts: Boolean(title || originLabel || price),
  };
}

// 模型/兜底给出的文案里，凡是没有真实来源的字段一律清空，别让"苹果产地 39.9"漏到海报和灰字里
function enforceFacts(copy = {}, facts = {}) {
  if (!facts.title) {
    copy.title = '';
    copy.subtitle = '';
    copy.points = [];
    copy.badge = '';
  }
  if (!facts.originLabel) copy.originLabel = '';
  if (!facts.price) copy.price = '';
  return copy;
}

function sloganCandidates(product, demand) {
  const list = [];
  const quoted = extractQuoted(demand);
  if (quoted) list.push(quoted);
  if (product.badge) list.push(product.badge);
  for (const p of product.points || []) {
    const first = String(p).split(/[，,。]/)[0];
    if (first) list.push(first.slice(0, 8));
  }
  if (product.title) list.push(product.title.slice(0, 6));
  // 不再硬塞「当季鲜果」：认不出商品时宁可不出宣传语，也不写一句对不上的水果话
  return [...new Set(list.map((s) => clean(s, 12)).filter(Boolean))];
}

// 能不能写进画面：长度放宽到 sloganMaxWithFact（因为现在允许写价格/规格），
// 但极限词、功效词一律不行；合规高风险词也不进像素。
function isImageText(text) {
  const s = String(text || '').replace(/\s+/g, '');
  if (s.length < 2) return false;
  if (s.length > Number(SPEC.limits?.sloganMaxWithFact ?? 20)) return false;
  if (hasBlockWord(s) || hasForceOverlayWord(s)) return false;
  return check(s).level !== 'high';
}

function pickSlogan(product, demand, textMode) {
  const candidates = sloganCandidates(product, demand);
  if (textMode === 'in_image') {
    return candidates.find((c) => isImageText(c)) || '';
  }
  return candidates[0] || product.badge || '';
}

// ---- 中性宣传语库（2026-11-27 加）----
// 用户什么都没填（商品名/产地/价格/宣传语都没给）时，图上文字从库中随机取一句。
// 只取过得了 isImageText 的：不写极限词、功效词、认证和价格。
let lastNeutralSlogan = '';
let lastComboText = '';

function pickNeutralSlogan() {
  const list = loadNeutralSlogans().filter((s) => isImageText(s));
  if (!list.length) return '';
  const pool = list.length > 1 ? list.filter((s) => s !== lastNeutralSlogan) : list;
  const pick = pool[Math.floor(Math.random() * pool.length)];
  lastNeutralSlogan = pick;
  return pick;
}

function needsNeutralSlogan(facts = {}, sloganHint = '', demand = '') {
  if (facts?._hasFacts) return false; // 有商品名/产地/价格任一，就不再"什么都没有"
  if (clean(sloganHint, 12).replace(/[「」“”"']/g, '')) return false; // 用户自己写了宣传语
  if (extractQuoted(demand)) return false; // 需求里用引号指定了要写的字
  return true;
}

// 用户自己写的场景/道具/人物细节，不能被模板场景覆盖掉
const CONTROL_WORDS = new Set([
  '海报感', '写上宣传语', '高端', '新鲜', '礼盒', '餐厅', '木桌', '纯色棚拍',
  '当季尝鲜', '无字主视觉', '智能套版', '普通', '简单点', '好看', '高级感',
]);

function demandScene(demand = '') {
  const parts = String(demand || '')
    .split(/[、，,；;。]/)
    .map((s) => s.trim())
    .filter(Boolean);
  const keep = parts.filter(
    (p) =>
      !CONTROL_WORDS.has(p)
      && !/[「」“”"']/.test(p)
      // 版式指令（“文字放在右侧”）只用于选版式，不该混进画面描述
      && !/^(文字|信息|文案|卖点|价格|标题)(放在|在|放|写到)?(左侧|左边|右侧|右边|下方|下面|底部|上面|顶部)/.test(p),
  );
  return keep.join('、').slice(0, 140);
}

// 进像素的文字：宣传语 + 用户填的商品名/产地/价格（都要过合规和长度）
const FACT_FIELDS = [
  ['title', '商品名'],
  ['originLabel', '产地'],
  ['price', '价格'],
];

function pickImageTexts({ slogan = '', texts = {} }) {
  const out = [];
  const seen = new Set();
  const push = (value, key) => {
    const v = clean(value, 24);
    if (!v || seen.has(v)) return;
    if (!isImageText(v)) return;
    // 价格允许带 ¥ / 数字，长度放宽
    seen.add(v);
    out.push({ key, text: v });
  };
  if (slogan) push(slogan, 'slogan');
  for (const [key] of FACT_FIELDS) push(texts?.[key], key);
  return out;
}

function buildImagePrompt({ product, scene, textMode, slogan, demand = '', imageTexts = [] }) {
  const detail = demandScene(demand);
  const sceneText = detail.length >= 6 ? detail : scene.text;
  // 用户写了手/人/鞋/背影这类元素，就不能再让模型「不要出现人物」
  const allowPeople = /手|人|农|背影|臂|鞋|脸|母|孩子|老人/.test(String(demand || ''));
  const base = fill(SPEC.prompt.fidelity, { scene: sceneText, personWords: allowPeople ? '' : '人物、' });
  if (textMode === 'in_image') {
    const list = imageTexts.length ? imageTexts : slogan ? [{ key: 'slogan', text: slogan }] : [];
    if (list.length) {
      const joined = list.map((t) => t.text).join('｜');
      const hasFact = list.some((t) => /[0-9０-９¥￥]/.test(t.text));
      const tpl = hasFact ? SPEC.prompt.inImageListWithFact : SPEC.prompt.inImageList;
      return `${base}${fill(tpl, { list: joined, count: String(list.length) })}`;
    }
  }
  return `${base}${SPEC.prompt.overlay}`;
}

// 海报版式：需求里明确说了左/右/下就照办；没说就按权重随机（底部是默认，最常出现）
const LAYOUT_WORDS = [
  ['left', /左侧|左边|左面|左栏|文字在左/],
  ['right', /右侧|右边|右面|右栏|文字在右/],
  ['bottom', /下方|下面|底部|底下|文字在下|信息在下/],
];

function pickPosterLayout(demand = '') {
  const text = String(demand || '');
  for (const [layout, re] of LAYOUT_WORDS) {
    if (re.test(text)) return layout;
  }
  const weights = SPEC.posterLayoutWeights || { bottom: 0.5, right: 0.25, left: 0.25 };
  const entries = Object.entries(weights).filter(([k, w]) => (SPEC.prompt.posterLayout || {})[k] && w > 0);
  const total = entries.reduce((sum, [, w]) => sum + w, 0);
  if (!entries.length || total <= 0) return 'bottom';
  let pick = Math.random() * total;
  for (const [layout, w] of entries) {
    pick -= w;
    if (pick <= 0) return layout;
  }
  return entries[entries.length - 1][0];
}

// 海报上的文字按角色分组：主标题/产地规格/价格/卖点/角标（每个角色都要过合规闸门）
function pickPosterSlots({ copy = {}, texts = {}, rawTitle = '' }) {
  const slot = (value, max = 24) => {
    const v = clean(value, max);
    if (!v || !isImageText(v)) return '';
    return v;
  };
  // 用户自己填的商品名原样当主标题（合规只提示，不换商品）
  const raw = clean(texts?.title, 24) || clean(rawTitle, 24);
  const title = slot(texts?.title || copy.title) || raw;
  const origin = slot(texts?.originLabel || copy.originLabel, 20);
  const spec = slot(copy.spec, 20);
  const price = slot(texts?.price || copy.price, 20);
  const badge = slot(copy.badge, 8);
  const seen = new Set();
  const points = (Array.isArray(copy.points) ? copy.points : [])
    // 卖点里重复标题/价格/产地会显得很水，剔掉
    .filter((p) => {
      const v = String(p || '');
      if (!v) return false;
      if (title && v.includes(title)) return false;
      if (badge && v === badge) return false;
      if (price && v.includes(price.replace(/\s+/g, ''))) return false;
      if (price && v.replace(/\s+/g, '').includes(price)) return false;
      return true;
    })
    .map((p) => slot(p, 16))
    .filter((p) => p && !seen.has(p) && (seen.add(p), true))
    .slice(0, 3);
  return {
    title,
    originSpec: [origin, spec].filter(Boolean).join(' · '),
    price,
    points,
    badge,
    // 空角色不写进提示词，免得模型硬造
    list: [title, origin, spec, price, ...points, badge].filter(Boolean),
  };
}

// 海报提示词：按「版式 + 文字角色」拼装（不再让模型自由发挥位置），规则与商品图一致
function buildPosterPrompt({ product, scene, demand = '', slots }) {
  const detail = demandScene(demand);
  const sceneText = detail.length >= 6 ? detail : scene.text;
  const layout = slots.layout || 'bottom';
  const layoutBody = (SPEC.prompt.posterLayout || {})[layout] || (SPEC.prompt.posterLayout || {}).bottom || '';
  // 一个字的来源都没有：出无字海报底图，绝不拿档案/常识补标题
  if (!slots.list || !slots.list.length) {
    return fill(SPEC.prompt.posterNoText, { scene: sceneText, layoutBody })
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  const pointsText = slots.points.join(' / ');
  return fill(SPEC.prompt.poster, {
    scene: sceneText,
    layoutBody,
    title: slots.title || '',
    originSpec: slots.originSpec || '',
    price: slots.price || '',
    points: pointsText,
    badge: slots.badge || '',
  })
    // 没有内容的角色整行删掉，否则模型看到“主标题：”空着就会自己编一个
    .split('\n')
    .filter((line) => !/^(主标题|产地与规格|价格|卖点|角标标签).*：\s*$/.test(line.trim()))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function posterNegativePromptText() {
  return (SPEC.prompt?.negative?.poster || '').trim();
}

function normalizeTemplate(id, allowed) {
  const list = allowed && allowed.length ? allowed : DEFAULT_TEMPLATES;
  return list.includes(id) ? id : list[0];
}

function normalizeStyle(id, allowed) {
  const list = allowed && allowed.length ? allowed : DEFAULT_STYLES;
  return list.includes(id) ? id : 'hand-white';
}

function normalizeBrief(raw, { product, demand, mode, sloganHint = '', texts = {}, recognition = {}, wantPoster = false, allowedTemplates, allowedStyles }) {
  const style = styleOf(demand);
  const scene = sceneOf(style, demand);
  const explicit = mode === 'in_image' || mode === 'overlay';
  // 这一单的真实商品信息：示例档案不会被当成事实
  const facts = effectiveProduct(product, texts, demand, recognition);

  let textMode = explicit ? mode : raw?.textMode === 'in_image' ? 'in_image' : 'overlay';
  // 只有功效/医疗类词仍然强制只出背景；价格、规格、认证现在允许进像素
  if (hasForceOverlayWord(demand)) textMode = 'overlay';

  const hint = clean(sloganHint, 12).replace(/[「」“”"']/g, '');
  let slogan = hint || clean(raw?.slogan, 24) || pickSlogan(facts, demand, textMode);
  // 商品信息全空：图上文字改用中性宣传语库（不走模型自由发挥）
  if (needsNeutralSlogan(facts, hint, demand)) slogan = pickNeutralSlogan();
  let imageTexts = [];
  if (textMode === 'in_image') {
    if (slogan && !isImageText(slogan)) {
      const replaced = compliant(slogan, '');
      slogan = replaced && isImageText(replaced) ? replaced : pickSlogan(facts, demand, 'in_image');
    }
    // 宣传语 + 用户填的商品名/产地/价格，都可以进像素
    imageTexts = pickImageTexts({ slogan, texts });
    if (!imageTexts.length) {
      textMode = 'overlay';
      slogan = pickSlogan(facts, demand, 'overlay');
    }
  }
  if (textMode === 'overlay' && !slogan) slogan = facts.badge || '';

  const complianceNotes = [];
  const copy = applyUserCopy(normalizeCopy(raw?.copy, facts, style), texts, complianceNotes);
  enforceFacts(copy, facts);
  let imagePrompt = clean(raw?.imagePrompt, 900);
  const fidelityOk = /图中的|保持商品|保持.*不变/.test(imagePrompt);
  if (!imagePrompt) {
    imagePrompt = buildImagePrompt({ product, scene, textMode, slogan, demand, imageTexts });
  } else if (!fidelityOk) {
    // 模型写了场景却没写保真约束：只补约束，不要整段丢掉——否则用户描述的
    // 道具/人物（竹筐、摘果的手、胶鞋）会被通用模板场景覆盖掉。
    const tail = /[。；;！!]$/.test(imagePrompt) ? '' : '。';
    imagePrompt = `${imagePrompt}${tail}${SPEC.prompt.fidelityGuard}`;
  }
  if (textMode === 'in_image' && imageTexts.length) {
    const missing = imageTexts.filter((t) => !imagePrompt.includes(t.text)).map((t) => t.text);
    if (missing.length) {
      imagePrompt += fill(SPEC.prompt.inImageList, {
        list: imageTexts.map((t) => t.text).join('｜'),
        count: String(imageTexts.length),
      });
    }
  }
  if (textMode === 'in_image' && !/右上角|左上角|顶部|留白/.test(imagePrompt)) {
    imagePrompt += '文字放在画面右上角或留白处，不要压住主体和底部文案。';
  }
  if (textMode === 'overlay' && !/不要出现任何文字|不要出现文字/.test(imagePrompt)) {
    imagePrompt += SPEC.prompt.overlay;
  }
  const negativePrompt =
    clean(raw?.negativePrompt, 300) ||
    (textMode === 'in_image' ? SPEC.prompt.negative.inImage : SPEC.prompt.negative.overlay);

  // ---- 海报（图像模型版）：与商品图同一套规则，版式与文字角色由服务端拼装 ----
  let posterPrompt = '';
  let posterTexts = [];
  let posterLayout = '';
  let posterNegativePrompt = '';
  if (wantPoster) {
    posterLayout = pickPosterLayout(demand);
    const slots = pickPosterSlots({ copy, texts, rawTitle: facts.title });
    slots.layout = posterLayout;
    posterTexts = slots.list;
    posterPrompt = buildPosterPrompt({ product: facts, scene, demand, slots });
    posterNegativePrompt = posterNegativePromptText();
  }

  const brief = {
    textMode,
    textInImage: textMode === 'in_image',
    slogan,
    imageTexts: imageTexts.map((t) => t.text),
    imageKeys: imageTexts.map((t) => t.key),
    posterPrompt,
    posterTexts,
    posterLayout,
    posterNegativePrompt,
    textStyle: normalizeStyle(raw?.textStyle, allowedStyles),
    imagePrompt,
    negativePrompt,
    copy,
    complianceNotes,
    templateId: normalizeTemplate(raw?.templateId, allowedTemplates),
    scene: scene.label,
    sceneText: scene.text,
    style,
    confidence: explicit ? 1 : clamp(raw?.confidence, 0, 1) || (textMode === 'in_image' ? 0.7 : 0.6),
    reason: clean(raw?.reason, 120) || (explicit ? '按你选择的模式生成。' : '没有明确要求把字写进图里，先出无字底图。'),
    // clarify 只留给真正影响出图的歧义（如"没说是哪种水果"）。
    // 凡是在纠结"档案 vs 用户填写"的，一律丢掉——用户填的就是这单货。
    clarify: (() => {
      const c = raw?.clarify ? clean(raw.clarify, 120) : '';
      if (!c) return null;
      if (/档案|不一致|以哪|哪一个|冲突|不符|确认一下/.test(c)) return null;
      return c;
    })(),
  };
  return brief;
}

function buildFallbackBrief({ product, demand, mode, sloganHint = '', texts = {}, recognition = {}, wantPoster = false, allowedTemplates, allowedStyles }) {
  const style = styleOf(demand);
  const scene = sceneOf(style, demand);
  const explicit = mode === 'in_image' || mode === 'overlay';
  const facts = effectiveProduct(product, texts, demand, recognition);
  let textMode = explicit ? mode : 'overlay';
  if (hasForceOverlayWord(demand)) textMode = 'overlay';
  const hint = clean(sloganHint, 12).replace(/[「」“”"']/g, '');
  let slogan = hint || pickSlogan(facts, demand, textMode);
  if (needsNeutralSlogan(facts, hint, demand)) slogan = pickNeutralSlogan();
  let imageTexts = [];
  if (textMode === 'in_image') {
    imageTexts = pickImageTexts({ slogan, texts });
    if (!imageTexts.length) {
      textMode = 'overlay';
      slogan = pickSlogan(facts, demand, 'overlay');
    }
  }
  if (textMode === 'overlay' && !slogan) slogan = facts.badge || '';
  const fallbackNotes = [];
  // 兜底文案只用"这一单已知的事实"：认不出商品时 title/points/badge 全空，
  // 不再拿档案的水果卖点凑，也不再硬造「当季鲜果」。
  const fallbackCopyOut = enforceFacts(
    applyUserCopy(normalizeCopy(null, facts, style), texts, fallbackNotes),
    facts,
  );
  // 兜底路径同样走「版式 + 文字角色」拼装（默认底部，需求写了左右就照办）
  let posterPromptOut = '';
  let posterTextsOut = [];
  let posterLayoutOut = '';
  let posterNeg = '';
  if (wantPoster) {
    posterLayoutOut = pickPosterLayout(demand);
    const slots = pickPosterSlots({ copy: fallbackCopyOut, texts, rawTitle: facts.title });
    slots.layout = posterLayoutOut;
    posterTextsOut = slots.list;
    posterPromptOut = buildPosterPrompt({ product: facts, scene, demand, slots });
    posterNeg = posterNegativePromptText();
  }
  const brief = {
    textMode,
    textInImage: textMode === 'in_image',
    slogan,
    imageTexts: imageTexts.map((t) => t.text),
    imageKeys: imageTexts.map((t) => t.key),
    posterPrompt: posterPromptOut,
    posterTexts: posterTextsOut,
    posterLayout: posterLayoutOut,
    posterNegativePrompt: posterNeg,
    textStyle: textMode === 'in_image' ? 'hand-white' : 'tag-accent',
    imagePrompt: buildImagePrompt({ product: facts, scene, textMode, slogan, demand, imageTexts }),
    negativePrompt: textMode === 'in_image' ? SPEC.prompt.negative.inImage : SPEC.prompt.negative.overlay,
    copy: fallbackCopyOut,
    complianceNotes: fallbackNotes,
    templateId: normalizeTemplate(null, allowedTemplates),
    scene: scene.label,
    sceneText: scene.text,
    style,
    confidence: explicit ? 1 : 0.55,
    reason: explicit ? '按你选择的模式生成。' : '没有明确要求把字写进图里，先出无字底图。',
    clarify: null,
  };
  return brief;
}

export async function runBrief({ product, demand = '', mode = 'auto', source = null, sloganHint = '', texts = {}, recognition = {}, wantPoster = false, allowedTemplates = [], allowedStyles = [] }) {
  const t0 = Date.now();
  const trace = [];
  const styles = allowedStyles.length ? allowedStyles : listTextStyles().map((s) => s.id);
  const templates = allowedTemplates.length ? allowedTemplates : DEFAULT_TEMPLATES;
  SPEC = loadBriefSpec(); // 每次请求重读提示词，改完不用重启

  // 1) 需求为空：从推荐组合里随机取一组，风格跟着这组走
  let demandText = clean(demand, 800);
  let demandSource = demandText ? 'user' : 'empty';
  let comboName = '';
  if (!demandText) {
    const allCombos = loadCombos(loadChipLib().chips);
    // 不知道这单是什么农产品时，只从全品类通用的组合里抽：
    // 否则可能给大米抽到「切开爆汁」这种水果专用方案
    const generic = allCombos.filter((c) => (Array.isArray(c.cats) ? c.cats : ['*']).includes('*'));
    const combos = generic.length ? generic : allCombos;
    if (combos.length) {
      const pool = combos.length > 1 && lastComboText ? combos.filter((c) => c.text !== lastComboText) : combos;
      const pick = pool[Math.floor(Math.random() * pool.length)];
      demandText = pick.text;
      comboName = pick.name;
      demandSource = 'combo';
      lastComboText = pick.text;
      // 组合自带模式（如促销海报 in_image）时，仅在用户选了 auto 的情况下沿用
      if (mode === 'auto' && pick.mode) mode = pick.mode;
    }
  }
  demand = demandText;

  // 2) 商品信息全空（名/产地/价格/宣传语都没有）：图上文字改用中性宣传语库。
  //    先定下来再交给模型，避免模型自己写一句、库里又抽一句，画面出现两套字。
  const factsBase = effectiveProduct(product, texts, demand, recognition);
  const neutralSlogan = needsNeutralSlogan(factsBase, sloganHint, demand) ? pickNeutralSlogan() : '';
  const runSloganHint = clean(sloganHint, 12) || neutralSlogan;

  const attachRunMeta = (brief) => Object.assign(brief, {
    demandUsed: demand,
    demandSource,
    comboName,
    neutralSlogan: Boolean(neutralSlogan && brief.slogan === neutralSlogan),
  });

  try {
    // 只把"这一单已知的商品信息"给模型。示例档案一个字段都不给——给了它就会照着苹果写。
    const facts = effectiveProduct(product, texts, demand, recognition);
    const known = {
      title: facts.title,
      originLabel: facts.originLabel,
      price: facts.price,
      spec: facts.spec,
      category: facts.categoryLabel,
    };
    const knownPairs = Object.entries(known).filter(([, v]) => v);
    const factLines = knownPairs.length
      ? [`这一单已知商品信息（以此为准）：${JSON.stringify(Object.fromEntries(knownPairs))}`]
      : ['这一单没有提供商品名/产地/价格：不要假设任何具体商品，也不要编造。'];
    if (!facts.title) {
      factLines.push('商品名未提供：imagePrompt 一律用「图中的商品」指代，不要写任何具体商品名或品种；copy 的 title/subtitle/points/badge/originLabel/price 全部返回空字符串。');
    }
    if (!facts.originLabel) factLines.push('产地未提供：copy.originLabel 必须返回空字符串，不要猜。');
    if (!facts.price) factLines.push('价格未提供：copy.price 必须返回空字符串，不要编。');
    if (neutralSlogan) {
      factLines.push(`本次图上文字只用这一句中性宣传语：「${neutralSlogan}」。不要再写其他文字，也不要补商品名/产地/价格。`);
    }

    const raw = await chatJson({
      temperature: 0.4,
      maxTokens: 3200,
      messages: [
        {
          role: 'system',
          content: SPEC.systemPrompt,
        },
        {
          role: 'user',
          content: [
            ...factLines,
            `用户需求：${demand || '无，帮我看图出方案'}`,
            `用户指定的宣传语：${runSloganHint || '未指定'}`,
            `用户填的图上文字（选填，允许进像素）：${JSON.stringify(texts || {})}`,
            '优先级硬规则：用户填写的商品名/产地/价格 > 照片识别结果 > 需求里提到的品类。没有来源的信息一律留空，不要用常识或示例补。',
            `用户选择的模式：${mode}（auto=自动判断，in_image=文字写进画面、进像素，overlay=只出背景、文字交给模板）`,
            `可选文字样式 id：${styles.join('、')}`,
            `可选浮层模板 id：${templates.join('、')}`,
            '规则：',
            ...SPEC.rules,
            SPEC.outputShape,
          ].join('\n'),
        },
      ],
    });
    const brief = attachRunMeta(normalizeBrief(raw, { product, demand, mode, sloganHint: runSloganHint, texts, recognition, wantPoster, allowedTemplates: templates, allowedStyles: styles }));
    trace.push('L0 文案模型生成设计简报');
    return {
      brief,
      intent: { textMode: brief.textMode, confidence: brief.confidence, reason: brief.reason, clarify: brief.clarify },
      degrade: 'L0',
      trace,
      ms: Date.now() - t0,
      provider: 'model',
    };
  } catch (err) {
    trace.push(`L0 失败：${String(err?.message || err).slice(0, 160)}`);
    const brief = attachRunMeta(buildFallbackBrief({ product, demand, mode, sloganHint: runSloganHint, texts, recognition, wantPoster, allowedTemplates: templates, allowedStyles: styles }));
    trace.push('L3 规则兜底');
    return {
      brief,
      intent: { textMode: brief.textMode, confidence: brief.confidence, reason: brief.reason, clarify: brief.clarify },
      degrade: 'L3',
      trace,
      ms: Date.now() - t0,
      provider: 'fallback',
    };
  }
}

export { normalizeBrief, buildFallbackBrief, isImageText };
