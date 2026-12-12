FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY server.mjs parser.mjs index.html ./
COPY .env.example ./

ENV NODE_ENV=production
ENV PORT=5180
ENV HOST=0.0.0.0

EXPOSE 5180

CMD ["node", "server.mjs"]
