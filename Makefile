.PHONY: install up down shell logs test build build-macos screenshots uninstall npm npx

# Node runs in the dev container, so developing needs only Docker on the host. foreman itself runs on the host, where it
# starts claude and gets its hooks: the npm scripts that run it are refused here instead of starting it in the container.
COMPOSE := docker compose
IN := $(COMPOSE) exec dev
HOST_ONLY := start stop open install-hooks doctor install-autostart uninstall-autostart

# The container, and the dependencies in its node_modules volume.
install:
	$(COMPOSE) build dev
	$(COMPOSE) up -d dev
	$(IN) npm ci --no-audit --no-fund

up:
	$(COMPOSE) up -d dev

down:
	$(COMPOSE) down

shell: up
	$(IN) bash

logs:
	$(COMPOSE) logs -f dev

test: up
	$(IN) npm test

# The Linux release of the architecture Docker runs, in dist/.
build: up
	$(IN) npm run build

# Both macOS releases, built on Linux as the release workflow does, in dist/.
build-macos: up
	$(IN) sh scripts/build-macos.sh

# The README's screenshots, from sample sessions of a made-up organization, in dist/shots: see scripts/screenshots.
screenshots: up
	docker build -q -t foreman-screenshots scripts/screenshots
	mkdir -p dist/shots
	docker run --rm -v "$(CURDIR)":/src:ro -v foreman-node-modules:/nm:ro -v "$(CURDIR)/scripts/screenshots":/ui:ro \
		-v "$(CURDIR)/dist/shots":/shots foreman-screenshots sh /ui/run.sh

# The container, its image and its volumes; dist/ stays.
uninstall:
	$(COMPOSE) down --rmi local --volumes

# For a shell function that sends npm and npx here: make npm CMD="run build".
npm: up
	@set -- $(CMD); [ "$$1" = run ] && shift; \
	case " $(HOST_ONLY) " in *" $$1 "*) echo "npm $$1 runs foreman, which belongs on the host, not in the dev container (see README, Install and run)."; exit 1;; esac
	$(IN) npm $(CMD)

npx: up
	$(IN) npx $(CMD)
