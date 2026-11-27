import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/textstyles/index.json');

let cache = null;
let cacheMtime = 0;

export function loadTextStyles() {
  // 按文件 mtime 缓存：改完样式刷新页面就生效，不用重启
  let mtime = 0;
  try {
    mtime = fs.statSync(FILE).mtimeMs;
  } catch {
    mtime = 0;
  }
  if (cache && mtime === cacheMtime) return cache;
  if (!mtime) {
    cache = { version: 1, styles: [] };
    cacheMtime = 0;
    return cache;
  }
  const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
  cache = {
    version: raw.version || 1,
    styles: raw.styles || [],
  };
  cacheMtime = mtime;
  return cache;
}

export function listTextStyles() {
  return loadTextStyles().styles.map((s) => ({ ...s }));
}

export function findTextStyle(id) {
  return loadTextStyles().styles.find((s) => s.id === id) || null;
}
