.PHONY: npm npx test build shell

# Node runs in the dev container, so developing needs only Docker on the host. foreman itself runs on the host, where it
# starts claude and gets its hooks, so the scripts that run it are refused here instead of starting it in the container.
DEV := docker compose run --rm dev
HOST_ONLY := start stop install-hooks doctor install-autostart uninstall-autostart
# The first install fills the node_modules volume.
DEPS := [ -d node_modules/node-pty ] || npm ci --no-audit --no-fund

npm:
	@set -- $(CMD); [ "$$1" = run ] && shift; \
	case " $(HOST_ONLY) " in *" $$1 "*) echo "npm $$1 runs foreman, which belongs on the host, not in the dev container (see README, Install and run)."; exit 1;; esac
	@$(DEV) sh -c '$(DEPS) >/dev/null && npm $(CMD)'

npx:
	@$(DEV) sh -c '$(DEPS) >/dev/null && npx $(CMD)'

test:
	@$(DEV) sh -c '$(DEPS) >/dev/null && npm test'

# The Linux release of the architecture Docker runs; the others are built by CI on their own platform.
build:
	@$(DEV) sh -c '$(DEPS) >/dev/null && npm run build'

shell:
	@$(DEV) bash
