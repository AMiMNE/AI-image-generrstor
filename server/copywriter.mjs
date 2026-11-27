// 文案任务：任务契约 + 供应商切换 + 四级降级
// L1 重试 → L2 换供应商 → L3 模板句式 → L4 只出图（返回空文案）

const BANK = {
  premium: (p) => ({
    titles: [
      p.title,
      `${p.originLabel.replace(/·/g, ' ')}直供 · ${p.title}`,
      `${p.title} ${p.spec}`,
      `${p.title} · 树上熟`,
      `精品${p.title} ${p.spec}`,
      `${p.title} 精选大果`,
    ],
    points: [
      '单果 80mm，果形端正，大小均匀',
      '树上熟 180 天，现摘现发',
      '果园直发，48 小时到桌',
      '自然着色，果面光洁',
      '整箱加固包装，到货不磕碰',
      '同批次采摘，口感一致',
    ],
    subtitle: '树上熟 · 现摘现发',
  }),
  fresh: (p) => ({
    titles: [
      `${p.title} 现摘现发`,
      `刚下树的${p.title}`,
      `${p.title} · 脆甜多汁`,
      `今早采摘 ${p.title}`,
      `${p.title} ${p.spec}`,
      `果园现发 ${p.title}`,
    ],
    points: [
      '脆甜多汁，果肉细密',
      '果园直发，48 小时到桌',
      '坏果包赔，坏一赔二',
      '现摘现装，不催不催熟',
      '整箱 12–14 枚，家常吃刚好',
      '带箱称重，份量足',
    ],
    subtitle: '果园直发 · 48 小时到桌',
  }),
  gift: (p) => ({
    titles: [
      `${p.title} 礼盒装`,
      `送礼就送${p.title}`,
      `${p.title} · 5 斤礼盒`,
      `${p.title} 精致礼盒`,
      `一盒好果 ${p.title}`,
      `${p.title} 送人有面子`,
    ],
    points: [
      '礼盒包装，送人有面子',
      '单果 80mm，果形端正',
      '顺丰直发，坏果包赔',
      '盒内分层，到货不挤压',
      '可按需附赠贺卡',
      '适合探亲、商务往来',
    ],
    subtitle: '礼盒装 · 送人首选',
  }),
};

const pickRound = (arr, round, n = 3) => {
  const start = (round * n) % arr.length;
  return Array.from({ length: Math.min(n, arr.length) }, (_, i) => arr[(start + i) % arr.length]);
};

const CONTRACT = {
  name: 'copy',
  validate(out) {
    if (!out || typeof out !== 'object') return 'not an object';
    if (!Array.isArray(out.titles) || out.titles.length < 1) return 'titles missing';
    if (!Array.isArray(out.points) || out.points.length < 1) return 'points missing';
    if (out.titles.some((t) => typeof t !== 'string' || !t.trim())) return 'empty title';
    return null;
  },
  repair(out) {
    // 常见修复：字符串当数组、缺字段补空
    const titles = Array.isArray(out?.titles) ? out.titles : [String(out?.titles ?? '')].filter(Boolean);
    const points = Array.isArray(out?.points) ? out.points : [String(out?.points ?? '')].filter(Boolean);
    return { ...out, titles, points };
  },
};

async function mockProvider({ product, style, round = 0 }) {
  const gen = BANK[style] || BANK.fresh;
  const data = gen(product);
  return {
    data: {
      titles: pickRound(data.titles, round),
      points: pickRound(data.points, round),
      subtitle: data.subtitle,
    },
    source: 'template',
  };
}

import { cfg, reloadModelConfig } from '../config.mjs';

// base_url 只是「/chat/completions 之前的那一段」。
// 各家版本号不同：/v1、/api/v3、/api/paas/v4，也有压根没有的。
// 这里做两件事：剥掉误粘的完整路径；没版本号时自动补一次 /v1 再试。
let resolvedBase = null;

function baseCandidates(base) {
  let clean = String(base || '').trim().replace(/\/+$/, '');
  clean = clean.replace(/\/chat\/completions$/i, '');
  const list = [clean];
  if (!/\/v\d+(\/|$)/i.test(clean)) list.push(`${clean}/v1`);
  return [...new Set(list)];
}

async function postChat(base, body) {
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.model.key}` },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`model http ${res.status}`);
    err.status = res.status;
    err.body = text.slice(0, 200);
    throw err;
  }
  return JSON.parse(text);
}

async function remoteProvider({ product, style, demand, round = 0 }) {
  reloadModelConfig();
  const { base, key, name: model } = cfg.model;
  if (!base || !key) throw new Error('no model configured');

  const prompt = [
    '你是农产品电商文案。只输出 JSON：{"titles":[3条],"points":[3条],"subtitle":"一句"}',
    '要求：不出现极限词（最/第一/纯天然/治病），不承诺认证（有机/绿色）除非给证书；标题 ≤ 18 字，卖点 ≤ 16 字。',
    `产品：${product.title}｜${product.originLabel}｜${product.spec}｜${product.price}`,
    `风格：${style}｜用户需求：${demand || '无'}`,
    round > 0 ? `这是第 ${round + 1} 版，换一种说法和切入点，不要和上一版雷同。` : '',
  ].filter(Boolean).join('\n');

  const body = {
    model,
    messages: [{ role: 'user', content: prompt }],
    temperature: round > 0 ? 0.95 : 0.7,
    response_format: { type: 'json_object' },
  };

  const tries = resolvedBase ? [resolvedBase] : baseCandidates(base);
  let lastErr;
  for (const candidate of tries) {
    try {
      const json = await postChat(candidate, body);
      resolvedBase = candidate;
      const text = json.choices?.[0]?.message?.content ?? '';
      const cleaned = text.replace(/^```(json)?/i, '').replace(/```$/, '').trim();
      return { data: JSON.parse(cleaned), source: 'model' };
    } catch (err) {
      lastErr = err;
      // 4xx 里除了 404，多半是 key/模型名问题，换 base 也没用
      if (err.status && err.status !== 404) break;
    }
  }
  throw lastErr || new Error('model failed');
}

export async function writeCopy({ product, style, demand, round = 0 }) {
  const trace = [];

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { data, source } = await remoteProvider({ product, style, demand, round });
      const err = CONTRACT.validate(data);
      if (err) throw new Error(`contract: ${err}`);
      trace.push(`L0 model ok (${source})`);
      return { copy: data, degrade: 'L0', trace };
    } catch (err) {
      trace.push(`L${attempt + 1} ${err.message}`);
      if (attempt === 1) break;
    }
  }

  // L3：模板句式兜底
  const { data } = await mockProvider({ product, style, round });
  const repaired = CONTRACT.repair(data);
  trace.push('L3 template fallback');
  return { copy: repaired, degrade: 'L3', trace };
}

export { CONTRACT, BANK };

function describe(err, url) {
  const cause = err?.cause;
  const code = cause?.code || cause?.errno;
  const msg = cause?.message || err?.message || String(err);
  const hint = /invalid header|header value/i.test(msg)
    ? '（key 里可能混了空格、换行或中文标点，只保留 sk- 开头的字符串）'
    : '';
  return `${url} → ${code ? `${code} ` : ''}${msg}${hint}`;
}

function keyIssue(key) {
  if (!key) return '未填 MODEL_API_KEY';
  if (/[\s"'`]/.test(key)) return 'MODEL_API_KEY 里有空格/换行/引号，只保留 sk- 开头的字符串';
  // eslint-disable-next-line no-control-regex
  if (/[^\x20-\x7E]/.test(key)) return 'MODEL_API_KEY 里混入了中文或全角字符，key 只能由字母数字和符号组成';
  return null;
}

// 列出账号可用的模型 id —— 模型名年年在变，以接口返回为准
export async function listModels() {
  reloadModelConfig();
  const { base, key } = cfg.model;
  if (!base || !key) return { ok: false, reason: '未配置 MODEL_BASE_URL / MODEL_API_KEY' };
  const bad = keyIssue(key);
  if (bad) return { ok: false, reason: bad };

  const tries = resolvedBase ? [resolvedBase] : baseCandidates(base);
  let last = null;
  let lastUrl = '';

  for (const candidate of tries) {
    lastUrl = `${candidate}/models`;
    try {
      const res = await fetch(lastUrl, { headers: { Authorization: `Bearer ${key}` } });
      const text = await res.text();
      if (!res.ok) {
        return { ok: false, status: res.status, url: lastUrl, error: text.slice(0, 300) };
      }
      const json = JSON.parse(text);
      const models = (json.data || []).map((m) => m.id).filter(Boolean);
      return { ok: true, base: candidate, count: models.length, models };
    } catch (err) {
      last = err;
    }
  }

  return { ok: false, error: describe(last, lastUrl) };
}

// 用一个最小请求验证「地址 + key + 模型名」是否真的通
export async function testModel() {
  reloadModelConfig();
  const { base, key, name } = cfg.model;
  if (!base || !key) {
    return { ok: false, reason: '未配置 MODEL_BASE_URL / MODEL_API_KEY', model: name };
  }
  const bad = keyIssue(key);
  if (bad) return { ok: false, reason: bad, model: name };

  const t0 = Date.now();
  const tries = resolvedBase ? [resolvedBase] : baseCandidates(base);
  let last = null;
  let lastUrl = '';

  for (const candidate of tries) {
    lastUrl = `${candidate}/chat/completions`;
    try {
      const json = await postChat(candidate, {
        model: name,
        messages: [{ role: 'user', content: '只回一个字：好' }],
        max_tokens: 64,
        temperature: 0,
      });
      resolvedBase = candidate;
      const sample = json.choices?.[0]?.message?.content ?? '';
      return {
        ok: true,
        ms: Date.now() - t0,
        model: name,
        base: candidate,
        sample,
        ...(sample ? {} : { note: '连接正常，但短输出为空——这类模型默认开思考模式，实际出稿不受影响' }),
      };
    } catch (err) {
      last = err;
      if (err.status && err.status !== 404) break;
    }
  }

  return {
    ok: false,
    status: last?.status,
    url: lastUrl,
    error: last?.body || describe(last, lastUrl),
    model: name,
    tried: tries,
  };
}
