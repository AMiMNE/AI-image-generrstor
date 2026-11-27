# 农产品 AI 商品图工作台（独立项目）

> Agent 接手指南见 [AGENTS.md](AGENTS.md)；本文件面向人。

从 `../app` 拆出来的独立版本：不改旧项目的页面、路由和渲染代码，自带服务端、页面、模板、素材和依赖。

## 跑起来

```bash
cd D:\FarmSmartPlugin\ai-studio//我的本地
git clone https://github.com/AMiMNE/AI-image-generrstor.git
cd AI-image-generrstor
npm install
npm start
npm install
npm start
# http://127.0.0.1:8790
```

不配生图模型的 key 也能跑：会走本地 mock 底图，只验证链路，不产生费用。

### 字体与示例图（仓库不随附）

仓库**不包含** `assets/fonts/Deng.ttf` / `Dengb.ttf`，也不包含 `data/products/apple.jpg`：前者是微软/方正授权字体，许可证不允许再分发；后者是版权不明的示例图。

clone 后请自备**有权使用**的中文字体，放进 `assets/fonts/`，并在 `assets/fonts/index.json` 里登记；或者把 `.env` 的 `FONT_REGULAR` / `FONT_BOLD` 指向你的字体文件。示例图可以换成你自己的实拍图，放到 `data/products/apple.jpg` 即可（该文件默认被 `.gitignore` 忽略）。没有字体时服务能启动，但渲染会报字体缺失。

## 一条链路

```
上传原图 → 一般模型出设计简报（意图 + prompt + 文案）
        → 生图模型出图（参考图编辑，第一张自动采用）
        → 模板叠字 / 拖拽装饰
        → （可选）识别商品 → 实拍抠图 + 竖版海报
        → 导出 ZIP
```

## 页面：从上到下四步

目标用户是农户，所以页面是**单列纵向流程**，不是三栏工作台。每步只做一件事，右上角标「未开始 / 进行中 / 已完成」，做完自动滚到下一步。

| 步骤 | 用户看到的话 | 实际做什么 |
| --- | --- | --- |
| 1 | 把产品照片传上来 | 上传 + 抠图 + 质检 |
| 2 | 用一句话说清你想怎么用 | 收需求、快捷词、宣传语、模式选择；**可选「顺便做一张商品海报」** |
| 3 | 让 AI 出图 | 一行意图提示 + 折叠的提示词 + 生成；**出图即采用**，不满意点「重新生成一版」；开海报时多一张海报预览 |
| 4 | 下载 | 三个尺寸打包；开海报时按钮变「下载商品图和海报」 |

**装饰不是一步**：第 3 步结果图下面有「加字 / 换边框」，点开才弹出装饰面板（`<dialog>`），里面是画布 + 文字样式 + 拖动 + 边框 + 开关。不打开也能直接下载。

「想不想让 AI 把字写进图里」这件事，用户不用懂原理：他只要写一句话，一般模型判断后在第 3 步用大白话告诉他（"AI 写「现摘现发」进图"），并给一个一键改口的按钮。

## 可选：商品识别 + 海报

第 2 步勾选「顺便做一张商品海报」后：

1. 服务端调 `/api/ai/recognize`，有视觉模型就用视觉模型识别商品名/产地/规格/价格/卖点；
2. 没配视觉模型或识别失败，就用商品档案 + 需求里的水果名兜底，页面允许直接改；
3. 海报不是 AI 底图 + 文字，而是「实拍抠图 + 竖版模板排版」，所以不会继承 `in_image` 的宣传语，也不会重复 AI 标识；
4. 海报预览出现在第 3 步结果图下方；导出 ZIP 里会多一张 `apple_AI_海报_900x1200.png`。

视觉模型配置（可选）：

```bash
VISION_BASE_URL=https://dashscope.aliyuncs.com/compatible-mode/v1
VISION_API_KEY=sk-xxx
VISION_MODEL=qwen-vl-max
```

不配不影响使用，识别结果会标「商品档案兜底」。

## 两种模式

| 模式 | 文字在哪 | 适合 |
| --- | --- | --- |
| `overlay` | 生图只出无字底图，文字由模板渲染，可拖动 | 主图、上架图、需要改价 |
| `in_image` | 生图模型把 2–8 字短宣传语写进画面 | 详情页、营销图、概念图 |

一般模型输出 `textMode + confidence + reason + clarify`，页面会把判断摊开，可一键改；价格、规格、认证、极限词强制走 `overlay`。

## 接口

统一 `{ ok, data }` / `{ ok:false, error }`：

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/ai/config` | 产品、浮层模板、文字样式、素材、模型状态 |
| POST | `/api/ai/brief` | `{demand, mode, source, slogan}` → 设计简报 |
| POST | `/api/ai/recognize` | `{source, demand}` → 商品识别（视觉模型/档案兜底） |
| POST | `/api/ai/generate` | `{brief, source, textMode, n}` → `202 {id,status}` |
| GET | `/api/ai/jobs/:id` | 轮询任务 |
| POST | `/api/ai/preview` | `{templateId, size, draft}` → PNG |
| POST | `/api/ai/export` | 同参数 → ZIP；`?format=json` 只看 manifest |
| POST | `/api/ingest` | 原图上传 + 抠图 + 质检 |

## 生图模型：通用 OpenAI 兼容

```http
POST {IMAGEGEN_BASE_URL}/images/generations
Authorization: Bearer {IMAGEGEN_API_KEY}
Content-Type: application/json

{
  "model": "...", "prompt": "...", "n": 4,
  "size": "1024x1024", "response_format": "b64_json",
  "image": "data:image/png;base64,..."
}
```

不支持 `image` 字段的 provider 会自动回退 `POST /images/edits`（multipart）；返回按 `data[].b64_json` 或 `data[].url` 解析。

示例配置：

```bash
IMAGEGEN_PROVIDER=openai
IMAGEGEN_BASE_URL=https://ark.cn-beijing.volces.com/api/v3
IMAGEGEN_API_KEY=sk-xxx
IMAGEGEN_MODEL=doubao-seedream-5-5-261028
IMAGEGEN_API_MODE=auto
IMAGEGEN_MAX_PER_DAY=40
```

不配 `IMAGEGEN_*` 时自动走 mock；`/api/health` 和页面右上角会显示当前 provider。

## 目录

```
server/
  http.mjs          # 独立服务端，只跑 AI 工作台
  ai/               # 意图简报、商品识别、任务、导出、provider
  media.mjs         # 转码 + 抠图 + 质检
  compliance.mjs    # 合规词库
  copywriter.mjs    # 文案兜底
  suggest.mjs       # 需求→风格
src/
  solver/           # resolve + 断行
  renderer/         # satori → resvg
  templates/        # 两个 overlay 浮层模板 + 一个竖版海报模板
  assets/           # 素材授权闸门 + 文字样式
assets/
  fonts/ materials/ textstyles/
web/
  studio.html|js|css
data/
  products/ uploads/ ai/jobs/ ai/cache/
```

## 已知边界

- mock 只验证链路，不代表真实出图质量；接真实模型后建议用自有实拍跑 20 张盲评。
- 输出 OCR / 水印自动检测尚未接入，`in_image` 靠人工选图。
- 拖拽 P0 只支持移动，不支持缩放/旋转/图层顺序。
- 单机内存队列，重启会丢未完成任务；生产建议 Redis/BullMQ。
- 主图是否允许 AI 换背景/写字，按平台口径单独确认；AI 标识默认加在右下角并在 manifest 留痕。
- 海报目前是「实拍抠图 + 一个竖版模板」，不是 AI 场景图；视觉模型未配置时靠商品档案兜底，识别结果允许手改。
- 海报模板只有一个 `poster-vertical-01`；要更多版式，复制 `src/templates/poster-*.json` 即可，服务端启动时会自动加载。
