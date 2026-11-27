import { writeCopy } from './copywriter.mjs';
import { check } from './compliance.mjs';

// 形容词 → 风格 key。模型不负责理解美，只在这个表里选。
export const STYLE_WORDS = {
  premium: ['高端', '高级', '精致', '品质', '大气', '简约', '极简', '高级感', '讲究'],
  fresh: ['新鲜', '现摘', '可口', '水灵', '脆', '多汁', '果园', '当季', '刚下树', '好吃'],
  gift: ['礼盒', '送礼', '年货', '伴手礼', '走亲', '包装好看', '拿得出手'],
};

const STYLE_LABEL = { premium: '高端极简', fresh: '现摘直发', gift: '礼盒装' };

export function parseDemand(demand = '') {
  const text = String(demand);
  const scores = {};
  for (const [style, words] of Object.entries(STYLE_WORDS)) {
    scores[style] = words.reduce((n, w) => (text.includes(w) ? n + 1 : n), 0);
  }
  const styles = Object.entries(scores)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([s]) => s);
  return styles;
}

export function rankTemplates(templates, styles, demand = '') {
  const words = new Set();
  for (const s of styles) for (const w of STYLE_WORDS[s]) if (demand.includes(w)) words.add(w);

  return templates
    .map((t) => {
      let score = 1;
      const why = [];
      for (const tag of t.tags || []) {
        if (words.has(tag)) {
          score += 3;
          why.push(tag);
        }
      }
      if (styles.includes('premium') && (t.tags || []).includes('高端')) score += 2;
      if (styles.includes('gift') && (t.tags || []).includes('礼盒')) score += 2;
      if (styles.includes('fresh') && (t.tags || []).includes('新鲜')) score += 2;
      if (!why.length) why.push(STYLE_LABEL[styles[0]] || '通用');
      return { id: t.id, name: t.name, score, why: why.join(' · ') };
    })
    .sort((a, b) => b.score - a.score);
}

export async function suggest({ product, templates, demand, round = 0, currentTemplateId = null }) {
  const styles = parseDemand(demand);
  const style = styles[0] || 'fresh';
  let ranked = rankTemplates(templates, styles, demand);

  // 「换一版」：每次把推荐位往后挪一个，保证版式真的换掉，而不只是换文案
  if (round > 0 && ranked.length > 1) {
    const pool = ranked.slice(0, Math.min(6, ranked.length));
    const pickOne = pool[round % pool.length];
    ranked = [pickOne, ...ranked.filter((r) => r.id !== pickOne.id)];
  }

  const rec = ranked.slice(0, 3);
  const { copy, degrade, trace } = await writeCopy({ product, style, demand, round });

  const checked = {
    titles: copy.titles.map((t) => ({ text: t, ...check(t) })),
    points: (copy.points || []).map((t) => ({ text: t, ...check(t) })),
    subtitle: { text: copy.subtitle || '', ...check(copy.subtitle || '') },
  };

  return { styles, style, styleLabel: STYLE_LABEL[style], templates: rec, copy, checked, degrade, trace, round };
}

// 单独用的合规检查（实时自检）
export function audit(text) {
  return check(text);
}
