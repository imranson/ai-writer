FROM node:22-bookworm
WORKDIR /app
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
COPY package*.json ./
RUN npm ci && npx playwright install --with-deps --only-shell chromium && apt-get update && apt-get install -y --no-install-recommends poppler-utils && rm -rf /var/lib/apt/lists/*
COPY . .
RUN npm run build && npm prune --omit=dev
ENV NODE_ENV=production
USER node
CMD ["node", "out/server/start.js"]
