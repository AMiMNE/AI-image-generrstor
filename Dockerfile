FROM node:22-bookworm-slim

WORKDIR /app

# 原生模块（sharp / @resvg/resvg-js）需要 glibc；bookworm-slim 已满足
ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

# 云平台会注入 PORT；HOST 必须 0.0.0.0 才能被外部访问
ENV HOST=0.0.0.0
EXPOSE 8790

CMD ["node", "server/http.mjs"]
