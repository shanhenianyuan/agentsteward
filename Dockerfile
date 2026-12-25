FROM node:24.24.0-bookworm-slim AS build
RUN apt-get update && apt-get install -y git ca-certificates
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run check && npm test && npm run build

FROM node:24.24.0-bookworm-slim
RUN apt-get update && apt-get install -y git ca-certificates
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY --from=build /app/server ./server
COPY --from=build /app/dist ./dist
COPY --from=build /app/examples ./examples
RUN mkdir -p /app/.data && chown -R node:node /app
USER node
EXPOSE 4174
CMD ["npm", "start"]
