FROM node:22-alpine
ENV NODE_ENV=production TZ=America/Argentina/Buenos_Aires DATA_DIR=/data PORT=3000
RUN apk add --no-cache tzdata
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.js ./
COPY public ./public
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
# Coolify no da por terminado el deploy hasta que esto responda
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "--no-warnings", "server.js"]
