# SMART-TRACK: servidor de las funciones /api (para Easypanel)
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production TZ=America/Mexico_City
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --ignore-scripts --no-audit --no-fund && npm install express@4 --no-save --no-audit --no-fund
COPY api ./api
COPY servidor ./servidor
# api/cartera.js usa el lector de la cartera que vive en src/
COPY src/carteraVencidaParser.js ./src/carteraVencidaParser.js
EXPOSE 3000
CMD ["node", "servidor/server.mjs"]
