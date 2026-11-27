import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/combos.json');
const ALL = '*';
const MODES = new Set(['overlay', 'in_image', 'auto']);

const DEFAULTS = [
  { name: '白底电商主图', labels: ['白底主图', '纯色棚拍', '写实商摄', '电商方形主图'], mode: 'overlay' },
  { name: '产地溯源', labels: ['产地直供', '地理标志', '产地分拣', '产地直发箱'] },
  { name: '礼盒送礼', labels: ['礼盒', '商务伴手礼', '中心构图', '人工精挑'], cats: [] },
];

/**
 * 推荐组合：把标签名字解析成一句可直接填进需求框的话。
 * 标签库以外、或拼出来不足两个词的组合会被丢掉（避免运营写错名字导致空按钮）。
 * cats 可选：限定这组只给哪些品类用（省略/["*"] = 全品类通用）。
 * 每次调用都重读文件，改完刷新页面即可。
 */
export function loadCombos(chips = []) {
  const dict = new Map();
  const knownCats = new Set([ALL]);
  for (const c of chips) {
    const label = typeof c === 'string' ? c : c?.label;
    if (!label) continue;
    const append = (typeof c === 'string' ? c : c?.append) || label;
    dict.set(String(label).trim(), String(append).trim());
    for (const cat of c?.cats || []) knownCats.add(String(cat));
  }

  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[combos] 读取失败，用内置默认：', err.message);
  }
  const list = Array.isArray(raw?.combos) ? raw.combos : DEFAULTS;

  const out = [];
  for (const item of list) {
    const labels = (Array.isArray(item?.labels) ? item.labels : [])
      .map((l) => String(l).trim())
      .filter((l) => dict.has(l));
    if (labels.length < 2) continue;
    const text = labels.map((l) => dict.get(l)).join('、');
    const mode = MODES.has(item?.mode) ? item.mode : null;
    const declared = (Array.isArray(item?.cats) ? item.cats : [item?.cats])
      .map((c) => String(c || '').trim())
      .filter(Boolean);
    let cats = declared.filter((c) => c === ALL || knownCats.has(c));
    if (!cats.length) cats = [ALL];
    out.push({
      name: String(item?.name || labels.slice(0, 2).join(' + ')).slice(0, 20),
      labels,
      text: text.slice(0, 240),
      mode,
      cats: cats.includes(ALL) ? [ALL] : cats,
    });
  }
  return out;
}

export const COMBOS_FILE = FILE;
