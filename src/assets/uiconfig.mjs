import fs from 'node:fs';
import path from 'node:path';
import { paths } from '../../config.mjs';

const FILE = path.join(paths.root, 'assets/prompts/ui.json');

const DEFAULTS = {
  text: {},
  placeholders: {
    demand: '例如：西瓜，放到餐厅桌上，高端一点，把「现摘现发」写上',
    slogan: '现摘现发',
    title: '如：{title}',
    origin: '如：{origin}',
    price: '如：{price}',
    posterTitle: '如：{title}',
    posterOrigin: '如：{origin}',
    posterSpec: '如：{spec}',
    posterPrice: '如：{price}',
    posterPoints: '如：{points}',
    decorText: '例如：现摘现发',
  },
  // 进度弹窗的文案与预估时长（只影响观感，不代表真实进度）
  progress: {
    upload: {
      title: '正在处理这张照片',
      expectedMs: 3500,
      steps: ['读照片', '抠掉背景', '看看主体占多大', '快好了'],
      hint: '手机拍的也行，背景越干净抠得越快',
      done: '照片处理好了',
    },
    brief: { title: '正在看图，想怎么摆', expectedMs: 6000, steps: ['读懂你的需求', '挑场景和配色', '排文案位置', '快好了'], done: '好了，看看效果' },
    image: {
      title: '正在画图，请稍等',
      expectedMsPerImage: 25000,
      steps: ['准备底图', '搭场景和光线', '把商品画进去', '检查细节', '快好了'],
      hint: '可以先去忙别的，别关这个页面',
      slowHint: '模型有点忙，再等一会儿',
      done: '画好了',
    },
  },
};

/** 每次调用都重读文件，改完刷新页面就生效，不用重启服务。 */
export function loadUI() {
  try {
    const raw = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
    return {
      text: raw.text && typeof raw.text === 'object' ? raw.text : {},
      placeholders: { ...DEFAULTS.placeholders, ...(raw.placeholders || {}) },
      progress: {
        upload: { ...DEFAULTS.progress.upload, ...(raw.progress?.upload || {}) },
        brief: { ...DEFAULTS.progress.brief, ...(raw.progress?.brief || {}) },
        image: { ...DEFAULTS.progress.image, ...(raw.progress?.image || {}) },
      },
    };
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn('[ui] 文案读取失败，用内置默认：', err.message);
    return {
      text: {},
      placeholders: { ...DEFAULTS.placeholders },
      progress: {
        upload: { ...DEFAULTS.progress.upload },
        brief: { ...DEFAULTS.progress.brief },
        image: { ...DEFAULTS.progress.image },
      },
    };
  }
}

export const UI_FILE = FILE;
