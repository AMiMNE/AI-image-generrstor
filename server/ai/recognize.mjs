import { chatJsonWith } from './llm.mjs';
import { fileToDataUrl } from './providers/openai.mjs';
import { check } from '../compliance.mjs';

const clean = (v, max = 80) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, Number(n) || 0));

const FRUITS = ['西瓜', '苹果', '柑橘', '橙子', '橙', '桃子', '桃', '梨', '葡萄', '草莓', '芒果', '香蕉', '猕猴桃', '蓝莓', '樱桃'];

function guessName(demand, product) {
  const text = String(demand || '');
  const hit = FRUITS.find((f) => text.includes(f));
  return hit || product.title;
}

function safePoint(text) {
  const value = clean(text, 32);
  if (!value) return '';
  const r = check(value);
  if (r.level !== 'high') return value;
  if (r.suggested && check(r.suggested).level !== 'high') return r.suggested;
  return '';
}

function fromProfile(product, demand, note) {
  const guessed = guessName(demand, product);
  // 需求说“苹果”时，优先用档案里的完整商品名（如“烟台栖霞红富士”）；
  // 需求说“西瓜”而档案是苹果时，才用需求里的品类。
  const known = `${product.title || ''} ${product.categoryLabel || ''}`;
  const name = product.title && known.includes(guessed) ? product.title : guessed;
  const points = (product.points || []).map(safePoint).filter(Boolean).slice(0, 3);
  return {
    name,
    category: product.category || name,
    variety: '',
    origin: product.originLabel || '',
    spec: product.spec || '',
    price: product.price || '',
    sellingPoints: points,
    confidence: 0.35,
    source: 'profile',
    notes: note,
  };
}

function normalize(raw, fallback) {
  if (!raw || typeof raw !== 'object') return fallback;
  const name = clean(raw.name, 30) || fallback.name;
  const points = Array.isArray(raw.sellingPoints)
    ? raw.sellingPoints.map(safePoint).filter(Boolean).slice(0, 3)
    : [];
  return {
    name,
    category: clean(raw.category, 30) || fallback.category,
    variety: clean(raw.variety, 30),
    origin: clean(raw.origin, 30) || fallback.origin,
    spec: clean(raw.spec, 30) || fallback.spec,
    price: clean(raw.price, 20) || fallback.price,
    sellingPoints: points.length ? points : fallback.sellingPoints,
    confidence: clamp(raw.confidence, 0.2, 0.99),
    source: 'vision',
    notes: clean(raw.notes, 120),
  };
}

export async function recognize({ source, product, demand = '' }) {
  const t0 = Date.now();
  const base = process.env.VISION_BASE_URL || '';
  const key = process.env.VISION_API_KEY || '';
  const model = process.env.VISION_MODEL || '';
  const fallback = fromProfile(product, demand, '未配置视觉模型：先用商品档案和需求里的商品名，下面的信息可以直接改。');

  if (!base || !key || !model) {
    return {
      recognition: fallback,
      visionConfigured: false,
      trace: ['未配置 VISION_BASE_URL / VISION_API_KEY / VISION_MODEL，走商品档案兜底'],
      ms: Date.now() - t0,
    };
  }

  try {
    const { dataUrl } = await fileToDataUrl(source);
    const raw = await chatJsonWith({
      base,
      key,
      model,
      temperature: 0.2,
      maxTokens: 1000,
      timeoutMs: Number(process.env.VISION_TIMEOUT_MS || 60000),
      messages: [
        {
          role: 'system',
          content: '你是农产品识别助手。只输出 JSON，不要解释。',
        },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: [
                '看这张商品照片，识别主体农产品，输出 JSON：',
                '{"name":"","category":"","variety":"","origin":"","spec":"","price":"","sellingPoints":["","",""],"confidence":0.8,"notes":""}',
                '规则：',
                '1) 只写画面可见或高置信的信息；不确定的字段留空，不要编造产地、认证、价格。',
                '2) sellingPoints 最多 3 条，每条 ≤ 16 字，不要极限词、认证词、功效词。',
                '3) name 是商品名（如“苹果”“西瓜”），category 是品类，variety 是品种（如“红富士”，不确定留空）。',
                '4) confidence 0-1；notes 一句话说明依据。',
              ].join('\n'),
            },
            { type: 'image_url', image_url: { url: dataUrl } },
          ],
        },
      ],
    });
    const recognition = normalize(raw, fallback);
    recognition.notes = recognition.notes || '视觉模型识别';
    return {
      recognition,
      visionConfigured: true,
      trace: [`视觉模型 ${model} 识别完成`],
      ms: Date.now() - t0,
    };
  } catch (err) {
    const note = `视觉识别失败（${String(err?.message || err).slice(0, 80)}），先用商品档案，下面的信息可以直接改。`;
    return {
      recognition: fromProfile(product, demand, note),
      visionConfigured: true,
      trace: [`视觉模型失败：${String(err?.message || err).slice(0, 120)}`, '回退商品档案'],
      ms: Date.now() - t0,
    };
  }
}

export { fromProfile, guessName };
