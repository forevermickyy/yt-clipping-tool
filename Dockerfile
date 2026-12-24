FROM node:22-bookworm-slim AS build

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .

# Clerk's publishable key is public and Next.js embeds NEXT_PUBLIC values at build time.
ARG NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY
ENV NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY=${NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}

RUN npm run build

FROM node:22-bookworm-slim AS runtime

ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=10000 \
    PYTHON_EXECUTABLE=/opt/ytclip-venv/bin/python

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends python3 python3-venv ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && python3 -m venv /opt/ytclip-venv

COPY requirements-worker.txt ./
RUN /opt/ytclip-venv/bin/pip install --no-cache-dir -r requirements-worker.txt

COPY --from=build --chown=node:node /app/.next/standalone ./

USER node

EXPOSE 10000

CMD ["node", "server.js"]
