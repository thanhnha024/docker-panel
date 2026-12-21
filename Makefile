GO ?= /usr/local/go/bin/go
BIN := bin/docker-panel
PREFIX_BIN := $(HOME)/.local/bin
UNIT_DIR := $(HOME)/.config/systemd/user
APP_DIR := $(HOME)/.local/share/applications
CONFIG_DIR := $(HOME)/.config/docker-panel

.PHONY: build test install uninstall

build:
	CGO_ENABLED=0 $(GO) build -trimpath -o $(BIN) .

test:
	$(GO) vet ./... && $(GO) test ./...
	@if command -v node >/dev/null 2>&1; then node --test web/tests/*.test.mjs; else echo 'node not found, skipping web tests'; fi

install: build
	mkdir -p $(PREFIX_BIN) $(UNIT_DIR) $(APP_DIR) $(CONFIG_DIR)
	install -m 0755 $(BIN) $(PREFIX_BIN)/docker-panel
	@if [ -f projects.local.json ] && [ ! -f $(CONFIG_DIR)/projects.json ]; then cp projects.local.json $(CONFIG_DIR)/projects.json; fi
	printf '%s\n' \
	  '[Unit]' \
	  'Description=Docker Panel' \
	  'After=default.target' \
	  '' \
	  '[Service]' \
	  'ExecStart=%h/.local/bin/docker-panel' \
	  'Restart=on-failure' \
	  'RestartSec=3' \
	  'Environment=DBUS_SESSION_BUS_ADDRESS=unix:path=%t/bus' \
	  'Environment=DISPLAY=:0' \
	  'Environment=DOCKER_CONTEXT=default' \
	  'Environment=PATH=%h/.local/bin:/usr/local/bin:/usr/bin:/bin' \
	  '' \
	  '[Install]' \
	  'WantedBy=default.target' > $(UNIT_DIR)/docker-panel.service
	printf '%s\n' \
	  '[Desktop Entry]' \
	  'Type=Application' \
	  'Name=Docker Panel' \
	  'Exec=xdg-open http://127.0.0.1:7575' \
	  'Icon=docker-panel' \
	  'Terminal=false' \
	  'Categories=System;' > $(APP_DIR)/docker-panel.desktop
	install -Dm644 web/favicon.svg $(HOME)/.local/share/icons/hicolor/scalable/apps/docker-panel.svg
	systemctl --user daemon-reload
	systemctl --user enable docker-panel
	systemctl --user restart docker-panel

uninstall:
	-systemctl --user disable --now docker-panel
	rm -f $(UNIT_DIR)/docker-panel.service $(APP_DIR)/docker-panel.desktop $(PREFIX_BIN)/docker-panel $(HOME)/.local/share/icons/hicolor/scalable/apps/docker-panel.svg
	systemctl --user daemon-reload
