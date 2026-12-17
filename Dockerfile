# Post als Container. Die Daten liegen im Volume /app/daten.
FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.mjs ./
COPY lib ./lib
COPY public ./public
ENV POST_HOST=0.0.0.0 PORT=8783 TZ=Europe/Berlin
VOLUME /app/daten
EXPOSE 8783
USER node
CMD ["node", "server.mjs"]
