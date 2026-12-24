# The development container: Node and what node-pty needs to compile. foreman itself runs on the host.
FROM node:22-slim
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ git curl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
