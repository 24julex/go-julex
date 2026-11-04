# ---------- Stage 1: build the Vite frontend ----------
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
# puppeteer (an unused dev dependency) would otherwise download a ~170 MB Chromium during the build
ENV PUPPETEER_SKIP_DOWNLOAD=1
RUN npm ci

COPY . .
# Inside Docker the frontend calls the backend via the nginx /api proxy
ENV VITE_API_BASE_URL=/api
RUN npm run build

# ---------- Stage 2: serve with nginx ----------
FROM nginx:1.27-alpine
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/templates/default.conf.template

EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
