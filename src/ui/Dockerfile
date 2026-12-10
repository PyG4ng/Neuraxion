# syntax=docker/dockerfile:1
# Image de l'interface (tâche I1) : construction avec Node, puis service par vite preview.
# vite preview relaie /api vers API_URL (vite.config.js) : dans Compose, http://backend:8000.
FROM node:24-alpine
WORKDIR /app
# L'utilisateur node (sans droits d'administration) doit pouvoir écrire dans /app :
# Vite y place un fichier temporaire en chargeant vite.config.js.
RUN chown node:node /app
USER node
# Dépendances d'abord : cette couche reste en cache tant que package-lock.json ne change pas.
COPY --chown=node:node package.json package-lock.json ./
RUN npm ci
COPY --chown=node:node . .
RUN npm run build
EXPOSE 4173
CMD ["node_modules/.bin/vite", "preview", "--host", "0.0.0.0", "--port", "4173", "--strictPort"]
