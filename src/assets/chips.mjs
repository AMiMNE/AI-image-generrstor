import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/chips.json');

const FALLBACK = [
  { label: '餐厅', mode: 'overlay' },
  { label: '木桌' },
  { label: '纯色棚拍', mode: 'overlay' },
  { label: '高端' },
  { label: '新鲜' },
  { label: '礼盒' },
  { label: '海报感' },
  { label: '写上宣传语', mode: 'in_image' },
];

const MODES = new Set(['overlay', 'in_image', 'auto']);

function normalize(raw) {
  const list = Array.isArray(raw?.chips) ? raw.chips : [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    // 允许写成字符串 "餐厅"，也允许写对象 {label, append, mode}
    const label = typeof item === 'string' ? item : String(item?.label ?? '').trim();
    if (!label) continue;
    if (seen.has(label)) continue; // 同名的只留第一条，避免页面出现重复按钮
    seen.add(label);
    const append = typeof item === 'string' ? label : String(item?.append ?? label).trim() || label;
    const mode = typeof item === 'object' && MODES.has(item?.mode) ? item.mode : null;
    out.push({ label, append, mode });
  }
  return out;
}

/** 每次调用都重新读文件，改完刷新页面就生效，不用重启服务。 */
export function loadChips() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    const list = normalize(raw);
    if (list.length) return list;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[chips] 读取失败，用内置默认：', err.message);
  }
  return FALLBACK.map((c) => ({ ...c, append: c.label }));
}

export const CHIPS_FILE = FILE;
