import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/slogans.json');

// 文件缺失/写坏时的兜底，与 assets/prompts/slogans.json 保持同一批
const FALLBACK = [
  '产地直发',
  '新鲜好味',
  '当季好物',
  '自然好味道',
  '从田间到餐桌',
  '农家好物',
  '应季尝鲜',
  '田间好物',
  '原产地好味',
  '朴实好农品',
];

/** 每次调用重读文件：运营改完宣传语，下一次生成就生效。 */
export function loadNeutralSlogans() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    const list = (Array.isArray(raw?.neutral) ? raw.neutral : [])
      .map((s) => String(s ?? '').replace(/\s+/g, ' ').trim())
      .filter((s) => s.length >= 2 && s.length <= 20);
    const uniq = [...new Set(list)];
    if (uniq.length) return uniq;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[slogans] 读取失败，用内置默认：', err.message);
  }
  return FALLBACK;
}

export const SLOGANS_FILE = FILE;
