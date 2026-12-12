# heirware.org: the landing page, served by nginx. Built by Dokploy from this folder.
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html favicon.svg favicon.ico apple-touch-icon.png /usr/share/nginx/html/
COPY assets /usr/share/nginx/html/assets
EXPOSE 80
