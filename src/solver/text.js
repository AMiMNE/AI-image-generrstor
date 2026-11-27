import { measure } from './metrics.js';

const CJK = /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef]/;
const FORBID_START = '。，、；：？！）」』】》〉·…%';
const FORBID_END = '（「『【《〈';

export function tokenize(s) {
  const out = [];
  let i = 0;
  while (i < s.length) {
    const ch = s[i];
    if (ch === ' ') {
      out.push({ t: ' ', s: ' ' });
      i += 1;
      continue;
    }
    if (CJK.test(ch)) {
      out.push({ t: 'cjk', s: ch });
      i += 1;
      continue;
    }
    let j = i;
    while (j < s.length && !CJK.test(s[j]) && s[j] !== ' ') j += 1;
    out.push({ t: 'latin', s: s.slice(i, j) });
    i = j;
  }
  return out;
}

function wrapOne(text, maxW, size, weight) {
  const toks = tokenize(text.replace(/\s+/g, ' ').trim());
  const lines = [];
  let cur = '';
  let curW = 0;

  const flush = () => {
    if (cur.trim()) lines.push(cur.trimEnd());
    cur = '';
    curW = 0;
  };

  for (const tk of toks) {
    if (tk.t === ' ') {
      if (cur) {
        cur += ' ';
        curW += measure(' ', size, weight);
      }
      continue;
    }
    const w = measure(tk.s, size, weight);
    if (curW + w > maxW && cur) flush();
    cur += tk.s;
    curW += w;
  }
  flush();
  return lines;
}

export function breakLines(text, maxW, size, weight = 400) {
  const paragraphs = String(text ?? '').split(/\n+/);
  const lines = [];
  for (const p of paragraphs) {
    if (!p.trim()) continue;
    lines.push(...wrapOne(p, maxW, size, weight));
  }

  // 避头：行首不能是收尾标点，并回上一行
  for (let i = 1; i < lines.length; i += 1) {
    while (lines[i] && FORBID_START.includes(lines[i][0])) {
      lines[i - 1] += lines[i][0];
      lines[i] = lines[i].slice(1);
    }
  }
  // 避尾：行尾不能是开引号，挪到下一行
  for (let i = 0; i < lines.length - 1; i += 1) {
    while (lines[i] && FORBID_END.includes(lines[i].slice(-1))) {
      const c = lines[i].slice(-1);
      lines[i] = lines[i].slice(0, -1);
      lines[i + 1] = c + lines[i + 1];
    }
  }
  return lines.filter((l) => l.length > 0);
}

export function layoutText({
  text,
  maxW,
  maxH,
  sizes = [40, 36, 32, 28, 24],
  lineHeight = 1.3,
  weight = 400,
  maxLines = 2,
}) {
  const clean = String(text ?? '').trim();
  if (!clean) return { lines: [], size: sizes[0], lineHeight, truncated: false };

  for (const size of sizes) {
    const lines = breakLines(clean, maxW, size, weight);
    const fitsHeight = lines.length * size * lineHeight <= maxH + 1;
    if (lines.length <= maxLines && fitsHeight) {
      return { lines, size, lineHeight, truncated: false };
    }
  }

  const size = sizes[sizes.length - 1];
  const lines = breakLines(clean, maxW, size, weight).slice(0, maxLines);
  if (lines.length) {
    let last = lines[lines.length - 1];
    while (last.length > 1 && measure(`${last}…`, size, weight) > maxW) {
      last = last.slice(0, -1);
    }
    lines[lines.length - 1] = `${last}…`;
  }
  return { lines, size, lineHeight, truncated: true };
}
