import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)));

// 真实环境变量（进程启动时就有）优先；.env 只补空缺
const EXTERNAL_ENV = { ...process.env };

function parseDotenv() {
  const file = path.join(ROOT, '.env');
  if (!fs.existsSync(file)) return {};
  const out = {};
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Za-z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (!m) continue;
    let value = m[2].trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    out[m[1]] = value;
  }
  return out;
}

function applyDotenv(dot) {
  for (const [key, value] of Object.entries(dot)) {
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

applyDotenv(parseDotenv());

const DEFAULTS = {
  host: '127.0.0.1',
  port: 8787,
  webDir: 'web',
  dataDir: 'data',
  templateDir: 'src/templates',
  fontDir: 'assets/fonts',
  fontRegular: 'Deng.ttf',
  fontBold: 'Dengb.ttf',
  model: { base: '', key: '', name: 'qwen-plus' },
  matting: { provider: 'auto', modelPath: 'assets/models/birefnet.onnx', size: 1024 },
};

function readConfigFile() {
  const file = process.env.APP_CONFIG || path.join(ROOT, 'config.json');
  if (!fs.existsSync(file)) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch (err) {
    console.warn(`[config] 读取 ${file} 失败，使用默认值：${err.message}`);
    return {};
  }
}

const fileCfg = readConfigFile();
const fileModel = fileCfg.model || {};

const env = process.env;

export const cfg = {
  ...DEFAULTS,
  ...fileCfg,
  model: { ...DEFAULTS.model, ...fileModel },
  matting: { ...DEFAULTS.matting, ...(fileCfg.matting || {}) },
};

if (env.HOST) cfg.host = env.HOST;
if (env.PORT) cfg.port = Number(env.PORT);
if (env.WEB_DIR) cfg.webDir = env.WEB_DIR;
if (env.DATA_DIR) cfg.dataDir = env.DATA_DIR;
if (env.TEMPLATE_DIR) cfg.templateDir = env.TEMPLATE_DIR;
if (env.FONT_DIR) cfg.fontDir = env.FONT_DIR;
if (env.FONT_REGULAR) cfg.fontRegular = env.FONT_REGULAR;
if (env.FONT_BOLD) cfg.fontBold = env.FONT_BOLD;
if (env.MODEL_BASE_URL) cfg.model.base = env.MODEL_BASE_URL;
if (env.MODEL_API_KEY) cfg.model.key = env.MODEL_API_KEY;
if (env.MODEL_NAME) cfg.model.name = env.MODEL_NAME;
if (env.MATTING_PROVIDER) cfg.matting.provider = env.MATTING_PROVIDER;
if (env.MATTING_MODEL) cfg.matting.modelPath = env.MATTING_MODEL;
if (env.MATTING_SIZE) cfg.matting.size = Number(env.MATTING_SIZE);

// 改完 .env 不用重启：每次调用模型前重读一次
export function reloadModelConfig() {
  const dot = parseDotenv();
  const pick = (key) => (EXTERNAL_ENV[key] !== undefined ? EXTERNAL_ENV[key] : dot[key]);
  cfg.model.base = pick('MODEL_BASE_URL') ?? fileModel.base ?? '';
  cfg.model.key = pick('MODEL_API_KEY') ?? fileModel.key ?? '';
  cfg.model.name = pick('MODEL_NAME') ?? fileModel.name ?? 'qwen-plus';
  return cfg.model;
}

export const paths = {
  root: ROOT,
  web: path.resolve(ROOT, cfg.webDir),
  data: path.resolve(ROOT, cfg.dataDir),
  templates: path.resolve(ROOT, cfg.templateDir),
  fonts: path.resolve(ROOT, cfg.fontDir),
  uploads: path.resolve(ROOT, cfg.dataDir, 'uploads'),
  drafts: path.resolve(ROOT, cfg.dataDir, 'drafts'),
  products: path.resolve(ROOT, cfg.dataDir, 'products'),
  ai: path.resolve(ROOT, cfg.dataDir, 'ai'),
  aiJobs: path.resolve(ROOT, cfg.dataDir, 'ai', 'jobs'),
  aiCache: path.resolve(ROOT, cfg.dataDir, 'ai', 'cache'),
  aiImages: path.resolve(ROOT, cfg.dataDir, 'ai', 'images'),
};

export function ensureDirs() {
  for (const dir of [paths.data, paths.uploads, paths.drafts, paths.aiJobs, paths.aiCache, paths.aiImages]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

export function assertFonts() {
  const missing = [cfg.fontRegular, cfg.fontBold]
    .map((f) => path.join(paths.fonts, f))
    .filter((p) => !fs.existsSync(p));
  if (missing.length) {
    throw new Error(
      `字体缺失：${missing.join('、')}。\n把中文字体放到 ${paths.fonts}，或在 config.json 里改 fontRegular / fontBold。\nLinux 上建议用 Noto Sans CJK：fontRegular=NotoSansCJK-Regular.ttc，fontBold=NotoSansCJK-Bold.ttc`,
    );
  }
}

/**
 * 可选字体清单：assets/fonts/index.json（后期自己加字体只改这个文件）
 * 每行 { id, label, file, weight }，同一 id 多行 = 同族的多个字重。
 * 文件缺失的条目会被跳过，不影响启动。
 */
export function loadFontFamilies() {
  const file = path.join(paths.fonts, 'index.json');
  const fallback = [
    { id: 'CJK', label: '默认（Deng）', file: cfg.fontRegular, weight: 400 },
    { id: 'CJK', label: '默认（Deng）', file: cfg.fontBold, weight: 700 },
  ];
  let list = fallback;
  try {
    const json = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
    if (Array.isArray(json?.fonts) && json.fonts.length) list = json.fonts;
  } catch (err) {
    if (err.code !== 'ENOENT') console.warn(`[fonts] 读取 index.json 失败，用默认字体：${err.message}`);
  }
  const out = [];
  for (const item of list) {
    const id = String(item?.id || '').trim();
    const rel = String(item?.file || '').trim();
    if (!id || !rel) continue;
    // file 可以是相对 assets/fonts 的文件名，也可以是绝对路径（比如先用系统字体试效果）
    const abs = path.isAbsolute(rel) ? rel : path.join(paths.fonts, rel);
    if (!fs.existsSync(abs)) {
      console.warn(`[fonts] 跳过缺失字体文件：${rel}`);
      continue;
    }
    out.push({ id, label: String(item?.label || id), file: abs, weight: Number(item?.weight) || 400 });
  }
  return out.length ? out : fallback;
}


export function publicConfig() {
  const m = reloadModelConfig();
  return {
    host: cfg.host,
    port: cfg.port,
    fontDir: cfg.fontDir,
    fonts: [cfg.fontRegular, cfg.fontBold],
    model: { base: m.base ? '已配置' : '未配置', name: m.name },
  };
}
