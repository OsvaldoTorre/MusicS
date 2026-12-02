FROM node:22-bookworm

WORKDIR /app/server
COPY server/package.json ./
RUN npm install --omit=dev

COPY server/src ./src

ENV PORT=3000 DATA_DIR=/data MUSIC_DIR=/music
EXPOSE 3000

CMD ["node", "src/index.js"]
