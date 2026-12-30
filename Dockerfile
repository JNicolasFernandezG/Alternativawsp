FROM node:24-alpine

RUN addgroup -S appgroup \
    && adduser -S -D -H -s /sbin/nologin -G appgroup appuser

WORKDIR /app

COPY index.html cola.html login.html styles.css ./
COPY js/ ./js/
COPY vendor/ ./vendor/
COPY server/ ./server/

RUN mkdir -p /data \
    && chown -R root:appgroup /app \
    && find /app -type d -exec chmod 750 {} + \
    && find /app -type f -exec chmod 640 {} + \
    && chown -R appuser:appgroup /data \
    && chmod 750 /data

USER appuser

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0 \
    DB_PATH=/data/alternativawsp.db

EXPOSE 8080

CMD ["node", "server/server.js"]
