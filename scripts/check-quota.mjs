// 排查「今日生图额度用完」：统计 data/ai/jobs 下的任务与额度占用
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const jobsDir = path.join(root, 'data/ai/jobs');
const todayKey = (iso) => {
  const d = new Date(iso || Date.now());
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function readEnv() {
  const p = path.join(root, '.env');
  if (!fs.existsSync(p)) return { exists: false };
  const out = {};
  for (const line of fs.readFileSync(p, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  const mask = (v) => (v ? `${v.slice(0, 4)}***(${v.length} 字符)` : '(空)');
  return {
    exists: true,
    provider: out.IMAGEGEN_PROVIDER || '(未设置→auto)',
    base: out.IMAGEGEN_BASE_URL || '(空)',
    model: out.IMAGEGEN_MODEL || '(空)',
    key: mask(out.IMAGEGEN_API_KEY),
    maxPerDay: out.IMAGEGEN_MAX_PER_DAY || '(未设置→40)',
    apiMode: out.IMAGEGEN_API_MODE || '(auto)',
  };
}

const today = todayKey();
const dirs = fs.existsSync(jobsDir) ? fs.readdirSync(jobsDir, { withFileTypes: true }).filter((d) => d.isDirectory()) : [];
const rows = [];
for (const d of dirs) {
  const mp = path.join(jobsDir, d.name, 'meta.json');
  let m = null;
  try {
    m = JSON.parse(fs.readFileSync(mp, 'utf8'));
  } catch {
    rows.push({ id: d.name, broken: true });
    continue;
  }
  const images = (m.images || []).length;
  rows.push({
    id: d.name,
    provider: m.provider,
    model: m.model,
    status: m.status,
    cached: Boolean(m.cached),
    createdAt: m.createdAt,
    day: todayKey(m.createdAt),
    today: todayKey(m.createdAt) === today,
    images,
    sizes: (m.sizes || []).join('+'),
    error: m.error ? String(m.error).slice(0, 60) : '',
  });
}

const counted = rows.filter((r) => r.provider && r.provider !== 'mock' && !r.cached && r.today);
const mockToday = rows.filter((r) => r.provider === 'mock' && r.today);
const byDay = {};
for (const r of rows) byDay[r.day || '?'] = (byDay[r.day || '?'] || 0) + 1;

// 被自己的限额拒绝的任务：它们不该占额度，但现在也被算进去了
const selfLocked = counted.filter((r) => r.status === 'failed' && /额度已用完/.test(r.error || ''));
const doneToday = counted.filter((r) => r.status === 'done');

console.log('== .env 生图配置 ==');
console.log(readEnv());
console.log('\n== 任务总数 ==', rows.length, '（按日期）', byDay);
console.log('\n== dailyCount() 现在会返回 ==', counted.length, '，上限', process.env.IMAGEGEN_MAX_PER_DAY || 40);
console.log('   其中成功任务', doneToday.length, '个 / 真实出图', counted.reduce((s, r) => s + (r.images || 0), 0), '张');
console.log('   其中「被限额拒绝」的失败任务', selfLocked.length, '个（这些也在占额度 ← 自锁来源）');
console.log('   排除掉自锁后的真实用量', doneToday.length, '个任务 /', doneToday.reduce((s, r) => s + (r.images || 0), 0), '张');

console.log('\n== 今天计入额度的任务明细 ==');
for (const r of counted) {
  console.log(`  ${r.createdAt} ${r.status.padEnd(6)} 张数=${r.images} ${r.error ? 'err=' + r.error.slice(0, 46) : ''}`);
}
console.log('\n== 今天的 mock 任务（不计额度）==', mockToday.length);
console.log('== 今天命中缓存（不计数）==', rows.filter((r) => r.today && r.cached).length);
