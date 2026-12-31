FROM nginx:stable-alpine
COPY index.html marca.svg practica.pdf /usr/share/nginx/html/
COPY admin/ /usr/share/nginx/html/admin/
COPY _astro/ /usr/share/nginx/html/_astro/
EXPOSE 80
