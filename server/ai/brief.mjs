import { check } from '../compliance.mjs';
import { BANK } from '../copywriter.mjs';
import { parseDemand } from '../suggest.mjs';
import { listTextStyles } from '../../src/assets/textstyles.mjs';
import { loadBriefSpec } from '../../src/assets/briefprompts.mjs';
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
  return { label: '果园', text: '果园木桌，清晨自然光，背景是虚化的绿叶' };
}

// 用户卖的不是档案里那一样（如档案苹果、用户西瓜）时，别再拿档案的卖点/角标去凑
function sameAsProfile(product = {}, texts = {}, demand = '') {
  const title = String(texts?.title || '').trim();
  const demandText = String(demand || '');
  const pool = [product.title, product.categoryLabel, product.category].filter(Boolean).join(' ');
  if (!pool) return true;
  if (title) return pool.includes(title) || title.includes(String(product.title || '\u0000'));
  const mentioned = FRUIT_WORDS.find((w) => demandText.includes(w)) || '';
  if (mentioned) return pool.includes(mentioned);
  return true;
}

function fallbackCopy(product, style) {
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

// 常见品类词：用户需求里提到的品类优先于本机那份示例档案
const FRUIT_WORDS = [
  '苹果', '柑橘', '橙子', '橘子', '桃', '桃子', '梨', '葡萄', '草莓', '西瓜', '哈密瓜',
  '樱桃', '蓝莓', '猕猴桃', '芒果', '柚子', '柿子', '石榴', '枣', '荔枝', '龙眼',
  '菠萝', '香蕉', '火龙果', '山竹', '杨梅', '枇杷', '柠檬', '提子', '圣女果', '土豆',
  '红薯', '玉米', '大米', '花生', '茶叶', '蜂蜜', '土鸡蛋', '菌菇', '木耳', '核桃',
];

/**
 * 本机的 example.json 只是示例档案，**用户填写的才是这单货**。
 * 优先级：用户填的字段 > 需求里提到的品类 > 档案默认值。
 */
function effectiveProduct(product = {}, texts = {}, demand = '') {
  const cleanText = (v, max) => clean(v, max);
  const demandText = String(demand || '');
  const mentioned = FRUIT_WORDS.find((w) => demandText.includes(w)) || '';
  const title = cleanText(texts?.title, 30)
    || (mentioned && product.title && !String(product.title).includes(mentioned) ? mentioned : '')
    || product.title
    || mentioned;
  return {
    ...product,
    title,
    originLabel: cleanText(texts?.originLabel, 30) || product.originLabel || '',
    price: cleanText(texts?.price, 20) || product.price || '',
    // 档案里的品类标签也跟着用户走，避免文案写成"苹果"
    categoryLabel: mentioned || product.categoryLabel || '',
  };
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
  list.push('当季鲜果');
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
  return candidates[0] || product.badge || '当季鲜果';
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
  const pointsText = slots.points.length ? slots.points.join(' / ') : product.badge || '';
  return fill(SPEC.prompt.poster, {
    scene: sceneText,
    layoutBody,
    title: slots.title || product.title || '当季鲜果',
    originSpec: slots.originSpec || '产地直发',
    price: slots.price || '',
    points: pointsText,
    badge: slots.badge || '',
  })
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

function normalizeBrief(raw, { product, demand, mode, sloganHint = '', texts = {}, wantPoster = false, allowedTemplates, allowedStyles }) {
  const style = styleOf(demand);
  const scene = sceneOf(style, demand);
  const explicit = mode === 'in_image' || mode === 'overlay';

  let textMode = explicit ? mode : raw?.textMode === 'in_image' ? 'in_image' : 'overlay';
  // 只有功效/医疗类词仍然强制只出背景；价格、规格、认证现在允许进像素
  if (hasForceOverlayWord(demand)) textMode = 'overlay';

  const hint = clean(sloganHint, 12).replace(/[「」“”"']/g, '');
  let slogan = hint || clean(raw?.slogan, 24) || pickSlogan(product, demand, textMode);
  let imageTexts = [];
  if (textMode === 'in_image') {
    if (slogan && !isImageText(slogan)) {
      const replaced = compliant(slogan, '');
      slogan = replaced && isImageText(replaced) ? replaced : pickSlogan(product, demand, 'in_image');
    }
    // 宣传语 + 用户填的商品名/产地/价格，都可以进像素
    imageTexts = pickImageTexts({ slogan, texts });
    if (!imageTexts.length) {
      textMode = 'overlay';
      slogan = pickSlogan(product, demand, 'overlay');
    }
  }
  if (textMode === 'overlay' && !slogan) slogan = product.badge || '当季鲜果';

  const complianceNotes = [];
  const copy = applyUserCopy(normalizeCopy(raw?.copy, effectiveProduct(product, texts, demand), style), texts, complianceNotes);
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
    const slots = pickPosterSlots({ copy, texts, rawTitle: effectiveProduct(product, texts, demand).title });
    slots.layout = posterLayout;
    posterTexts = slots.list;
    posterPrompt = buildPosterPrompt({ product: effectiveProduct(product, texts, demand), scene, demand, slots });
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

function buildFallbackBrief({ product, demand, mode, sloganHint = '', texts = {}, wantPoster = false, allowedTemplates, allowedStyles }) {
  const style = styleOf(demand);
  const scene = sceneOf(style, demand);
  const explicit = mode === 'in_image' || mode === 'overlay';
  let textMode = explicit ? mode : 'overlay';
  if (hasForceOverlayWord(demand)) textMode = 'overlay';
  const hint = clean(sloganHint, 12).replace(/[「」“”"']/g, '');
  let slogan = hint || pickSlogan(product, demand, textMode);
  let imageTexts = [];
  if (textMode === 'in_image') {
    imageTexts = pickImageTexts({ slogan, texts });
    if (!imageTexts.length) {
      textMode = 'overlay';
      slogan = pickSlogan(product, demand, 'overlay');
    }
  }
  // 用户卖的不是档案里那一样时，卖点/角标/副标题不能沿用档案（否则苹果的「冰糖心」会跑到西瓜图上）
  const profileForCopy = sameAsProfile(product, texts, demand)
    ? product
    : {
        ...product,
        title: '',
        subtitle: '',
        points: ['当季新鲜采摘', '产地直发', '坏果包赔'],
        badge: '当季鲜果',
        price: '',
      };
  const fallbackNotes = [];
  const fallbackCopyOut = applyUserCopy(
    normalizeCopy(null, effectiveProduct(profileForCopy, texts, demand), style),
    texts,
    fallbackNotes,
  );
  // 兜底文案里的卖点是按"水果通用"写的，卖别的品类时要换成更中性的说法
  if (profileForCopy !== product) {
    fallbackCopyOut.points = ['当季新鲜采摘', '产地直发', '坏果包赔'];
    fallbackCopyOut.badge = '当季鲜果';
    fallbackCopyOut.subtitle = '';
  }
  // 兜底路径同样走「版式 + 文字角色」拼装（默认底部，需求写了左右就照办）
  let posterPromptOut = '';
  let posterTextsOut = [];
  let posterLayoutOut = '';
  let posterNeg = '';
  if (wantPoster) {
    posterLayoutOut = pickPosterLayout(demand);
    const slots = pickPosterSlots({ copy: fallbackCopyOut, texts, rawTitle: effectiveProduct(product, texts, demand).title });
    slots.layout = posterLayoutOut;
    posterTextsOut = slots.list;
    posterPromptOut = buildPosterPrompt({ product: effectiveProduct(product, texts, demand), scene, demand, slots });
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
    imagePrompt: buildImagePrompt({ product, scene, textMode, slogan, demand, imageTexts }),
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

export async function runBrief({ product, demand = '', mode = 'auto', source = null, sloganHint = '', texts = {}, wantPoster = false, allowedTemplates = [], allowedStyles = [] }) {
  const t0 = Date.now();
  const trace = [];
  const styles = allowedStyles.length ? allowedStyles : listTextStyles().map((s) => s.id);
  const templates = allowedTemplates.length ? allowedTemplates : DEFAULT_TEMPLATES;
  SPEC = loadBriefSpec(); // 每次请求重读提示词，改完不用重启

  try {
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
            `本机示例档案（可能和这一单不一致，仅在没有用户信息时兜底）：${JSON.stringify(product)}`,
            `用户需求：${demand || '无，帮我看图出方案'}`,
            `用户指定的宣传语：${sloganHint || '未指定，你可以从卖点里提炼'}`,
            `用户填的图上文字（选填，允许进像素）：${JSON.stringify(texts || {})}`,
            '优先级硬规则：用户填写的商品名/产地/价格 > 需求里提到的品类 > 示例档案。凡是用户给了的信息，一律按用户的写，**不要**因为和示例档案不一致而反问、也不要放进 clarify。',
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
    const brief = normalizeBrief(raw, { product, demand, mode, sloganHint, texts, wantPoster, allowedTemplates: templates, allowedStyles: styles });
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
    const brief = buildFallbackBrief({ product, demand, mode, sloganHint, texts, wantPoster, allowedTemplates: templates, allowedStyles: styles });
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
