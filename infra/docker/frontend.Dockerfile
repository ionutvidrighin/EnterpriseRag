# Build context: repository root (see infra/docker-compose.yml)
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci
COPY shared shared
COPY frontend frontend
RUN npm run build -w @enterprise-rag/shared && npm run build -w @enterprise-rag/frontend

FROM nginx:1.29-alpine AS runtime
ENV BACKEND_HOST=backend BACKEND_PORT=8080
COPY infra/docker/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/frontend/dist /usr/share/nginx/html
EXPOSE 80
