import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/chips.json');

const MODES = new Set(['overlay', 'in_image', 'auto']);
const ALL = '*';
const DEFAULT_WEIGHT = 3;

// 文件缺失/JSON 坏掉时的兜底：保证页面还有一排能点的词
const FALLBACK_LIB = {
  version: 1,
  categories: [{ id: 'other', label: '其他农品', keywords: [] }],
  groups: [{ id: 'misc', label: '常用', order: 99 }],
  chips: [
    { id: 'scene-dining', label: '餐厅', append: '餐厅', group: 'misc', cats: [ALL], mode: 'overlay', weight: 4 },
    { id: 'prop-wood-table', label: '木桌', append: '木桌', group: 'misc', cats: [ALL], mode: null, weight: 4 },
    { id: 'scene-solid-bg', label: '纯色棚拍', append: '纯色棚拍', group: 'misc', cats: [ALL], mode: 'overlay', weight: 4 },
    { id: 'style-premium', label: '高端', append: '高端', group: 'misc', cats: [ALL], mode: null, weight: 4 },
    { id: 'angle-fresh', label: '新鲜', append: '新鲜', group: 'misc', cats: [ALL], mode: null, weight: 3 },
    { id: 'format-giftbox', label: '礼盒', append: '礼盒', group: 'misc', cats: [ALL], mode: null, weight: 3 },
    { id: 'style-poster', label: '海报感', append: '海报感', group: 'misc', cats: [ALL], mode: null, weight: 3 },
    { id: 'copy-slogan', label: '写上宣传语', append: '写上宣传语', group: 'misc', cats: [ALL], mode: 'in_image', weight: 4 },
  ],
};

const str = (v) => String(v ?? '').trim();

function normalizeCategories(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  let n = 0;
  for (const item of list) {
    const label = str(typeof item === 'string' ? item : item?.label);
    if (!label) continue;
    n += 1;
    const id = str(typeof item === 'string' ? '' : item?.id) || `cat-${n}`;
    if (seen.has(id) || [ALL, 'all'].includes(id)) continue;
    seen.add(id);
    const keywords = (Array.isArray(item?.keywords) ? item.keywords : [])
      .map(str)
      .filter(Boolean);
    out.push({ id, label, keywords });
  }
  // 「其他农品」兜底品类：识别不出品类时用它，保证前端一定有可选项
  if (!out.some((c) => c.id === 'other')) out.push({ id: 'other', label: '其他农品', keywords: [] });
  return out;
}

function normalizeGroups(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const label = str(typeof item === 'string' ? item : item?.label);
    if (!label) continue;
    const id = str(typeof item === 'string' ? '' : item?.id) || `group-${out.length + 1}`;
    if (seen.has(id)) continue;
    seen.add(id);
    const order = Number(item?.order);
    out.push({ id, label, order: Number.isFinite(order) ? order : out.length + 1 });
  }
  out.sort((a, b) => a.order - b.order);
  out.forEach((g, i) => { g.order = i + 1; });
  return out;
}

function normalizeCats(raw, catIds) {
  const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const out = [];
  for (const c of list) {
    const id = str(c);
    if (!id) continue;
    if (id === ALL || id === 'all') return [ALL];
    if (catIds.has(id) && !out.includes(id)) out.push(id);
  }
  // 写错品类 id 时不要让词条消失：退回通用，并在控制台提示一次
  if (!out.length) {
    if (list.length) console.warn('[chips] 未知品类，按通用处理：', list.join(','));
    return [ALL];
  }
  return out;
}

function normalizeChips(raw, catIds, groupIds) {
  const list = Array.isArray(raw) ? raw : [];
  const out = [];
  const labels = new Set();
  const ids = new Set();
  let n = 0;
  for (const item of list) {
    // 允许写成字符串 "木桌"，也允许 {label, append, group, cats, mode, weight}
    const label = str(typeof item === 'string' ? item : item?.label);
    if (!label) continue;
    if (labels.has(label)) continue; // 同名只留第一条，避免页面出现两个一样的按钮
    labels.add(label);
    n += 1;

    let id = str(typeof item === 'string' ? '' : item?.id) || `chip-${n}`;
    if (ids.has(id)) id = `${id}-${n}`;
    ids.add(id);

    const append = str(typeof item === 'string' ? '' : item?.append) || label;
    const mode = typeof item === 'object' && MODES.has(item?.mode) ? item.mode : null;
    const group = groupIds.has(str(item?.group)) ? str(item.group) : 'misc';
    const weight = Number(item?.weight);
    out.push({
      id,
      label,
      append: append || label,
      group,
      cats: normalizeCats(item?.cats, catIds),
      mode,
      weight: Number.isFinite(weight) && weight > 0 ? Math.min(5, Math.round(weight)) : DEFAULT_WEIGHT,
    });
  }
  // 权重高的先出：前端「换一批」第一批就是最常用的那批
  return out.sort((a, b) => b.weight - a.weight);
}

function normalizeLibrary(raw) {
  const categories = normalizeCategories(raw?.categories);
  const groups = normalizeGroups(raw?.groups);
  const catIds = new Set(categories.map((c) => c.id));
  const groupIds = new Set(groups.map((g) => g.id));
  const chips = normalizeChips(raw?.chips, catIds, groupIds);
  if (chips.some((c) => c.group === 'misc') && !groupIds.has('misc')) {
    groups.push({ id: 'misc', label: '常用', order: groups.length + 1 });
  }
  return { version: Number(raw?.version) || 1, categories, groups, chips };
}

/** 每次调用都重新读文件，改完刷新页面就生效，不用重启服务。 */
export function loadChipLib() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    const lib = normalizeLibrary(raw);
    if (lib.chips.length) return lib;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[chips] 读取失败，用内置默认：', err.message);
  }
  return normalizeLibrary(FALLBACK_LIB);
}

/** 兼容旧调用方：只要一排扁平的 {label, append, mode}。 */
export function loadChips() {
  return loadChipLib().chips;
}

/**
 * 从一段文字里猜品类（取命中关键词长度平方和最高的那个）。
 * 长词优先，避免「山茶油」被判成茶叶、「花生油」被判成干货；
 * 至少要有一个两字以上的词命中（score ≥ 4）才算，防止「干净」的「干」、
 * 「橙色」的「橙」这类单字把品类带偏。
 */
export function detectCategory(text, categories = []) {
  const s = str(text).toLowerCase().replace(/\s+/g, '');
  if (!s || !Array.isArray(categories)) return '';
  let best = { id: '', score: 0 };
  for (const cat of categories) {
    let score = 0;
    for (const kw of cat.keywords || []) {
      const k = str(kw).toLowerCase();
      if (k && s.includes(k)) score += k.length * k.length;
    }
    if (score >= 4 && score > best.score) best = { id: cat.id, score };
  }
  return best.id;
}

export const CHIPS_FILE = FILE;
