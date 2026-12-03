FROM node:22-bookworm

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/src ./src

# El servidor corre como usuario sin privilegios, no como root.
RUN useradd -m -u 10001 musics \
  && mkdir -p /data /music \
  && chown -R musics:musics /app/server /data /music
USER musics

ENV PORT=3000 DATA_DIR=/data MUSIC_DIR=/music
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/index.js"]
