import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/combos.json');

const DEFAULTS = [
  { name: '餐厅高端出片', labels: ['餐厅', '木桌', '高端', '现摘现发'] },
  { name: '白底电商主图', labels: ['白底主图', '纯色棚拍', '写实商摄'], mode: 'overlay' },
  { name: '产地溯源', labels: ['产地溯源', '地理标志', '冷链直达'] },
];

/**
 * 推荐组合：把标签名字解析成一句可直接填进需求框的话。
 * 标签库以外、或拼出来不足两个词的组合会被丢掉（避免运营写错名字导致空按钮）。
 * 每次调用都重读文件，改完刷新页面即可。
 */
export function loadCombos(chips = []) {
  const dict = new Map();
  for (const c of chips) {
    const label = typeof c === 'string' ? c : c?.label;
    if (!label) continue;
    const append = (typeof c === 'string' ? c : c?.append) || label;
    dict.set(String(label).trim(), String(append).trim());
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
    const mode = ['overlay', 'in_image', 'auto'].includes(item?.mode) ? item.mode : null;
    out.push({
      name: String(item?.name || labels.slice(0, 2).join(' + ')).slice(0, 20),
      labels,
      text: text.slice(0, 240),
      mode,
    });
  }
  return out;
}

export const COMBOS_FILE = FILE;
