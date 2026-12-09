FROM node:22-alpine

RUN addgroup -S appgroup \
    && adduser -S -D -H -s /sbin/nologin -G appgroup appuser

WORKDIR /app

COPY index.html login.html styles.css ./
COPY js/ ./js/
COPY vendor/ ./vendor/
COPY server/ ./server/

RUN chown -R root:appgroup /app \
    && find /app -type d -exec chmod 750 {} + \
    && find /app -type f -exec chmod 640 {} +

USER appuser

ENV NODE_ENV=production \
    PORT=8080 \
    HOST=0.0.0.0

EXPOSE 8080

CMD ["node", "server/server.js"]
