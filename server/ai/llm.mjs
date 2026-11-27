import { cfg, reloadModelConfig } from '../../config.mjs';

function cleanBase(base) {
  return String(base || '').trim().replace(/\/+$/, '').replace(/\/chat\/completions$/i, '');
}

// 通用 OpenAI 兼容 chat/completions，只要求返回 JSON。
// 支持文本或 [{type:"text"},{type:"image_url"}] 的多模态 content。
export async function chatJsonWith({
  base,
  key,
  model,
  messages,
  temperature = 0.5,
  maxTokens = 3200,
  timeoutMs = 90000,
  responseFormat = true,
}) {
  const clean = cleanBase(base);
  if (!clean || !key || !model) throw new Error('模型未配置完整（base / key / model）');

  const url = `${clean}/chat/completions`;
  const body = {
    model,
    messages,
    temperature,
    max_tokens: maxTokens,
    ...(responseFormat ? { response_format: { type: 'json_object' } } : {}),
  };

  const call = async (payload) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const text = await res.text();
    if (!res.ok) {
      const err = new Error(`模型 HTTP ${res.status}`);
      err.status = res.status;
      err.body = text;
      throw err;
    }
    const json = JSON.parse(text);
    const message = json.choices?.[0]?.message || {};
    // 思考型模型有时把最终输出放在 reasoning_content，content 为空
    return message.content || message.reasoning_content || '';
  };

  let content;
  try {
    content = await call(body);
  } catch (err) {
    // 有些兼容端点不认 response_format，去掉再试一次
    if (err.status === 400 && /response_format|json/i.test(err.body || '') && responseFormat) {
      const { response_format, ...rest } = body;
      content = await call(rest);
    } else {
      throw err;
    }
  }

  const cleaned = String(content).replace(/^```(?:json)?/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]);
    throw new Error('模型没有返回合法 JSON');
  }
}

// 文案/意图模型：沿用 MODEL_*，每次调用前重读 .env
export async function chatJson(opts) {
  reloadModelConfig();
  return chatJsonWith({
    base: cfg.model.base,
    key: cfg.model.key,
    model: cfg.model.name,
    ...opts,
  });
}
