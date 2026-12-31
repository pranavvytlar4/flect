FROM node:22-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY tsconfig.json ./
COPY src ./src
COPY worker ./worker

CMD ["npx", "tsx", "worker/liveChatWorker.ts"]
