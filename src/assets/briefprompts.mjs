import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/brief.json');

// 文件缺失/写坏时的兜底，保持原有行为
const DEFAULTS = {
  systemPrompt: '你是农产品电商视觉策划。只输出 JSON，不要解释。',
  rules: [
    '1) textMode 只能是 in_image 或 overlay；auto 时判断用户是否明确要求把字写进图里，不确定就用 overlay。',
    '2) in_image 允许把价格、规格、产地、认证信息写进画面；极限词与功效词（{blockWords}）不允许出现。',
    '3) slogan 一般 2-8 字；要连价格/规格一起写时最多 20 字。',
    '4) imagePrompt 用中文，overlay 时明确“画面不要出现任何文字”。',
  ],
  outputShape:
    '输出 JSON：{"textMode":"overlay","confidence":0.7,"reason":"","clarify":null,"slogan":"","textStyle":"hand-white","imagePrompt":"","negativePrompt":"","templateId":"overlay-bottom-01","copy":{"title":"","subtitle":"","originLabel":"","points":["","",""],"badge":"","price":""}}',
  blockWords: ['最', '第一', '国家级', '纯天然', '无添加', '野生', '特效', '进口', '包治', '100%'],
  forceOverlayWords: ['治疗', '根治', '保健', '降血压', '降血糖', '壮阳', '抗癌', '药效', '疗效'],
  limits: { sloganMax: 8, sloganMaxWithFact: 20 },
  prompt: {
    fidelity:
      '把图中的商品放进这个场景：{scene}。真实商业摄影。以照片中的实物为准，不要换品种；保持商品本身的形状、颜色、纹理、瑕疵和真实大小不变；主体居中，画面干净；不要改变商品外观；不要添加额外同类商品或无关物品；不要出现水印、logo、{personWords}品牌标识。',
    fidelityGuard:
      '以照片中的实物为准，不要换品种；保持商品本身的形状、颜色、纹理、瑕疵和真实大小不变；主体居中，画面干净；不要改变商品外观；不要添加额外同类商品或无关物品。',
    inImage: '画面右上角写「{text}」{count}个字，只出现这些字，不要出现其他文字。',
    inImageWithFact:
      '画面右上角或留白处写「{text}」（共{count}个字），可以包含价格与规格，字迹清楚不遮挡商品；除此之外不要出现其他文字或 logo。',
    inImageList: '画面中写这{count}处文字：{list}。每处字迹清楚、大小适中，不要遮挡商品主体，不要出现其他文字或 logo。',
    inImageListWithFact:
      '画面中写这{count}处文字：{list}。价格与规格要写准（数字清晰不错位），字迹清楚、不遮挡商品主体；除此之外不要出现其他文字或 logo。',
    overlay: '画面中不要出现任何文字。',
    posterNoText:
      '竖版商品海报，画面比例 3:4，构图完整，可直接使用。\n\n【商品】\n{scene}\n把照片中的商品完整放进画面：不裁切、不变形、不重画、不换品种，严格保持形状、颜色、纹理、瑕疵和大小比例不变。\n\n【版式】\n商品为主体，四周留出干净留白，可放与商品同源的少量道具，画面简洁。\n\n【画面文字】\n不要出现任何文字、数字、字母、logo、水印、二维码。\n\n【禁止】\n不要添加无关元素，不要裁切、变形商品，不要任何文字。',
    negative: {
      overlay: '文字、水印、logo、人物、品牌标识、二维码、价格、规格、额外水果',
      inImage: '水印、logo、人物、品牌标识、二维码、额外水果、错别字、多余文字',
    },
  },
};

/** 每次调用都重读文件，改完提示词不用重启服务。 */
export function loadBriefSpec() {
  let spec = DEFAULTS;
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    spec = {
      ...DEFAULTS,
      ...raw,
      limits: { ...DEFAULTS.limits, ...(raw.limits || {}) },
      prompt: {
        ...DEFAULTS.prompt,
        ...(raw.prompt || {}),
        negative: { ...DEFAULTS.prompt.negative, ...((raw.prompt || {}).negative || {}) },
      },
    };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[brief] 提示词配置读取失败，用内置默认：', err.message);
  }
  const blockWords = Array.isArray(spec.blockWords) && spec.blockWords.length ? spec.blockWords : DEFAULTS.blockWords;
  const forceOverlayWords =
    Array.isArray(spec.forceOverlayWords) && spec.forceOverlayWords.length ? spec.forceOverlayWords : DEFAULTS.forceOverlayWords;
  const rules = (Array.isArray(spec.rules) ? spec.rules : DEFAULTS.rules).map((r) =>
    String(r).replace(/\{blockWords\}/g, blockWords.join('、')),
  );
  return {
    ...spec,
    blockWords,
    forceOverlayWords,
    rules,
    systemPrompt: String(spec.systemPrompt || DEFAULTS.systemPrompt),
    outputShape: String(spec.outputShape || DEFAULTS.outputShape),
  };
}

export const BRIEF_FILE = FILE;
