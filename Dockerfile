FROM node:22-slim

WORKDIR /app

# Install all dependencies (including vite and tsx needed for build and runtime)
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy project source files
COPY . .

# Build frontend into dist/
RUN npm run build

RUN mkdir -p /app/data && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3000

USER node
EXPOSE 3000

CMD ["npx", "tsx", "server.ts"]
