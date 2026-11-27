// 把 _preview-p.html 复制成三份，只替换 :root 里那段变量与页脚名字
import fs from 'node:fs';

const base = fs.readFileSync('web/_preview-p.html', 'utf8');
const rootStart = base.indexOf(':root{');
const rootEnd = base.indexOf('}', rootStart) + 1;
if (rootStart < 0 || rootEnd <= 0) throw new Error('没找到 :root 段');

const P = {
  1: {
    name: '配色 1 · 冷链蓝',
    vars: {
      '--bg': '#F5F7FA', '--surface': '#FFFFFF', '--surface-2': '#F2F5F8',
      '--ink': '#0F1B24', '--muted': '#5B6B78', '--line': '#E3E8EE',
      '--brand': '#0F4C63', '--brand-2': '#126E82', '--brand-soft': '#EAF2F5', '--on-brand': '#FFFFFF',
      '--accent': '#0E7C86', '--accent-2': '#0A626B', '--accent-ink': '#06414A',
      '--accent-soft': '#E2F2F4', '--accent-line': '#9FD0D7',
      '--alert': '#B4402B', '--rail': '#F3F5F7', '--rail-line': '#DCE3EA',
      '--done-soft': '#E8F1EC', '--done-line': '#C9DCD0', '--done-ink': '#1C5B3A',
      '--doing-soft': '#E7F2F4', '--doing-line': '#BFDDE2', '--doing-ink': '#0B5C66',
      '--placeholder': '#9AA6B2',
    },
  },
  2: {
    name: '配色 2 · 石墨 + 青柠',
    vars: {
      '--bg': '#F4F6F5', '--surface': '#FFFFFF', '--surface-2': '#EEF1EF',
      '--ink': '#16211E', '--muted': '#5F6B66', '--line': '#E1E7E3',
      '--brand': '#22352E', '--brand-2': '#2F4A40', '--brand-soft': '#EDF1EE', '--on-brand': '#FFFFFF',
      '--accent': '#6B8F2E', '--accent-2': '#4E6B1E', '--accent-ink': '#2F4A0E',
      '--accent-soft': '#EEF4E0', '--accent-line': '#C6D8A2',
      '--alert': '#B4402B', '--rail': '#F2F4F3', '--rail-line': '#DCE3DF',
      '--done-soft': '#E8F1EC', '--done-line': '#C9DCD0', '--done-ink': '#1C5B3A',
      '--doing-soft': '#EEF4E0', '--doing-line': '#C6D8A2', '--doing-ink': '#3F5A14',
      '--placeholder': '#9BA5A0',
    },
  },
  3: {
    name: '配色 3 · 电商橙',
    vars: {
      '--bg': '#F7F8FA', '--surface': '#FFFFFF', '--surface-2': '#F3F4F6',
      '--ink': '#111827', '--muted': '#6B7280', '--line': '#E5E7EB',
      '--brand': '#1F2937', '--brand-2': '#374151', '--brand-soft': '#F3F4F6', '--on-brand': '#FFFFFF',
      '--accent': '#F97316', '--accent-2': '#EA580C', '--accent-ink': '#7C2D12',
      '--accent-soft': '#FFF3E6', '--accent-line': '#FDBA74',
      '--alert': '#B91C1C', '--rail': '#F3F4F6', '--rail-line': '#DDE1E6',
      '--done-soft': '#ECFDF3', '--done-line': '#BBE7C8', '--done-ink': '#166534',
      '--doing-soft': '#FFF3E6', '--doing-line': '#FDBA74', '--doing-ink': '#9A3412',
      '--placeholder': '#9CA3AF',
    },
  },
};

for (const [key, cfg] of Object.entries(P)) {
  const vars = Object.entries(cfg.vars)
    .map(([k, v]) => `    ${k}:${v};`)
    .join('\n');
  const root = `:root{\n${vars}\n    --shadow-card:0 1px 0 rgba(255,255,255,.9) inset, 0 1px 3px rgba(16,24,32,.06), 0 12px 26px rgba(16,24,32,.06);\n    --ui:"Microsoft YaHei","PingFang SC",system-ui,sans-serif;\n    --num:"Segoe UI",ui-sans-serif,system-ui,sans-serif;\n  }`;
  let html = base.slice(0, rootStart) + root + base.slice(rootEnd);
  html = html.replaceAll('PALETTE_NAME', cfg.name);
  fs.writeFileSync(`web/_preview-p${key}.html`, html, 'utf8');
  console.log(`已生成 web/_preview-p${key}.html  ${cfg.name}`);
}
