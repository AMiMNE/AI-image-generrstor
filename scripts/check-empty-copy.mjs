// 验证「留空 = 图上不显示、有值才显示」：同一模板三种 copy 输入
import fs from 'node:fs';
import { resolveDoc } from '../src/solver/resolve.js';

const tpl = JSON.parse(fs.readFileSync('src/templates/overlay-bottom-01.json', 'utf8'));
const product = JSON.parse(fs.readFileSync('data/products/example.json', 'utf8'));
const img = 'data/products/apple.jpg';

// 文字在 op.lines 里；空文本层会被跳过
const textOf = (doc) => (doc.ops || []).filter((o) => o.kind === 'text').map((o) => (o.lines || []).join('/'));

const run = (label, draft) => {
  const doc = resolveDoc(tpl, product, '1:1', { aiImage: { path: img }, ...draft });
  console.log(label.padEnd(10), '→', JSON.stringify(textOf(doc)));
};

run('显式空串', { copy: { title: '', originLabel: '', price: '' } });
run('有值', { copy: { title: '富硒西瓜', originLabel: '新疆', price: '9.9元一斤' } });
run('不传键', {});
