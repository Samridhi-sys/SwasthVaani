FROM node:20-alpine

WORKDIR /app

# The server has no npm dependencies, so there is nothing to install.
COPY package.json ./
COPY server ./server
COPY public ./public

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000

USER node
CMD ["node", "server/index.js"]
