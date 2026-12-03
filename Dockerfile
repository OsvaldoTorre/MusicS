FROM node:22-bookworm

WORKDIR /app/server
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev

COPY server/src ./src

# ffmpeg y yt-dlp para "Descargar música" (POST /api/admin/download).
# Ambos existen en Debian bookworm (ffmpeg 7:5.1.9, yt-dlp 2023.03.04,
# verificado en packages.debian.org). Ojo: el yt-dlp de Debian es viejo y
# YouTube puede dejar de funcionar con él; ver README para actualizarlo.
# Van en /usr/bin, así que el servidor sigue corriendo como usuario no root.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg yt-dlp ca-certificates \
  && rm -rf /var/lib/apt/lists/*

# spotdl para "Descargar música" desde Spotify (POST /api/admin/download
# con tool=spotdl). Instalación oficial (https://spotdl.net y PyPI):
# `pip install spotdl`; requiere Python 3.11-3.15 (bookworm trae 3.11)
# y ffmpeg, que ya está arriba. Debian marca el pip del sistema como
# "externally managed", por eso hace falta --break-system-packages.
# El binario queda en /usr/local/bin, accesible para el usuario musics.
# Ojo: el build de Docker no se puede verificar en este entorno (no hay
# Docker instalado); si la imagen no levanta, ver README.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3-pip \
  && rm -rf /var/lib/apt/lists/* \
  && pip install --break-system-packages --no-cache-dir spotdl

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
