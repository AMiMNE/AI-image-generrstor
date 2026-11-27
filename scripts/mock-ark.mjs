// 本地假「火山方舟」图片生成服务，用来验证 provider 的请求格式（不花钱）。
// 用法：node scripts/mock-ark.mjs   → http://127.0.0.1:9912/api/v3
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import sharp from 'sharp';

const PORT = Number(process.env.MOCK_ARK_PORT || 9912);
const OUT = path.resolve('out');
fs.mkdirSync(OUT, { recursive: true });

async function makeImage(seed = 1) {
  const hue = (seed * 47) % 360;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024">
    <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="hsl(${hue},42%,18%)"/>
      <stop offset="100%" stop-color="hsl(${(hue + 40) % 360},38%,34%)"/>
    </linearGradient></defs>
    <rect width="1024" height="1024" fill="url(#g)"/>
    <circle cx="512" cy="470" r="230" fill="rgba(255,255,255,0.12)"/>
    <text x="512" y="960" font-size="34" fill="rgba(255,255,255,0.55)" text-anchor="middle">MOCK ARK · seed ${seed}</text>
  </svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

let lastReq = null;

const server = http.createServer(async (req, res) => {
  if (req.method === 'GET' && req.url.startsWith('/img/')) {
    const png = await makeImage(Number(req.url.split('/').pop()?.replace(/\D/g, '') || 1));
    res.writeHead(200, { 'Content-Type': 'image/png' }).end(png);
    return;
  }

  if (req.method === 'POST' && req.url === '/api/v3/images/generations') {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', async () => {
      const auth = req.headers.authorization || '';
      let parsed = {};
      try {
        parsed = JSON.parse(body);
      } catch {
        res.writeHead(400, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'bad json' } }));
        return;
      }
      lastReq = {
        at: new Date().toISOString(),
        authorization: auth.replace(/Bearer\s+(\w{4}).+/, 'Bearer $1***'),
        model: parsed.model,
        size: parsed.size,
        response_format: parsed.response_format,
        output_format: parsed.output_format,
        watermark: parsed.watermark,
        hasImage: Boolean(parsed.image),
        imagePrefix: parsed.image ? String(parsed.image).slice(0, 30) : null,
        promptHead: String(parsed.prompt || '').slice(0, 80),
        promptLength: String(parsed.prompt || '').length,
        sequential: parsed.sequential_image_generation || null,
      };
      fs.writeFileSync(path.join(OUT, '_ark_last_request.json'), JSON.stringify(lastReq, null, 2), 'utf8');

      if (!auth.startsWith('Bearer ')) {
        res.writeHead(401, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: 'missing key' } }));
        return;
      }

      const payload = {
        model: parsed.model || 'doubao-seedream-5-5-261028',
        created: Math.floor(Date.now() / 1000),
        data: [{ url: `http://127.0.0.1:${PORT}/img/1.png`, size: parsed.size || '2K' }],
        usage: { generated_images: 1 },
      };
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(payload));
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: { message: `not found: ${req.url}` } }));
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`mock ark: http://127.0.0.1:${PORT}/api/v3  (POST /images/generations)`);
});
