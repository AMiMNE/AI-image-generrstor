import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lex = JSON.parse(fs.readFileSync(path.join(ROOT, 'server/lexicon.json'), 'utf8').replace(/^\uFEFF/, ''));

const ENTRIES = [
  ...lex.banned.map((e) => ({ ...e, type: 'banned', level: 'high' })),
  ...lex.restricted.map((e) => ({ ...e, type: 'restricted', level: 'high', why: e.hint })),
  ...lex.platform.map((e) => ({ ...e, type: 'platform', level: 'mid' })),
];

function buildTrie(entries) {
  const root = { next: new Map(), fail: null, out: [] };
  for (const e of entries) {
    let node = root;
    for (const ch of e.w) {
      if (!node.next.has(ch)) node.next.set(ch, { next: new Map(), fail: null, out: [] });
      node = node.next.get(ch);
    }
    node.out.push(e);
  }

  const queue = [];
  for (const [, child] of root.next) {
    child.fail = root;
    queue.push(child);
  }
  while (queue.length) {
    const cur = queue.shift();
    for (const [ch, child] of cur.next) {
      let f = cur.fail;
      while (f && !f.next.has(ch)) f = f.fail;
      child.fail = f && f.next.has(ch) ? f.next.get(ch) : root;
      child.out = child.out.concat(child.fail.out);
      queue.push(child);
    }
  }
  return root;
}

const TRIE = buildTrie(ENTRIES);

export function normalize(text) {
  let s = String(text || '').normalize('NFKC');
  for (const [from, to] of Object.entries(lex.aliases || {})) {
    s = s.split(from).join(to);
  }
  return s.replace(/\s+/g, '');
}

export function check(text) {
  const norm = normalize(text);
  const hits = [];
  const seen = new Set();
  let node = TRIE;

  for (let i = 0; i < norm.length; i += 1) {
    const ch = norm[i];
    while (node !== TRIE && !node.next.has(ch)) node = node.fail;
    node = node.next.get(ch) || TRIE;
    for (const e of node.out) {
      if (seen.has(e.w)) continue;
      seen.add(e.w);
      hits.push({
        word: e.w,
        type: e.type,
        level: e.level,
        replace: e.replace || [],
        why: e.why || e.law || '',
        need: e.need || null,
      });
    }
  }

  const suggested = hits
    .filter((h) => h.replace && h.replace.length && h.type !== 'restricted')
    .reduce((acc, h) => acc.split(h.word).join(h.replace[0]), String(text || ''));

  const level = hits.some((h) => h.level === 'high') ? 'high' : hits.length ? 'mid' : 'none';
  return { hits, suggested, level };
}

export function checkMany(items) {
  return items.map((text) => ({ text, ...check(text) }));
}
