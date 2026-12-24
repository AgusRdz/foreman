# The dev image plus a headless Chromium driven by Playwright, for the README's screenshots. Build the dev image first
# with make up; make screenshots builds this one.
FROM foreman-dev
WORKDIR /pw
RUN npm init -y >/dev/null && npm i playwright@1.49.1 --no-audit --no-fund && npx playwright install --with-deps chromium
WORKDIR /app
