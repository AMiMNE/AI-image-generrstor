import opentype from 'opentype.js';
import fs from 'node:fs';
import path from 'node:path';
import { cfg, paths } from '../../config.mjs';

const cache = new Map();

export function loadFace(fileName) {
  if (!cache.has(fileName)) {
    const buf = fs.readFileSync(path.join(paths.fonts, fileName));
    const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
    cache.set(fileName, opentype.parse(ab));
  }
  return cache.get(fileName);
}

export function getFont(weight = 400) {
  return loadFace(weight >= 600 ? cfg.fontBold : cfg.fontRegular);
}

export function measure(text, size, weight = 400) {
  if (!text) return 0;
  return getFont(weight).getAdvanceWidth(text, size, { kerning: true });
}

export function fontFile(weight = 400) {
  return weight >= 600 ? cfg.fontBold : cfg.fontRegular;
}

export function rootDir() {
  return paths.root;
}
