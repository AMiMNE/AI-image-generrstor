# AGENTS.md · AI 商品图工作台（ai-studio）

> 给接手 agent 的交接说明。**先读这一份，再读 README。**
>
> 项目：`D:\FarmSmartPlugin\ai-studio`
> 启动：`npm start` → `http://127.0.0.1:8790/`
> 边界：**不要修改、不要 import 同级的 `../app`**。旧项目里有并行的 BiRefNet 改动，本项目和它完全独立。
> 仓库不随附 Deng 字体和 `data/products/apple.jpg`（授权原因）；clone 后按 README「字体与示例图」自备授权素材。

---

## 1. 这个项目在做什么

一条农产品商品图的生成链路：

```
用户上传实拍
  → 一般模型（OpenAI 兼容 /chat/completions）输出「设计简报」
      intent: overlay（只出背景）或 in_image（AI 写字）
      imagePrompt + negativePrompt + copy（标题/卖点/产地/价格）
  → 生图模型（OpenAI 兼容 /images/generations 或 /images/edits）按**用户勾选的尺寸**逐张出图
  → 每张自动采用（不挑候选），页面只显示首张
  → （可选）打开装饰弹窗：模板引擎叠文案 / 边框 / 角标 + 拖拽
  → （可选）商品海报：图像模型按同一套规则生成竖版海报（旧「抠图+模板」链路已保留但页面切断）
  → 导出 ZIP（只含勾选尺寸的成品图 + 可选海报）
```

两条文字路线是产品核心：

| 模式 | 含义 | 适合 |
| --- | --- | --- |
| `overlay` | 生图只出**无字**底图，文字全部由模板渲染 | 主图、上架图、需要改价 |
| `in_image` | 生图模型把文字**画进像素**：宣传语，也允许价格/规格/产地/认证 | 详情页、营销图、概念图 |

**文字边界（2026-11-23 调整过）**：`in_image` 现在允许把价格、规格、产地、认证写进画面；**极限词与功效词（最/第一/纯天然/治疗/降血压…）永远不写进像素**，命中功效词还会强制退回 `overlay`。词表在 `assets/prompts/brief.json`。

---

## 2. 快速启动

要求 Node ≥ 20。

```bash
cd D:\FarmSmartPlugin\ai-studio
npm install
npm start
# http://127.0.0.1:8790/
```

`package.json` 依赖只有四个：`satori`、`@resvg/resvg-js`、`sharp`、`opentype.js`。

### 环境变量

复制 `.env.example` 为 `.env`。`.env` 已在 `.gitignore` 里，**不要提交、不要在文档里贴 key**。

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `HOST` / `PORT` | `127.0.0.1` / `8787` | 本项目 `.env` 已设 `8790`；换端口改 `.env` |
| `MODEL_BASE_URL` | — | 文案/意图模型，OpenAI 兼容 `/chat/completions` |
| `MODEL_API_KEY` | — | 文案模型 key |
| `MODEL_NAME` | `qwen-plus` | 例如 `deepseek-flash` |
| `VISION_BASE_URL` | — | 商品识别视觉模型，OpenAI 兼容 `/chat/completions` |
| `VISION_API_KEY` | — | 视觉模型 key |
| `VISION_MODEL` | — | 例如 `qwen-vl-max`；不配则商品档案兜底 |
| `VISION_TIMEOUT_MS` | `60000` | 识别超时 |
| `IMAGEGEN_PROVIDER` | `auto` | `auto` / `openai` / `volcengine`（别名 `ark`）/ `mock` |
| `IMAGEGEN_BASE_URL` | — | 生图接口 base。方舟填 `https://ark.cn-beijing.volces.com/api/v3`，会自动拼 `/images/generations` |
| `IMAGEGEN_API_KEY` | — | 生图 key（方舟即 ARK API Key） |
| `IMAGEGEN_MODEL` | `gpt-image-1` | 方舟：`doubao-seedream-5-5-261028` |
| `IMAGEGEN_SIZE` | `1024x1024` | 方舟推荐 `1K` / `1.5K` / `2K`，或 `宽x高`（总像素需 ≥921600） |
| `IMAGEGEN_ARK_FORMAT` | `png` | 方舟 `output_format`（`png` / `jpeg`） |
| `IMAGEGEN_ARK_RESPONSE` | `url` | 方舟 `response_format`（`url` / `b64_json`） |
| `IMAGEGEN_ARK_MULTI` | 未设置 | 设 `true` 才用 `sequential_image_generation` 要多张 |
| `IMAGEGEN_API_MODE` | `auto` | 仅 openai 通用适配器使用：`auto` / `generations` / `edits` |
| `IMAGEGEN_MAX_PER_DAY` | `40` | **按「张」计的日限额**（只算成功出图，缓存命中不计；每次生成前检查「今日已用 + 本次勾选张数」是否超限）。当前 `.env` 设成 20 方便测试 |
| `IMAGEGEN_CONCURRENCY` | `2` | 同时生成任务数 |
| `IMAGEGEN_TIMEOUT_MS` | `120000` | 单次生图超时 |
| `IMAGEGEN_WATERMARK` | 未设置 | 设置 `true/false` 时传给 provider；不设置则不传 |
| `IMAGEGEN_EXTRA_JSON` | `{}` | 透传给生图接口的额外 JSON |
| `MATTING_PROVIDER` | `auto` | `auto` / `flood` / `birefnet`（本仓库默认无模型，会回退 flood） |

不配 `IMAGEGEN_*` 时自动走本地 mock，不花钱；页面右上角显示「演示模式 · mock」。

### 自测

```bash
npm start          # 另一个终端
npm run smoke
```

`scripts/smoke.mjs` 会依次跑：health → ingest → recognize → brief → generate → 轮询 → preview → poster preview → manifest，并在 `out/smoke-preview.png` 和 `out/smoke-poster.png` 落预览。

---

## 3. 目录与职责

```
ai-studio/
├─ server/
│  ├─ http.mjs                 # 独立服务端：静态页 + /api/ingest + /api/ai/*
│  ├─ media.mjs                # 转码、抠图调度、质检
│  ├─ birefnet.mjs             # BiRefNet 可选实现（本仓库未带模型/依赖）
│  ├─ compliance.mjs           # 合规词库 + 替换建议
│  ├─ lexicon.json             # banned / restricted / platform / aliases
│  ├─ copywriter.mjs           # 文案模型调用 + BANK 兜底
│  ├─ suggest.mjs              # 需求 → 风格 key
│  ├─ zip.mjs                  # 无依赖 ZIP
│  └─ ai/
│     ├─ llm.mjs               # 通用 chat/completions JSON 调用
│     ├─ brief.mjs             # 意图路由 + 设计简报 + 规则兜底
│     ├─ recognize.mjs         # 商品识别（视觉模型；失败/未配走档案兜底）
│     ├─ jobs.mjs              # 异步任务、缓存、限额、并发
│     ├─ export.mjs            # 三尺寸 + 可选海报 + manifest + README 的 ZIP
│     └─ providers/
│        ├─ index.mjs          # provider 选择
│        ├─ openai.mjs         # OpenAI 兼容生图
│        └─ mock.mjs           # 本地 mock 底图
├─ src/
│  ├─ solver/
│  │  ├─ resolve.js            # 模板 + draft → 绝对坐标 ops
│  │  ├─ text.js               # 断行 / 避头尾 / 字号自适应
│  │  └─ metrics.js            # 字体度量
│  ├─ renderer/
│  │  ├─ satori.js             # ops → SVG
│  │  └─ raster.js             # SVG → PNG（2x）
│  ├─ templates/
│  │  ├─ overlay-bottom-01.json
│  │  ├─ overlay-left-01.json
│  │  └─ poster-vertical-01.json  # 海报：实拍抠图 + 模板排版
│  └─ assets/
│     ├─ materials.mjs         # 素材授权闸门 + 检索
│     ├─ textstyles.mjs        # 文字样式加载
│     ├─ chips.mjs             # 快捷词库 v2 加载（品类/方向/词条 + 品类识别）
│     ├─ slogans.mjs           # 中性宣传语库加载（读 assets/prompts/slogans.json）
│     └─ briefprompts.mjs      # 简报提示词加载（读 assets/prompts/brief.json）
├─ assets/
│  ├─ fonts/                   # 自行放入授权字体（仓库不带 Deng）
│  ├─ materials/               # backgrounds / frames / textures + index.json
│  ├─ textstyles/index.json    # 6 个文字样式
│  ├─ prompts/chips.json       # 第 2 步快捷词库 v2（categories / groups / chips，改完刷新即可）
│  ├─ prompts/slogans.json     # 10 句中性宣传语（商品信息全空时随机取用）
│  ├─ prompts/brief.json       # 简报提示词 / 词表（改完下一请求生效）
│  ├─ prompts/ui.json          # 输入框示例文案（改完刷新即生效）
│  └─ models/                  # （可选）BiRefNet onnx，本仓库未带
├─ web/
│  ├─ studio.html              # 唯一页面
│  ├─ studio.js                # 无框架前端
│  ├─ decor-core.js            # 装饰（图片修改）公共核心，主页面与 lab 页共用
│  ├─ decor-lab.html           # 图片修改独立调试台（只调排版，不烧生图 token）
│  ├─ decor-lab.js
│  └─ studio.css
├─ data/
│  ├─ products/example.json    # 示例档案（**不是这单货**）；apple.jpg 不入库
│  ├─ uploads/                 # 上传原图 + 抠图
│  └─ ai/jobs|ai/cache/        # 任务与缓存（.gitignore）
├─ scripts/smoke.mjs
├─ config.mjs
├─ package.json
├─ .env.example
└─ README.md
```

---

## 4. 请求链路与落点

### 4.1 上传

`POST /api/ingest`，body 是图片二进制，`Content-Type: image/jpeg|png`。

服务端：

1. `ingest()`：EXIF 摆正、长边 1600、透明底保留 / 非透明转 JPEG；
2. `cutout()`：按 `cfg.matting.provider` 调度（`flood` / `birefnet` / `auto`）；
3. `inspect()`：清晰度、主体占比、白底占比、抠图结果 → `pass/warn/block`；
4. 落盘 `data/uploads/orig-*.{jpg,png}` 和 `data/uploads/cut-*.png`。

返回：

```json
{
  "level": "pass",
  "metrics": { "width": 1000, "height": 1000, "sharpness": 207, "subjectRatio": 0.22, "whiteRatio": 0.76 },
  "hints": ["..."],
  "cutoutOk": true,
  "original": "data/uploads/orig-xxx.jpg",
  "cutout": "data/uploads/cut-xxx.png",
  "use": "data/uploads/cut-xxx.png",
  "size": "1000x1000"
}
```

前端把 `use` 作为 `draft.source`。上传期间同样显示假进度弹窗（`progress.upload`，2026-11-27 加：立即弹出，因为本地抠图常常几十毫秒就结束，等 300ms 防抖会永远看不到反馈）。

### 4.2 设计简报

`POST /api/ai/brief`

```json
{
  "demand": "放到餐厅里，把「现摘现发」写上",
  "mode": "auto",
  "source": "data/uploads/cut-xxx.png",
  "slogan": "现摘现发",
  "texts": { "title": "烟台栖霞红富士", "originLabel": "山东 · 烟台栖霞", "price": "¥ 39.9" },
  "recognition": { "source": "vision", "name": "五常大米", "origin": "黑龙江 · 五常", "sellingPoints": ["当季新米"] }
}
```

`texts` 是用户在第 2 步填的商品名/产地/价格（都可以空着）。`recognition` 是照片识别结果，**只有 `source: "vision"` 才采信**（`source: "profile"` 是档案兜底，服务端直接丢掉）。两者都没有时，简报不会假设任何具体商品：提示词用「图中的商品」指代，`copy` 的标题/产地/价格一律空字符串。

**`in_image` 模式下 `texts` 也会进像素**（AI 写进画面），所以响应里会带 `imageTexts`（文字列表）和 `imageKeys`（字段名：`slogan / title / originLabel / price`）。前端拿到 `imageKeys` 后把这些键从 `draft.copy` 里清空，否则模板会再把同一批字排一遍，画面出现重复。

入口：`server/ai/brief.mjs`。

流程：

1. 用 `MODEL_*` 调 `chatJson()` 输出 JSON；
2. `normalizeBrief()` 校验：`textMode` 枚举、短 slogans、合规、模板/样式白名单；
3. 失败或模型不可用 → `buildFallbackBrief()`（规则兜底，`degrade: "L3"`）。

返回 `data`：

```json
{
  "brief": {
    "textMode": "in_image",
    "textInImage": true,
    "slogan": "现摘现发",
    "textStyle": "hand-white",
    "imagePrompt": "把图中的商品放到现代餐厅……画面右上角写「现摘现发」4个字……",
    "negativePrompt": "文字、水印、logo、人物、品牌标识、二维码、价格、规格、额外水果",
    "copy": {
      "title": "烟台栖霞红富士",
      "subtitle": "树上熟 · 现摘现发",
      "originLabel": "山东 · 烟台栖霞",
      "points": ["脆甜多汁，果肉细密", "果园直发，48 小时到桌", "坏果包赔，坏一赔二"],
      "badge": "现摘现发",
      "price": "¥ 39.9"
    },
    "templateId": "overlay-bottom-01",
    "scene": "餐厅",
    "sceneText": "现代餐厅，白色大理石餐桌，窗边自然光，背景虚化",
    "style": "premium",
    "confidence": 0.86,
    "reason": "用户明确要求把「现摘现发」写进画面……",
    "clarify": null,
    "demandUsed": "苹果，放到餐厅里，把「现摘现发」写上",
    "demandSource": "user",
    "comboName": "",
    "neutralSlogan": false
  },
  "intent": { "textMode": "in_image", "confidence": 0.86, "reason": "...", "clarify": null },
  "degrade": "L0",
  "trace": ["L0 文案模型生成设计简报"],
  "ms": 4200,
  "provider": "model"
}
```

**硬约束（改代码前先看）**：

- **优先级：用户填写 > 照片识别结果（仅 `source=vision`）> 需求里提到的品类 > 非示例档案**。`effectiveProduct(product, texts, demand, recognition)` 是这单商品信息的唯一出口；`data/products/example.json` 的 `_role` 是 `example`，**只用于页面演示，绝不进提示词/文案/海报**（否则用户不填商品名，模型就会照着苹果写）；`applyUserCopy()` 把用户字段**原样**盖到 `brief.copy`（合规只写进 `complianceNotes` 提示，**不替换用户内容**——否则「富硒西瓜」会被换成苹果，荒谬）；
- **没有商品名时的行为（2026-11-27 加）**：`facts.title` 为空时，`imagePrompt` 只用「图中的商品」指代，模型被明确禁止写任何具体商品名/品种；`enforceFacts()` 会把 `copy.title/subtitle/points/badge` 清空；没有产地/价格时对应字段也清空，模型猜的也清掉。海报没有可写角色时走 `prompt.posterNoText`（纯画面 3:4，不出现任何文字），绝不拿档案补标题；
- **中性宣传语库（2026-11-27 加）**：`assets/prompts/slogans.json` 里 10 句通用话，`src/assets/slogans.mjs` 每次请求重读。当商品名/产地/价格都没有、用户也没填宣传语、需求里也没用引号指定文字时，`pickNeutralSlogan()` 随机取一句（只取过得了 `isImageText()` 的），**先定下来再发给模型**，避免模型自己写一句、库里又抽一句；响应里 `neutralSlogan: true` 标记用了哪一句。用户一旦填了任一商品信息，就回到正常流程；
- **需求为空时的兜底（2026-11-27 加）**：`runBrief()` 会从 `combos.json` 里随机取一组**通用组合**（`cats` 含 `*`，避免给大米抽到「切开爆汁」），把它拼出来的文字当作需求；组合带 `mode` 且用户选的是 `auto` 时沿用组合模式。响应带 `demandUsed`（实际用的需求）、`demandSource`（`user` / `combo` / `empty`）、`comboName`，前端据此提示「已随机按「XX」这组出图」；
- **兜底文案不再水果化**：`fallbackCopy()` 只有 `_fromProfile`（非示例档案且标题一致）时才用 `BANK` 的水果句式，其余一律中性/留空；`slogan` 也不再硬塞「当季鲜果」；
- **前端灰字**：`factPlaceholder()` / `factValue()` 只认用户填写和 `source=vision` 的识别结果，`brief.copy` 只作提示；没有真实值就用 `titleEmpty/originEmpty/priceEmpty` 等通用提示，示例档案不参与；
- **导出文件名跟商品名走**：`export.mjs` 的 `fileBaseName()` 用 `draft.copy.title`（清掉 `\ / : * ? " < > |` 等字符，取前 20 字），实现为 `富硒西瓜_主图_800x800.png`；标题为空才回落示例档案 id。`manifest.product` 同样用商品名，另加 `exampleProfile` 记录兜底档案 id；
- **clarify 过滤**：模型输出里含「档案 / 不一致 / 以哪一个为准 / 确认一下」的反问一律丢弃（`normalizeBrief`），只在真正缺信息（如没说是哪种农产品）时才问；
- `brief.complianceNotes`：`[{ field, label, text, level, hint }]`，前端在第 2 步 `#brief-hint` 上追加一句「合规提示：…」，图上仍按用户填的写；

- `mode` 显式优先于模型判断；
- 需求里出现**功效/医疗词**（`forceOverlayWords`：治疗/根治/保健/降血压/降血糖/壮阳/抗癌…）→ 强制 `overlay`；
- 价格、规格、产地、认证**不再**强制 `overlay`，可以进像素；`in_image` 下商品名/产地/价格也会被拼进 `imagePrompt`（用 `prompt.inImageList` / `inImageListWithFact` 模板，`{list}` 用「｜」连接）；
- `imageTexts` 里的每一项都要过 `isImageText()`：≤`sloganMaxWithFact`（20）字、不含 `blockWords`/`forceOverlayWords`、`compliance.check()` 不是 high；一个都过不了就退回 `overlay`；
- `in_image` 的 slogan：一般 2–8 字，带价格/规格时最多 20 字（`limits.sloganMaxWithFact`），可含数字和 ¥；
- slogan 必须过 `blockWords`（极限词）+ `compliance.check()`，命中就换词或降级 `overlay`；
- `imagePrompt` 必须包含「图中的」「保持商品」之类的保真约束；**模型写了场景但缺保真约束时只补 `fidelityGuard`，绝不整段替换**（替换会把用户描述的道具/人物丢掉）；
- `buildImagePrompt()` 走兜底时，`demandScene()` 会把用户需求里的具体场景/道具/人物拼进 prompt（会剔除「海报感/写上宣传语/高端」这类控制词和引号里的 slogan）；
- 需求里出现手/人/农/鞋/背影等词时，保真句里的「人物」否定会自动去掉（`{personWords}` 占位），否则会自相矛盾；
- `overlay` prompt 末尾必须包含「画面中不要出现任何文字」；`in_image` 必须写明要写哪些字、放在右上角或留白处；
- 模型失败自动走规则兜底，页面仍然可用。
- 以上提示词、规则、词表全部来自 `assets/prompts/brief.json`，改完下一次请求就生效。

### 4.3 生图任务

`POST /api/ai/generate`

```json
{ "brief": { ... }, "source": "data/uploads/cut-xxx.png", "textMode": "in_image", "sizes": ["1:1", "3:4"] }
```

**`sizes` 是必传的（用户勾选的尺寸）**，服务端只按这些尺寸出图，没勾的不生成：

| slot | 生图尺寸 | 用途 |
| --- | --- | --- |
| `1:1` | `1440x1440` | 主图 |
| `3:4` | `1152x1536` | 竖版 |
| `detail` | `1080x2016` | 详情长图 |
| `poster` | `1152x1536` | AI 海报（用 `brief.posterPrompt`，导出裁切到 900×1200） |

每张图独立调用一次 provider（`n:1`），所以**成本 = 勾选尺寸数 × 单张价**。不传 `sizes` 默认只出 `1:1`。

返回 `202`：

```json
{ "ok": true, "data": { "id": "ai-xxxx", "status": "queued" } }
```

轮询 `GET /api/ai/jobs/:id`：

```json
{
  "ok": true,
  "data": {
    "id": "ai-xxxx",
    "status": "queued|running|done|failed",
    "provider": "mock|openai",
    "model": "...",
    "cached": false,
    "ms": 1200,
    "textMode": "in_image",
    "error": null,
    "brief": { ... },
    "images": [
      { "index": 0, "path": "data/ai/jobs/ai-xxxx/1.png", "url": "/data/ai/jobs/ai-xxxx/1.png", "width": 1024, "height": 1024, "textInImage": true }
    ]
  }
}
```

`server/ai/jobs.mjs` 的行为：

- 内存队列，`IMAGEGEN_CONCURRENCY` 控制并发；
- 任务元数据落 `data/ai/jobs/<id>/meta.json`，图片同目录；
- 缓存键：`provider|model|imagePrompt|negativePrompt|size|source stamp|textMode|slogan|n`；
- 命中缓存直接返回 `cached: true`，不扣费、不计日限额；
- 日限额按**张**统计：只算 `status: "done"` 且非 mock、非缓存、当天的任务，按 `images.length` 累加；生成前检查「今日已用 + 本次勾选张数」是否超限，超了就拒绝；
- **被额度拒绝的任务不落 `meta.json`**（删掉刚建的空目录），避免重试把计数器越滚越满（2026-11-27 修）；前端仍能从内存拿到这次失败原因；
- 失败时 `status: "failed"`，`error` 返回给前端；重启会丢未完成任务（已知限制）。

### 4.4 预览

`POST /api/ai/preview`

```json
{ "templateId": "overlay-bottom-01", "size": "1:1", "draft": { ... } }
```

- 返回 PNG（720 宽），响应头 `X-Render-Ms`、`X-Warnings`；
- 复用 `resolveDoc()` → `renderSvg()` → `svgToPng()`；
- 和导出使用同一套排版，预览与成品不会错位。

`draft` 至少需要：

```json
{
  "copy": { "title": "...", "subtitle": "...", "originLabel": "...", "points": ["..."], "badge": "...", "price": "..." },
  "toggles": { "badge": true, "points": true, "price": true },
  "aiLabel": false,
  "source": "data/uploads/cut-xxx.png",
  "aiImage": { "path": "data/ai/jobs/ai-xxxx/1x1.png", "provider": "mock", "model": "mock-scene-v1", "seed": 1 },
  "aiImages": { "1:1": "data/ai/jobs/ai-xxxx/1x1.png", "3:4": "data/ai/jobs/ai-xxxx/3x4.png" },
  "sizes": ["1:1", "3:4"],
  "brief": { ... },
  "overlay": {
    "textLayers": [
      { "id": "t-xxx", "text": "当季鲜果", "styleId": "hand-white", "x": 0.58, "y": 0.07, "w": 0.34 }
    ],
    "frameId": "frame-rounded-light"
  }
}
```

- `overlay.textLayers` 坐标是 **0–1 归一化**，`x/y` 左上角，`w` 宽度；
- 文本高度由服务端按内容算；
- `scene` 层优先取 `draft.aiImages[sizeKey]`，没有才回退 `draft.aiImage.path`；
- `frameId` 必须是素材库里 `role: frame` 且通过授权闸门的 id；
- `aiLabel` **默认 false**（不加可见角标）；显式传 `true` 才会在右下角画「AI 生成」。

### 4.5 导出

`POST /api/ai/export`，body 同 preview。**默认只打包成品图**（用户勾选的尺寸 + 可选海报）：

```
<商品名>_主图_800x800.png       # 2x
<商品名>_竖版_750x1000.png
<商品名>_详情_750x1400.png      # 只有勾了 detail 才有
<商品名>_海报_900x1200.png      # 只有 draft.poster.enabled 才有
```

商品名 = `draft.copy.title`（清掉 `\ / : * ? " < > |`，取前 20 字；为空才回落示例档案 id）。

- **不再打包** `manifest.json` / `README.txt` / `AI底图.png` / `原图`；
- 需要留档时设 `EXPORT_META=1`，才会额外带一个 `manifest.json`；
- 尺寸来源是 `draft.sizes`（生成时由 `job.sizes` 写入），没勾的尺寸不会出现在包里；
- manifest 里保留溯源：`ai.provider / model / seed / prompt / label`（默认 `implicit-only`，因为可见标识默认关了）。

加 `?format=json` 只返回 manifest，便于自测。

### 4.6 商品识别与海报（可选）

`POST /api/ai/recognize`

```json
{ "source": "data/uploads/cut-xxx.png", "demand": "苹果，放到餐厅里" }
```

- 入口：`server/ai/recognize.mjs`；
- 配了 `VISION_BASE_URL / VISION_API_KEY / VISION_MODEL` 时，把图片作为 `image_url` 发给视觉模型，要求返回
  `{ name, category, variety, origin, spec, price, sellingPoints, confidence, notes }`；
- 没配或调用失败 → 商品档案兜底：用产品档案 + 需求里的水果名，`source:"profile"`、`confidence:0.35`，页面允许直接改；
- 返回 `data.recognition` / `data.visionConfigured` / `data.trace`。

海报走 `draft.poster`，**默认由图像模型生成**（`engine: "ai"`）：

```json
{
  "poster": {
    "enabled": true,
    "engine": "ai",
    "path": "data/ai/jobs/ai-xxxx/poster.png"
  }
}
```

- 生成时把 `poster` 塞进 `sizes`（`['1:1','poster']`），`jobs.mjs` 为 `poster` slot 单独用 `brief.posterPrompt`，生图尺寸 `1152x1536`；
- `brief.posterPrompt` 由 `runBrief({ wantPoster: true })` 产出，**由服务端按「版式 + 文字角色」拼装**（不再让模型自由发挥位置）：`pickPosterLayout()` 选版式、`pickPosterSlots()` 分角色、`buildPosterPrompt()` 填 `prompt.poster`；版式三选一 `bottom / right / left`，需求里写了左/右/下就照办，否则按 `posterLayoutWeights`（默认 bottom 0.5 / right 0.25 / left 0.25）随机；`brief.posterLayout` 会返回实际用的版式；
- 海报文字分区与层级：商品占 62%（下版式）或 66%（左右版式），信息区 38% / 34%，**文字只写在信息区、不压商品**；层级 主标题 > 价格 > 卖点 > 产地规格；负面词单独用 `prompt.negative.poster`（`brief.posterNegativePrompt`，`jobs.mjs` 对 poster slot 优先用它）；
- 导出时 `export.mjs` 用 sharp 把 AI 海报居中裁切到 **900×1200**，命名 `<商品名>_海报_900x1200.png`；manifest 里 `poster.engine = "ai"`、`aiGenerated: true`；
- 前端把海报从候选图里剔除（`slot === 'poster'` 单独显示在第 3 步 `#poster-block`），`#poster-preview` 直接显示 `/data/ai/jobs/<id>/poster.png`；
- 旧链路 `engine: "template"`（实拍抠图 + `poster-vertical-01` 排版）**代码保留但页面已切断**：`#poster-panel` 永远隐藏、不再调 `recognizeProduct`、`renderPosterPreview()` 不再请求 `/api/ai/preview`。要恢复旧版，把 `engine` 传 `template` 并让 `#poster-panel` 重新显示即可。

---

## 5. 模板与样式

### 5.1 overlay 模板

`src/templates/overlay-*.json`，`family: "overlay"`，核心层：

```json
{ "type": "scene", "box": [0, 0, 1, 1], "fit": "cover" }
```

`scene` 层读取 `draft.aiImage.path`。模板里的文字/角标/价格都是普通 `text` / `pill` / `rect` 层，支持现有 `{{product.xxx}}` 绑定和 `draft.toggles` 的 `badge/points/price` 开关。

现有三套：

| id | 名字 | 说明 |
| --- | --- | --- |
| `overlay-bottom-01` | AI 底图 · 底部文案 | 底部黑色文案条 + 产地/标题/卖点/价格/角标 |
| `overlay-left-01` | AI 底图 · 左侧文案 | 左侧竖版文案栏 |
| `overlay-clean-01` | 无文案框 · 只显底图 | **只有 scene 层，一个文字都不画**（装饰面板里「文字排布 → 无文案框」） |

新增模板的方法：

1. 复制 `overlay-bottom-01.json`；
2. 改 `id`、`name`、`tags`、`family`；
3. 保留 `scene` 全画布层，文字放在安全区；
4. 保存即可，`/api/ai/config` **按目录签名（文件名 + mtime）缓存自动重读**，刷新页面就能在下拉里看到，不用重启。

### 5.2 文字样式

`assets/textstyles/index.json` —— **只作用于用户后加的可拖拽文字层**（`draft.overlay.textLayers`），模板里写死的 text 层用自己的内联 `style`，不受这里影响。

按文件 mtime 缓存，**改完刷新页面就生效，不用重启**。

`assets/textstyles/index.json`：

```json
{
  "id": "hand-white",
  "label": "手写白",
  "size": 34,
  "weight": 700,
  "color": "#FFFFFF",
  "bg": "rgba(15,24,18,0.46)",
  "padding": [18, 10],
  "radius": 12,
  "lineHeight": 1.25,
  "maxLines": 2,
  "align": "center"
}
```

`resolve.js` 会按 800 基准缩放。加样式只需改这个 JSON，不用动前端。

**字体**：`assets/fonts/index.json` 是字体清单（2026-11-26 起外置，加字体不用改代码）：

```json
{ "fonts": [
  { "id": "CJK", "label": "默认（Deng）", "file": "Deng.ttf", "weight": 400 },
  { "id": "CJK", "label": "默认（Deng 粗）", "file": "Dengb.ttf", "weight": 700 },
  { "id": "kai", "label": "楷体", "file": "C:/Windows/Fonts/simkai.ttf", "weight": 400 }
] }
```

- `file` 可写相对 `assets/fonts` 的文件名，也可写绝对路径（换机器要注意）；文件不存在会跳过并打 warning，不影响启动；
- 同一 `id` 多行 = 同族多字重；`id` 就是 `fontFamily` 值，页面下拉直接显示 `label`；
- `config.mjs` 的 `loadFontFamilies()` 每次渲染前重读这个文件，改完**刷新页面**即可（`satori.js` 的字体缓存进程内保留，新增字重想立刻生效需重启服务）；
- `resolve.js` 的模板层与用户文字层都支持 `fontFamily`；`satori.js` 按 `id` 传给 satori `fonts[].name`；
- `.env` 的 `FONT_REGULAR / FONT_BOLD` 只在 `index.json` 缺失时当兜底；
- **注意**：系统字体（微软雅黑 / 楷体 / 行楷等）只能本地自查，**不可再分发放进项目**；正式用请换成开源可商用字体（如思源黑体 OFL、思源宋体、霞鹜文楷 OFL），放进 `assets/fonts` 再在清单里加一行。

**配色（2026-11-26 定稿：冷链蓝）**：`web/studio.css` 顶部一组 CSS 变量就是主题，改这一组等于换肤：

| 变量 | 值 | 用途 |
| --- | --- | --- |
| `--bg` | `#F5F7FA` | 页面底（冷白，不用米黄） |
| `--card` | `#FFFFFF` | 卡片 |
| `--ink` / `--muted` | `#0F1B24` / `#5B6B78` | 正文 / 辅助文字 |
| `--line` | `#E3E8EE` | 描边与分隔 |
| `--green` / `--green-soft` | `#0F4C63` / `#EAF2F5` | 主色（深青蓝）：步骤号、主按钮、选中态 |
| `--accent` | `#0E7C86` | 行动色（青）：生成按钮、进行中 |

规则：**底色中性偏冷、只有一个强调色、正文对比 ≥ 4.5:1、数字用等宽、不用渐变/花纹装饰**。当前配色是从「包装台」五套候选里选定的第 1 套（冷链蓝）；候选样张在 `web/_palette*.html`、`web/_layout-*.html`（临时文件，可删）。

**模板 vs 样式的分工**（容易混）：

| 你想要的 | 改哪里 | 生效方式 |
| --- | --- | --- |
| 文字摆放位置、字号层级、颜色、顺序 | `src/templates/<模板>.json` 的 `layers` | 刷新页面（按 mtime 热重载） |
| 用户后加文字的胶囊外观（底色/圆角/内边距/最大行数） | `assets/textstyles/index.json` | 刷新页面 |
| 字体字形 | `assets/fonts/*.ttf` + `.env` | 重启 |
| 边框素材 | `assets/materials/index.json` + `assets/materials/frames/*.svg` | 刷新页面 |

### 5.3 素材

`assets/materials/index.json`，`role` 支持 `bg / frame / texture`。`materials.mjs` 会过滤：

- `status !== active`
- `license.commercial === false`
- `license.expiresAt` 已过期
- 文件不存在

`draft.overlay.frameId` 引用被拦的素材时，`resolve.js` 会跳过并给 warning，不会出白图。

### 5.4 海报模板

`src/templates/poster-*.json`，`family:"poster"`，和 overlay 模板的区别：

- **没有 `scene` 层**，用 `image src:"product"` 显示实拍抠图（`draft.image`）；
- 背景是模板自己的 rect / 圆形装饰，不依赖 AI 底图；
- 文字用 `{{product.title}} / originLabel / subtitle / spec / points / price / badge`，由 `draft.poster.copy` 覆盖；
- 服务端启动时扫描 `poster-*.json`，`posterTemplates[0]` 作为默认；
- 新增版式复制 `poster-vertical-01.json`，改 `id/name/tags` 和层坐标即可。

---

### 5.5 需求快捷词（2026-11-27 升级为 v2 分类词库）

`assets/prompts/chips.json` —— 第 2 步那一排标签，**改完刷新页面就生效，不用重启**（`loadChipLib()` 每次请求都重读文件）。

词库分三层：`categories`（品类字典）、`groups`（方向字典）、`chips`（词条）。旧的扁平写法（只有 `chips`）仍然兼容——没有 categories/groups 时按「其他农品 / 常用」兜底。

```json
{
  "version": 2,
  "categories": [{ "id": "fruit", "label": "水果", "keywords": ["苹果", "梨", "橙"] }],
  "groups": [{ "id": "scene", "label": "场景", "order": 1 }],
  "chips": [
    { "id": "scene-white", "label": "白底主图", "group": "scene", "cats": ["*"], "mode": "overlay", "weight": 5 }
  ]
}
```

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `label` | 是 | 按钮上的字，**全局唯一**（同名只留第一条） |
| `append` | 否 | 点一下往需求框里加的文字，省略等于 `label` |
| `group` | 否 | 方向 id：`scene` / `prop` / `light` / `style` / `angle` / `copy` / `format`；省略进 `misc` |
| `cats` | 否 | 适用品类 id 数组；`["*"]` 或省略 = 全品类通用；写错的 id 忽略，全错退回通用 |
| `mode` | 否 | 点一下同时切换的模式：`overlay` / `in_image` / `auto`；省略则不改 |
| `weight` | 否 | 1–5，默认 3，越大越靠前（前端按它降序出词） |

也可以直接写字符串 `"木桌"`，等价于 `{label:"木桌"}`。文件不存在或 JSON 坏了会退回 `src/assets/chips.mjs` 的 `FALLBACK_LIB`，页面不会白。

**品类识别（2026-11-27 加）**：`detectCategory(text, categories)`（服务端）与前端 `detectChipCat()` 用同一套规则——命中关键词的**长度平方和**最高者胜出，长词优先（「山茶油」判成粮油而不是茶叶，「花生油」判成粮油而不是花卉）；同时要求 **score ≥ 4**，即至少有一个两字词命中，避免「边缘干净」的「干」、「橙色背景」的「橙」把品类带偏。单字词（梨/桃/橙/藕）只用来给长词加分，不再单独触发。
前端优先级：`recognition.category` > `recognition.name` > 商品名输入框 > 需求框；**示例档案不参与**（默认档案是苹果，会把用户刚打的「五常大米」压成水果）。自动模式下需求框输入后 320ms 防抖重算，品类真的变了才重绘；「品类」下拉可随时手动锁死。

**筛选与轮换**：先按品类（通用词 + 该品类专属词）再按方向过滤，结果按 `weight` 降序；**没识别出品类时只出通用词**（77 条），避免「大米」还没说就先推「一口爆汁」——想看某品类的专属词，在「品类」下拉里手动选一个即可。页面仍只显示 6 个，「换一批 ↻」在**当前筛选结果**里轮换（`state.chipOffset` 递增 6 取模），结果 ≤6 时按钮自动隐藏。筛选行是两个下拉（`#chip-cat` / `#chip-group`）+ 汇总文字（`chips.summary`，只报「N 个可选」），自动模式的选项会写成「自动 · 粮油米面」。

当前词量 127 条 / 10 个品类 / 7 个方向，其中 77 条全品类通用、50 条按品类限定。

---

### 5.5.1 推荐组合（2026-11-26 加，2026-11-27 加品类）

第 2 步「你的需求」那一行右侧有个「推荐组合」按钮（`#btn-recombo`，在 `.field-head` 里和 `data-t="field.demand"` 同一行）。**点一次填一组、再点换下一组**，免去用户自己从 127 个标签里挑。

- 组合定义在 `assets/prompts/combos.json`，`{ name, labels[], mode?, cats? }`；`labels` 必须是 `chips.json` 里存在的 label，`mode` 可选（填了顺手切模式），`cats` 可选（限定这组只给哪些品类用，省略 = 全品类通用）；
- 服务端 `src/assets/combos.mjs` 的 `loadCombos(chips)` 把 label 解析成 chip 的 `append` 文案，用「、」拼成一句需求；**未知 label 会被丢掉，凑不足 2 个词的组合整组丢弃**（运营写错名字不会出现空按钮）；未知品类会退回通用；每次请求重读文件；
- 通过 `/api/ai/config` 的 `combos` 下发（`[{name, labels, text, mode, cats}]`），前端 `comboPool()` 把**当前品类专属组合排前面、通用组合补位**，再点按这个池子轮换；
- `applyCombo()` 写进 `#demand` 并同步 `state.demand`；组合限定品类时把词库切到该品类、方向回「全部」，并把组合里的标签**置顶**（`state.chipPin`）后加 `.chip.on` 高亮，保证一屏能看到整组；
- 目前 25 组：6 组通用（白底电商主图 / 产地溯源 / 促销海报 / 小红书封面 / 礼盒送礼 / 直播背景）+ 水果 3 组、蔬菜 2 组、菌菇 1 组、粮油 2 组、茶叶 3 组、肉禽蛋 2 组、干货 2 组、蜂蜜滋补 2 组、花卉 2 组；
- 没配组合时按钮自动隐藏（`syncRecomboButton()`）；文案 key：`demand.recombo`、`toast.recombo`（`{name}`）、`toast.recomboEmpty`；
- 自测：`node scripts/check-recombo.mjs`（需先起 `chrome --remote-debugging-port=9270`），会打印按钮位置、三次点击填入的文字与模式。

---

### 5.5.2 中性宣传语库（2026-11-27 加）

`assets/prompts/slogans.json` 的 `neutral` 数组，当前 10 句通用话（产地直发 / 新鲜好味 / 当季好物 / 自然好味道 / 从田间到餐桌 / 农家好物 / 应季尝鲜 / 田间好物 / 原产地好味 / 朴实好农品）。`src/assets/slogans.mjs` 每次请求重读，**改完下一次生成就生效，不用重启**。

触发条件（`needsNeutralSlogan()`）：

- 商品名、产地、价格**全空**；
- 用户没在「宣传语」输入框里写字；
- 需求里没有用引号指定要写的字（`「现摘现发」`）；
- 三者同时满足才随机取一句。

实现细节：

- `pickNeutralSlogan()` 只从过得了 `isImageText()` 的句子里取（2–20 字、无极限词/功效词、合规不高风险），并避免与上一次相同；
- **在调用文案模型之前就抽好**，作为 `sloganHint` 一起下发，避免模型自己写一句、库里又抽一句；
- `overlay` 下这句由模板排到图上（前端在生成后自动加文字层），`in_image` 下写进像素；
- 返回 `brief.slogan` 与 `brief.neutralSlogan: true`，前端 `#brief-hint` 会显示「图上文字用了一句通用宣传语「XX」」；
- 用户填了任一商品信息或宣传语，就不会再走这条兜底。

需求为空时另有一条兜底：`runBrief()` 从 `combos.json` 随机取一组**通用组合**（`cats` 含 `*`，避免给大米抽到「切开爆汁」），把拼出来的文字当需求；组合带 `mode` 且用户是 `auto` 时沿用。响应里的 `demandUsed / demandSource / comboName` 供前端提示用。

---

### 5.8 图片修改独立调试台（2026-11-26 加）

调装饰（加字/边框/模板/显隐）本来只能先烧一次生图，很浪费。现在有两端共用一份核心：

- `web/decor-core.js`（共享核心，无全局 state）：`renderTemplateOptions / renderFrameOptions / renderStyleButtons / renderSizeTabs / renderLayerRows / renderProxies / bindDragProxy / makeTextLayer / requestPreview / baseDraft / esc / uid`；
- `web/studio.js` 的装饰弹窗全部改成调用这些函数；
- `web/decor-lab.html` + `decor-lab.js`：独立页 `http://127.0.0.1:8790/web/decor-lab.html`，左上选图（来自 `GET /api/ai/samples`）+ 传本机图、文案面板、显隐开关、AI 标识、文字排布/边框下拉、加字与拖拽、尺寸切换、下载这张 PNG。**全程只调 `/api/ai/preview`，不触发生图**。

要改装饰的交互，改 `decor-core.js` 或 lab 页；调好之后搬回主页面时因为共用核心，只需搬 UI 布局，不用搬逻辑。

**用户文字层的单层样式（2026-11-26 加）**：`draft.overlay.textLayers[i]` 支持逐层覆盖，没写的字段回落到 `styleId` 对应的样式：

| 字段 | 说明 |
| --- | --- |
| `color` | 字的填充色 |
| `bg` | 文字块背景：`'none'` = 透明（不画底色块）；`rgba(...)` = 自定义纯色 + 不透明度；不传 = 用默认样式的背景 |
| `border` | 字块边框：`{ width, color }`；**不传或 width ≤ 0 = 无边框**（`resolve.js` 会额外画一层透明壳，保证只有边框时也能画）。面板上是「无边框 / 有边框」二选一，选有边框才出现 1–20px 宽度滑杆和颜色 |
| `fontFamily` | 字体 id，必须出现在 `assets/fonts/index.json` |
| `size` / `weight` | 字号 / 字重（按 800 基准缩放） |
| `radius` / `padX` / `padY` | 圆角 / 内边距（同样按 800 基准缩放） |

lab 页的交互：点一下图层列表某行 → 该行高亮 → 下方「这一层的字」面板出现（字号、字体、填充、背景模式、边框粗细、圆角、边框颜色）。**主页面装饰弹窗现在也接了同一个面板**（`decor-core.js` 的 `mountLayerStylePanel`，2026-11-26 起两页共用）。

**预置文字样式按钮已移除**（`#text-styles` / `.style-btn` 删了）：`assets/textstyles/index.json` 仍在，但只当「新加文字层的默认外观」用（`state.styleId` 取第一套），页面上不再让用户选。

面板 DOM 由 `mountLayerStylePanel({ root, getLayer, getStyle, fonts, onChange })` 生成，样式在 `web/studio.css` 的 `.layer-style / .ls-*`（两页共用，lab 不再自己写一套）。

`GET /api/ai/samples`：列出可编辑的图（最近 12 个任务的图 + 上传的 cut-*.png + `data/products/*`），返回 `[{path,label,kind}]`，`kind` 为 `job/upload/product`。

### 5.8.1 文字排布大小（2026-11-26 加）
`draft.layout = { panelScale, textScale }`，服务端 `resolve.js` 读这两个系数，缺省 1（老调用方不用传）：

| 系数 | 范围 | 作用 |
| --- | --- | --- |
| `panelScale` | 0.7–1.3 | 信息区底板厚度：底部版式改高度（贴底）、左右版式改宽度（贴边）；底板里的文字/角标按同一比例跟着走，相对位置不变 |
| `textScale` | 0.8–1.4 | 模板文字字号（text 的 `sizes`、pill 的 `size`）。用户自己加的文字层不受影响 |

- 底板识别在 `findPanel()`：找「一维接近满、另一维 0.2–0.6」的大 rect，第一块即底板；
- 细装饰线（厚度 ≤0.02 的 rect，如产地下的橙线）只跟着挪位置，不跟着拉长；
- 放大字号后如果末行只剩一个字，会自动逐档降字号重排（避免孤字换行）；
- **两页都有这两个滑杆**：lab 在「5 · 排版大小」，主页面在装饰弹窗「排版大小」（`#layout-panel` / `#layout-text`，2026-11-26 迁回主页面）；写进 `draft.layout`，不传就是 1。

### 5.8.2 lab 与主页面的对照（2026-11-26 核对）

| 能力 | lab | 主页面装饰弹窗 |
| --- | --- | --- |
| 选已有图 / 传本机图 | ✅（`/api/ai/samples` + `/api/ingest`） | 不需要：主流程有自己的上传 |
| 尺寸 tab（1:1 / 3:4 / detail） | ✅ | ✅ |
| 文字排布 / 整图外框 / 三个显隐开关 / AI 标识 | ✅ | ✅ |
| 加一句话 + 图层选中 + 单层样式（填充/字体/背景/字块边框/字号/圆角） | ✅ | ✅（同一个 `mountLayerStylePanel`） |
| 排版大小（信息区厚度 / 文字大小） | ✅ | ✅（2026-11-26 迁入） |
| 拖拽摆位 / 对比原图 / 下载 | ✅（下载单张 PNG） | ✅（对比原图 + 导出 ZIP） |
| 文案面板（商品名/产地/价格/副标题/卖点/角标全部可改） | ✅ 仅 lab | ❌ 刻意不搬：主页面这些字由第 2 步输入 + AI 简报产出，副标题/卖点/角标属于 AI 文案，要改应回到第 2 步改需求重新出简报 |

结论：**除「选图/上传」和「文案面板」这两项 lab 专用能力外，其余已全部回到主页面**。lab 保留做排版调试用（不烧生图 token）。

---

### 5.6 简报提示词与文字规则

`assets/prompts/brief.json` —— 设计简报的 system prompt、规则列表、输出格式、词表、prompt 片段全在这里，**改完下一次请求生效，不用重启**（`loadBriefSpec()` 每次重读）。

| 键 | 作用 |
| --- | --- |
| `systemPrompt` | 模型的 system 消息 |
| `rules[]` | 逐条规则，`{blockWords}` 会自动替换成词表 |
| `outputShape` | 要求模型输出的 JSON 形状 |
| `blockWords` | 极限词，**永不进像素**（命中就换词） |
| `forceOverlayWords` | 功效/医疗词，命中直接强制退回 `overlay` |
| `limits.sloganMax` / `sloganMaxWithFact` | 画面文字长度上限（普通 / 带价格规格） |
| `prompt.fidelity` | 保真约束（`{scene}` `{personWords}` 占位） |
| `prompt.fidelityGuard` | 模型 prompt 缺保真约束时**追加**的句子（不替换原 prompt） |
| `prompt.inImage` / `inImageWithFact` | 写字的两种说法（`{text}` `{count}` 占位，含数字走后者） |
| `prompt.overlay` | 不出字的说法 |
| `prompt.poster` | 海报主模板（`{scene} {layoutBody} {title} {originSpec} {price} {points} {badge}` 占位），服务端拼装，模型不自由发挥 |
| `prompt.posterLayout` | 三种版式：`bottom`（商品占上 62%、下方 38% 信息区）/ `right`（商品左 66%、右 34% 竖栏）/ `left`（镜像） |
| `posterLayoutWeights` | 随机权重，默认 `bottom .5 / right .25 / left .25`；需求里写了左/右/下则按需求 |
| `prompt.negative.poster` | 海报专用负面词（文字遮挡商品、错别字、水印…），`jobs.mjs` 对 poster slot 优先用它 |
| `prompt.negative.overlay` / `.inImage` | 两种模式的默认负面词 |

文件缺失或 JSON 写坏 → 退回 `src/assets/briefprompts.mjs` 里的 `DEFAULTS`，页面照常工作。

---

### 5.7 页面文案与输入提示

`assets/prompts/ui.json` —— **HTML 上所有固定文案 + 输入框提示**都在这里，改完保存 → 刷新页面即生效（`loadUI()` 每次请求重读，通过 `/api/ai/config` 的 `ui` 下发）。

```json
{
  "text": { "step2.next": "下一步：让 AI 看懂我的需求", "mode.auto": "让 AI 自己定" },
  "placeholders": { "slogan": "现摘现发", "price": "如：{price}" }
}
```

**`text` 段怎么用**：`web/studio.html` 里每个可见文案元素都带 `data-t="key"`，boot 时 `applyUIText()` 统一覆盖：

```html
<h2 data-t="step2.title">用一句话说清你想怎么用</h2>
<button id="btn-brief" data-t="step2.next">下一步：让 AI 看懂我的需求</button>
<button id="btn-more-chips" data-t="chips.more" data-t-title="chips.moreTitle">换一批 ↻</button>
```

- 元素里保留原文当**兜底**：JSON 缺这个 key 或写坏，页面照常显示 HTML 原文（不会白）；
- `data-t-title="key"` 用于 `title` 悬停提示；
- 带 child 元素的地方（如模式按钮的 `<span>`+`<small>`）各自挂 `data-t`，不要挂在父节点上（`textContent` 会吃掉子节点）；
- 动态文案（随状态变）走 `uiText(key, 兜底, vars)`：`hint.textBlock.auto/inImage/overlay`、`hint.brief.done`（`{mode}`）、`hint.export.poster/plain`、`hint.result.used/cached`、`hint.export.done.*`；
- **JS 生成的内容也接了同一份 JSON**：尺寸按钮 `size.1of1 / size.3of4 / size.detail`（+ `.hint`）、全部 toast（`toast.*`）、`status.exported`。加新文案先加到 `text` 段，再在 JS 里 `uiText('key', '兜底')`；
- `app.pageTitle` 会写进 `document.title`。

**key 一览**（114 个）：`app.*` `badge.*` `status.*` `state.*` `step1..4.*` `field.*` `chips.*` `textblock.*` `mode.*` `size.*` `poster.*` `posterBlock.*` `prompt.*` `result.*` `intent.*` `decor.*` `hint.*` `toast.*` `footNote`。要看全部 key 直接翻 `ui.json` 的 `text` 段。

**`placeholders` 段**：`{title}` / `{origin}` / `{price}` / `{spec}` / `{points}` 会被替换成商品档案或识别结果的对应值；不带占位符就是纯固定文案。`web/studio.html` 里已经没有任何 `placeholder=` 属性，全部由 `ph(key, vars)` 驱动。想让某个框没有提示，把对应 key 写成 `""`。

**`progress` 段（假进度弹窗）**：`{ upload: { title, expectedMs, steps[], hint, done }, brief: { title, expectedMs, steps[], done }, image: { title, expectedMsPerImage, steps[], hint, slowHint, done } }`。只影响进度条爬升速度与文案，不代表真实进度；`expectedMsPerImage × 本次张数` 决定 image 阶段的时长；`done` 是补满那一下的文案。改完刷新页面即生效。`uiconfig.mjs` 的 `DEFAULTS.progress` 是兜底。

---

## 6. 生图 provider

接口契约（`server/ai/providers/index.mjs`）：

```js
{
  id: 'mock' | 'openai',
  label: '本地演示' | 'OpenAI 兼容',
  model: '...',
  configured: boolean,
  generate({ prompt, negativePrompt, size, n, image, seed, textMode, slogan }) ->
    Promise<{ images: [{ buffer, mime, seed }], raw }>
}
```

`openai.mjs` 的通用格式：

- `POST {base}/images/generations` JSON：`model / prompt / n / size / response_format / image（data URL）`；
- 带参考图报 400/422 时自动回退 `POST {base}/images/edits` multipart；
- 返回解析 `data[].b64_json` 或 `data[].url`；
- `IMAGEGEN_API_MODE=edits` 可强制走 multipart；
- 兼容 `response_format` 不认识的情况会重试一次；
- 支持 `IMAGEGEN_EXTRA_JSON` 透传 `watermark` / `sequential_image_generation` 等 provider 参数。

加新 provider：

1. 在 `providers/` 新建模块，导出 `createXxxProvider()`；
2. 实现上面的 `generate()`；
3. `index.mjs` 里按 `IMAGEGEN_PROVIDER` 注册；
4. 不要改 `jobs.mjs` / 前端。

`mock.mjs` 用 satori 生成 4 个不同色系的“场景底图”，只验证链路，不代表真实质量。

### 6.1 火山方舟 Seedream（`volcengine.mjs`）

上游：`POST https://ark.cn-beijing.volces.com/api/v3/images/generations`，`Authorization: Bearer $ARK_API_KEY`，模型 `doubao-seedream-5-5-261028`。

和 OpenAI 版的差异（这就是单独写一个 provider 的原因）：

| 项 | 方舟做法 | 代码落点 |
| --- | --- | --- |
| 尺寸 | `size: "2K"`（或 `宽x高`，总像素 921600–4624220、宽高比 1/16–16） | `pickSize()` 会自动把不达标的 `800x800` 之类换成 `2K` |
| 参考图 | 同一个 `image` 字段，URL 或 data URL | `fileToDataUrl()` 复用，写入 `body.image` |
| 多图 | `sequential_image_generation` + `max_images`，不是 `n` | `IMAGEGEN_ARK_MULTI=true` 才开；默认只要一张 |
| 返回 | 默认 `url`，需要自己下载 | provider 内 `download()` |
| 负面词 | 没有独立字段 | 拼成「避免出现：…」追加到 prompt |
| 其它 | `output_format` / `watermark` / `seed` | `IMAGEGEN_ARK_FORMAT` / `IMAGEGEN_WATERMARK` |

`IMAGEGEN_PROVIDER=auto` 时，base 里含 `volces.com` 会自动选它。

**离线自测**：`node scripts/mock-ark.mjs`（9912）会记录最近一次请求到 `out/_ark_last_request.json`，用来核对 model / size / response_format / 是否带参考图。

---

## 7. 媒体与抠图

`server/media.mjs`：

- `ingest()`：EXIF、1600 长边、透明底保留；
- `cutout()`：`cfg.matting.provider` 调度；
- `inspect()`：三档质检。

本仓库**没有** `assets/models/*.onnx`，也没有装 `onnxruntime-node`，所以 `modelAvailable()` 为 false，实际走 flood。要启用 BiRefNet：

```bash
# 1. 放模型（>1MB）
#    assets/models/birefnet.onnx
# 2. 装依赖
npm i onnxruntime-node
# 3. 配 .env
MATTING_PROVIDER=auto   # 或 birefnet
```

---

## 8. 合规与文案

- `compliance.mjs` 用 AC 自动机，词库在 `lexicon.json`；
- `brief.mjs` 对 slogan / title / subtitle / points / badge 逐条 `check()`，高风险命中用 `suggested` 或回退；
- `copywriter.mjs` 的 `BANK` 是 L3 规则兜底，`MODEL_*` 不可用时使用；
- `suggest.mjs` 的 `parseDemand()` 把需求映射成 `premium/fresh/gift` 三种风格，用于 scene 和默认文案；
- **极限词、功效词**绝不写进 `imagePrompt`，也不让生图模型画；价格/规格/产地/认证在 `in_image` 下允许进图（用户选择），`overlay` 下仍只由模板叠。

---

## 9. 前端

`web/studio.js`，无框架，负责：

- 拉 `/api/ai/config` 初始化；
- 上传 `/api/ingest`；
- 调 `/api/ai/brief`，渲染 intent card（模式/置信度/理由/clarify），用户可改模式重新出简报；
- 调 `/api/ai/generate` + 轮询 `/api/ai/jobs/:id`；
- 选候选 → 设置 `draft.aiImage`；
- `overlay` 模式自动加一条 slogan 文字层，可拖动；
- 调 `/api/ai/preview` 刷新预览；
- 导出 `/api/ai/export`。

### 9.1 页面结构：单列纵向四步（面向农户）

页面是**从上到下的单列流程**，不是三栏工作台。理由：目标用户是受教育程度不高的农户，横向三栏会让人不知道下一步点哪。

```
第1步 把产品照片传上来   #step-1  dropzone + 已上传缩略（**质检块已移除**）
第2步 用一句话说清怎么用 #step-2  需求（右侧「推荐组合」#btn-recombo）/ 快捷词 / 图上要写的字（一块：宣传语+商品名+产地+价格）
                             / 模式 / 可选「顺便做一张商品海报」#poster-toggle → #poster-panel（勾选才出现）
第3步 让 AI 出图         #step-3  一行意图提示 + 提示词（折叠）+ 生成 + 结果 + 两个按钮
                             + 可选海报预览 #poster-block / #poster-preview
第4步 下载               #step-4  一句提示 + 大下载按钮（含海报时按钮变「下载商品图和海报」）
```

海报**不再有字段面板**：`#poster-panel`（`#p-name / #p-origin / #p-spec / #p-price / #p-points` + 「识别并填入」）在页面上永久隐藏，旧的 `recognizeProduct` / `mergePosterCopy` / `renderPosterFields` 函数保留但不再被调用（页面已切断）。现在勾选 `#poster-toggle` 只做一件事：把 `poster` 加进本次生成的尺寸，由图像模型按 `brief.posterPrompt` 出一张竖版海报。

**第 2 步的「图上要写的字」是**一块**（`.text-block`），用户只填一次，不关心进不进像素**：

| 字段 | id | 实际去处 |
| --- | --- | --- |
| 一句宣传语 | `#slogan` | `in_image` 时进像素；`overlay` 时模板叠 |
| 商品名 / 产地 / 价格 | `#f-title / #f-origin / #f-price` | `in_image` 时**也进像素**（随 `texts` 提交给 brief）；`overlay` 时模板排版 |
| 海报上的字 | `#p-name / #p-origin / #p-spec / #p-price / #p-points` | 只排在海报上 |

`.text-block` 顶部的小字 `#text-block-hint` 会随模式变：`auto`「宣传语、商品名、产地、价格可能由 AI 画进画面，其余由模板排」/ `in_image`「这些字由 AI 直接画进画面（含商品名、产地、价格），模板不再重复」/ `overlay`「全部由模板排在图上，改价格随时能改」。出完简报后按 `brief.textMode` 再刷新一次。**不要再拆成两个区块**（用户不在乎像素边界，拆开反而误解）。

**进像素就去重**：brief 返回的 `imageKeys` 里出现的字段（`title/originLabel/price`），前端会立刻从 `draft.copy` 清成 `''`，让模板不再重复画一遍。`imageTexts` 只是给人看的清单。

**输入框一律不预填，留空就是留空**：`#slogan / #f-title / #f-origin / #f-price` 初始 `value=''`，`state.draft.copy` 里对应键显式置 `''`。`resolve.js` 的 `applyDraft()` 用 **`hasOwnProperty`** 判断——传了键（哪怕空串）就以传入为准，**不回落商品档案**；没传这个键才用档案默认值（兼容 `/api/ai/preview` 直接调用）。所以「清空 = 图上不显示」，不要改回 `??` 兜底。

- 用户输入 → 直接写 `draft.copy[key]`（空串照写）；
- 出简报后**只**把 `subtitle / points / badge` 换成 brief 的，`title / originLabel / price` 保持空，brief 的值只进 `placeholder`（`如：X`）当提示；
- `#slogan` 留空 = 沿用 `brief.slogan`（服务端语义）；placeholder 用 `ph('slogan')` 的**通用**宣传语，不显示 brief 里带商品名/价格的那句。

海报字段同样处理：`state.posterCopy` 初始全空，`renderPosterFields(fill=false)` 只设 placeholder（取 `state.recognition` / `brief.copy`）；勾选海报时自动识别但**不填**，点 `#btn-recognize`（「识别并填入」）才 `fill=true` 写入。

**「识别并填入」的完整行为**（别改成勾选就填，用户要能先看识别结果再决定）：

1. 勾选 `#poster-toggle` → 调 `recognizeProduct({ fill: false })`，只把结果放进 `state.recognition`，字段保持空、只更新 placeholder，状态行写「识别到「X」（来源）· 点「识别并填入」可一键填上」；
2. 没上传图片 → 按钮 `disabled`，状态行「先上传照片才能识别」；
3. 点按钮 → `recognizeProduct({ fill: true })`：`mergePosterCopy()` 写入 `state.posterCopy` → `renderPosterFields(true)` 填 value → `flashPosterFields()` 让五个框闪一下（否则灰字变黑几乎看不出来）→ toast「已填入 N 项商品信息，可以再改」→ 状态行「已填入 N 项 · 来源」；
4. 来源分两种：`source.vision`（视觉模型 + 置信度）和 `source.profile`（商品档案兜底，未配 `VISION_*`）——**必须如实显示**，不能把兜底说成模型识别。

调试钩子：`window.__studio` 暴露了 `state`，CDP 脚本可以直接断言 `__studio.draft.copy`。

**页面上只有 4 个步骤**。装饰不是一步，而是第 3 步结果图下面的一个按钮（`#btn-open-decor`），点开才是 `<dialog id="decor-modal">`。

**三个刻意的取舍**：

1. **没有候选图选择**：生图返回的第一张直接进 `draft.aiImage`，页面只显示这一张（`#result-block` / `#ai-result`）+「重新生成一版」。
2. **装饰收进弹窗**：加字/边框/开关全在 `dialog` 里，默认不出现，不阻塞下载；原来独立的「装饰」步骤卡已删除。弹窗里现在有：加一句话（含图层选中与单层样式面板）、排版大小（信息区厚度 / 文字大小）、版式和边框（文字排布 / 整图外框 / 三个显隐开关 / AI 标识）。
3. **意图不再用卡片**：AI 判断结果压成一行 `#intent-mode`（"AI 会把「现摘现发」写进图里"），下面两个小按钮可改口，不再有独立卡片框。

**文案规范**：不出现「意图」「简报」「浮层模板」「置信度」这类词做标题；标题直接用动作。

**步骤状态**：`#state-1..4`，由 `updateStepState()` 维护「未开始 / 进行中 / 已完成」。`updateChecklist()` 现在只是它的别名。

**自动推进**：`scrollToStep(id)` 在上传成功→step-2、出简报→step-3 时调用。

**透明度**：第 3 步保留折叠的 `<details>` 展示 `brief.imagePrompt / negativePrompt`。

**假进度弹窗 `#progress-modal`**（2026-11-24 加）：

- **三处触发**：`upload()`（第 1 步照片处理，2026-11-27 加）→ 结束；`runBrief()` 开始 → 结束；`generate()` 提交后 → `pollJob()` 结束；
- 只用 `startProgress(mode, { total })` / `finishProgress(ok)`，进度按 `92*(1-e^(-t/T))` 封顶 92%；
- **收尾不是"啪"一下消失**：成功时 `progressTo100()` 用 rAF 缓动把当前进度补到 100%（剩余越多 500–900ms），**补满期间保持原来的步骤文案，补到 100% 才换成 `progress.<mode>.done`**（「照片处理好了」/「好了，看看效果」/「画好了」），避免出现"文案说好了、进度才 7%"的怪感（2026-11-27 改）；随后停掉转圈 → 停留 420ms → 加 `.is-leaving` 淡出+轻微上浮 280ms → 才 `hidden`；失败/超时仍立即收起（不假装完成）；
- **不显示张数**、**没有关闭按钮**、遮罩 `pointer-events: none`（只有卡片接收事件），所以不锁滚动、不挡切标签页；
- 300ms 内返回（缓存命中/参数错）不弹，避免闪一下；**上传例外**：`startProgress('upload', { immediate: true })` 立即弹出——上传没有缓存，本地抠图几十毫秒就结束，等 300ms 会永远看不到反馈；文案与秒数在 `ui.json` 的 `progress` 段。

### 9.2 交互细节

拖拽是 P0：只改 `textLayers[i].x/y`，松手后服务端重排；不支持缩放/旋转/图层顺序。

CSS 里 `[hidden] { display: none !important; }` 是必需的：`#intent-card` 等元素用 `hidden` 属性控制显隐，而卡片类有 `display:flex`，不加这条会被覆盖成"始终显示"。

任何 API 字段变更，必须同步改 `studio.js` 的 `state.draft` / 请求体 / 渲染逻辑，并更新本文件。

---

## 10. 测试与验收

### 自动

```bash
npm run smoke
```

预期：

```
health: ai-studio templates= 2 poster= 1 ai= mock mock= true
ingest: data/uploads/cut-... 1000x1000 cutout= true
recognize: 烟台栖霞红富士 source= profile
brief: L0 in_image overlay-bottom-01 slogan= 现摘现发
job: done images= 4 cached= false
preview: .../out/smoke-preview.png
poster preview: .../out/smoke-poster.png
manifest: 6 files, poster= true ai= mock labeled= explicit+implicit
```

### 浏览器

打开 `http://127.0.0.1:8790/`，按页面 1–4 步走：

1. 上传 JPG/PNG，第 1 步变「已完成」，只显示缩略图和「抠图成功/保留原图」（质检块已按需求从页面移除，API 仍返回 `level/metrics/hints`）；
2. 输入“把「现摘现发」写上”，第 3 步会出现一行「AI 会把「现摘现发」写进图里」；
3. 点「开始生成商品图」，出图后自动采用，第 3 步变「已完成」；
4. 想改字/换边框就点结果图下面的「加字 / 换边框」弹窗；不想改就回第 4 步「下载」。导出后检查 `manifest.json` 和右下角 AI 标识。
5. 在第 2 步勾选「顺便做一张商品海报」：看识别结果 / 字段是否可改 → 出图后第 3 步出现海报预览 → 第 4 步按钮变「下载商品图和海报」→ 导出 ZIP 里检查 `*_AI_海报_900x1200.png` 和 `manifest.poster`。

### 手工接口

```bash
curl http://127.0.0.1:8790/api/health
curl -X POST http://127.0.0.1:8790/api/ai/brief \
  -H "Content-Type: application/json" \
  -d "{\"demand\":\"苹果，放到餐厅里，把「现摘现发」写上\",\"mode\":\"auto\",\"source\":\"data/products/apple.jpg\"}"
```

### 自动走一遍页面（CDP）

`scripts/ui-drive.mjs` 用 CDP 驱动真实浏览器跑完整流程并截图，用于验证「步骤状态 / 自动滚动 / 候选选择」这些 DOM 行为：

```bash
# 1. 起一个带调试端口的 headless chrome
chrome --headless=new --remote-debugging-port=9222 \
  --user-data-dir=out/chrome-profile about:blank
# 2. 另开终端
node scripts/ui-drive.mjs
# → 依次输出 upload=已完成 / brief=AI 写「…」进图 / result=已出图 / modal=true，并落 out/ui-flow.png
```

---

## 11. 已知限制 / TODO

- **示例档案只有一个**：`server/http.mjs` 读 `data/products/example.json`（找不到才回退旧的 `apple.json`，再没有就用空档案，服务不会因为缺文件起不来）。它**不是这单货**：用户在第 2 步填的商品名/产地/价格优先（`effectiveProduct` / `applyUserCopy`），需求里提到的品类也优先于档案；导出文件名同样跟商品名走。
- **无鉴权**：本地工具，不要直接暴露公网；上线要加 token / 限流。
- **单机内存队列**：重启会丢 queued/running 任务；生产换 Redis/BullMQ。
- **无 OCR/水印自动检测**：`in_image` 的错字/多余文字目前靠人工选图；后续可接 VLM/OCR。
- **拖拽只支持移动**：缩放、旋转、图层顺序、撤销重做未做。
- **尺寸在生成前决定**：页面第 3 步勾选尺寸后才点生成，服务端只按勾选尺寸出图（每个尺寸一次调用）；改尺寸要重新生成，已生成的图不会复用。
- **AI 可见标识默认关**：`draft.aiLabel` 默认 false，成品图右下角不再有「AI 生成」角标；溯源信息仍在 manifest（`EXPORT_META=1` 才打包）。**合规风险**：GB 45438-2025 要求显式标识，正式上架前需确认平台/法规要求，必要时把 `aiLabel` 打开。
- **BiRefNet 未启用**：模型和 `onnxruntime-node` 未带；需要时按第 7 节启用。
- **mock 不代表质量**：真实出图要用自己的实拍图跑 20 张盲评。
- **真实付费生图 API 未实测**：OpenAI 适配器用本地假 OpenAI 服务验证过；方舟适配器用 `scripts/mock-ark.mjs` 验证了请求体（model/size/response_format/参考图），**但没有用真 key 跑过真实出图**。填 key 后先跑 10–20 张看成本与质量。
- **海报默认 AI 生成**：勾海报 = 尺寸数 +1 次出图，多一份成本；文字进像素后不能改字改价。旧模板版式 `poster-vertical-01` 仅作兜底保留。
- **海报与商品图同一套文字规则**：`blockWords / forceOverlayWords / 合规闸门 / 保真约束` 全部复用；海报提示词模板在 `assets/prompts/brief.json` 的 `prompt.poster`。
- **视觉识别可选**：`VISION_*` 没配或调用失败时走档案兜底，页面会明说「商品档案兜底」，字段可手改；不要把它伪装成视觉模型结果。
- **日限额已按「张」计（2026-11-27 修完）**：`dailyCount()` 只统计 `status: "done"` 的任务并按 `images.length` 累加；被额度拒绝的任务**不落 meta**，重试不会再自我累加。`/api/ai/config` 的 `limits` 变成 `{ n, maxPerDay, usedToday }`，页面第 3 步「接口」行会显示「今日已用 X / Y 张」。旧版本的失败残留（`status: failed` 且 error 含「额度已用完」）still 在 `data/ai/jobs` 里，但已不参与计数，可留可删。
- **`SIZES` 多了 `poster`**：`/api/ai/config` 的 `sizes` 已过滤掉 poster；海报预览必须显式传 `size:'poster'` + `templateId:'poster-vertical-01'`。

---

## 12. 故障排查

| 现象 | 原因 / 处理 |
| --- | --- |
| `文案模型没有返回合法 JSON` | 思考型模型 `content` 为空，`llm.mjs` 已回退 `reasoning_content`；仍失败就是 maxTokens 不够或模型不支持 JSON 模式，会走 L3 兜底 |
| 生图 401/403 | key 错、过期、base 不对；方舟 key 是控制台创建的 API Key，不是模型 Endpoint ID |
| 生图 404 | `IMAGEGEN_BASE_URL` 少了版本号，或 provider 路径不是 `/images/*`；方舟必须是 `https://ark.cn-beijing.volces.com/api/v3` |
| 方舟报 `size` 不合法 | Seedream 5.5 的总像素必须 ≥921600、宽高比 1/16~16。用 `IMAGEGEN_SIZE=2K`，或显式 `1440x1440` 这类；`pickSize()` 只做兜底替换，不保证你写的值能过 |
| 方舟报 `model` 不存在 | 模型 ID 不是名字：`doubao-seedream-5-5-261028`；且需要先在方舟控制台开通该模型 |
| 带参考图 400 | 自动回退 `/images/edits`；仍失败就设 `IMAGEGEN_API_MODE=edits`，或检查 provider 是否支持参考图 |
| 页面一直「演示模式」 | 没有 `IMAGEGEN_BASE_URL/API_KEY`，或 `IMAGEGEN_PROVIDER=mock` |
| 识别一直是「商品档案兜底」 | 没配 `VISION_*`，或视觉模型调用失败；字段可以直接改，不影响出海报 |
| 视觉识别 400 | 该端点不支持 `image_url` 或 `response_format`；`llm.mjs` 会去掉 `response_format` 重试，仍失败就回退档案 |
| 海报里出现「现摘现发」大字 | 说明拿错底图或用了旧版 `posterDraft`；海报必须 `image = draft.source`、`aiImage = null`、`aiLabel = false` |
| 海报商品图片是白底方块 | `draft.image` 没设成 `draft.source`，回退到了产品档案图；检查 `posterDraft()` / `buildAIExport` 的 posterDraft |
| 字体方框 | `assets/fonts` 缺 `Deng.ttf/Dengb.ttf`，或 `.env` 的 `FONT_*` 不对 |
| 端口占用 | 改 `.env` 的 `PORT`；或先停掉旧进程 |
| 想重新生成同一张 | 删除 `data/ai/cache/<hash>/`，或改 prompt/seed |
| 生图报「今日额度不够了」 | 现在按张数算：`已用 X / 上限 Y 张`，X 只含成功出图的张数（`status:done`），失败与被拒任务不计。先看 `/api/ai/config` 的 `limits.usedToday` 与 `maxPerDay`；排查用 `node scripts/check-quota.mjs`。想继续生成就调高 `.env` 的 `IMAGEGEN_MAX_PER_DAY` 并**重启**（`.env` 只在进程启动时读）。2026-11-27 之前的版本有「失败任务也计数」的自锁 bug，已修 |
| ZIP 里的中文名 | `makeZip` 已写 UTF-8 标记；Windows 资源管理器正常，命令行 `tar` 显示乱码属正常 |

---

## 13. 交接 checklist

接手后按顺序做：

1. 读本文件 + `README.md`；
2. `npm install && npm start`，打开 8790；
3. `npm run smoke`，确认 health/ingest/brief/job/preview/manifest 全绿；
4. 改代码前确认不会碰 `../app`；
5. 改 API/`draft` 字段时同步 `web/studio.js` 和本文件；
6. 不要提交 `.env`、`data/uploads`、`data/ai`、`out`；
7. 新增模板/样式/素材优先改 JSON，不要先改 `resolve.js`；
8. 任何“让生图模型写字/画价格”的需求，先回到第 1 节的文字边界讨论。

---

*版本：v0.1 · 2026-11-23 · 独立项目，旧 `../app` 不作为依赖。*
