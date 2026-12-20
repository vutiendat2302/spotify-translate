SHELL := /usr/bin/env bash
.SHELLFLAGS := -euo pipefail -c
.DEFAULT_GOAL := help

VERSION := $(shell cat VERSION 2>/dev/null || echo "0.0.0")
COMPOSE_FILE := infra/compose.yaml
ENV_FILE := .env
SPICETIFY_BIN := $(shell command -v spicetify 2>/dev/null || echo "$$HOME/.spicetify/spicetify")

.PHONY: help doctor version init install \
	db-up db-down db-logs db-migrate db-revision db-dump db-restore db-reset \
	dev-api dev-web \
	build-web build-spicetify install-spicetify apply-spicetify \
	lint typecheck test check clean

##@ Chung
help: ## Hiển thị danh sách lệnh theo từng nhóm
	@awk 'BEGIN {FS = ":.*##"; printf "\n\033[1mSpotify Translate v$(VERSION)\033[0m — Danh sách lệnh Makefile\n"} \
		/^[a-zA-Z0-9_-]+:.*?##/ { printf "  \033[36m%-20s\033[0m %s\n", $$1, $$2 } \
		/^##@/ { printf "\n\033[1;33m%s\033[0m\n", substr($$0, 5) } ' $(MAKEFILE_LIST)
	@echo ""

doctor: ## Kiểm tra công cụ (node, npm, python3, uv, docker, spicetify) và file .env
	@echo "=== Spotify Translate Doctor (v$(VERSION)) ==="
	@printf "Node:      "; node -v 2>/dev/null || echo "MISSING"
	@printf "npm:       "; npm -v 2>/dev/null || echo "MISSING"
	@printf "Python:    "; python3 --version 2>/dev/null || echo "MISSING"
	@printf "uv:        "; uv --version 2>/dev/null || echo "MISSING"
	@printf "Docker:    "; docker --version 2>/dev/null || echo "MISSING"
	@printf "Compose:   "; docker compose version 2>/dev/null || echo "MISSING"
	@printf "Spicetify: "; $(SPICETIFY_BIN) --version 2>/dev/null || echo "MISSING"
	@if [ -f "$(ENV_FILE)" ]; then echo ".env:      OK"; else echo ".env:      MISSING (chạy 'make init')"; fi

version: ## In phiên bản hiện tại từ VERSION, package.json và pyproject.toml
	@echo "VERSION:        $(VERSION)"
	@printf "package.json:   "; node -p "require('./package.json').version"
	@printf "pyproject.toml: "; grep -m1 '^version' pyproject.toml | cut -d'"' -f2
	@printf "backend:        "; grep -m1 '^version' backend/pyproject.toml | cut -d'"' -f2
	@printf "ai:             "; grep -m1 '^version' ai/pyproject.toml | cut -d'"' -f2
	@printf "db:             "; grep -m1 '^version' db/pyproject.toml | cut -d'"' -f2

##@ Khởi tạo & Cài đặt
init: ## Tạo file .env từ .env.example (nếu chưa có) và cài toàn bộ dependencies
	@if [ ! -f "$(ENV_FILE)" ]; then cp .env.example "$(ENV_FILE)" && echo "Đã tạo .env từ .env.example"; else echo ".env đã tồn tại — giữ nguyên"; fi
	@if [ ! -f "apps/web/.env.local" ]; then cp apps/web/.env.example apps/web/.env.local && echo "Đã tạo apps/web/.env.local"; else echo "apps/web/.env.local đã tồn tại — giữ nguyên"; fi
	@$(MAKE) install

install: ## Cài dependencies cho JS/TS workspaces (npm) và Python workspace (uv)
	@echo ">>> Cài đặt JS/TS workspaces (npm install)..."
	npm install
	@echo ">>> Cài đặt Python workspace: backend, ai, db (uv sync)..."
	uv sync

##@ Database (MySQL 8.4 + Alembic trong db/)
db-up: ## Khởi động MySQL 8.4 bằng Docker Compose và chờ healthy
	@if [ ! -f "$(ENV_FILE)" ]; then echo "Thiếu file .env — hãy chạy 'make init' trước"; exit 1; fi
	docker compose --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" up -d --wait

db-down: ## Dừng container MySQL (giữ nguyên volume dữ liệu)
	docker compose --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" down

db-logs: ## Xem log container MySQL
	docker compose --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" logs -f mysql

db-migrate: ## Áp dụng migration Alembic mới nhất lên MySQL (db/alembic)
	uv run --directory db alembic upgrade head

db-revision: ## Tạo file migration mới (ví dụ: make db-revision msg="add_index")
	@if [ -z "$${msg:-}" ]; then echo "Cách dùng: make db-revision msg=\"mo_ta_thay_doi\""; exit 1; fi
	uv run --directory db alembic revision --autogenerate -m "$$msg"

db-dump: ## Export toàn bộ MySQL (utf8mb4) ra db/dumps/spotify_translate_latest.sql
	@mkdir -p db/dumps
	@set -a && source "$(ENV_FILE)" && set +a && \
	docker exec "$${MYSQL_CONTAINER:-spotify-translate-mysql}" mysqldump \
		--default-character-set=utf8mb4 \
		--single-transaction --routines --triggers --hex-blob \
		-u"$$MYSQL_USER" -p"$$MYSQL_PASSWORD" "$$MYSQL_DATABASE" \
		> db/dumps/spotify_translate_latest.sql
	@ls -lh db/dumps/spotify_translate_latest.sql

db-restore: ## Nạp dữ liệu từ db/dumps/spotify_translate_latest.sql vào MySQL container
	@if [ ! -f "db/dumps/spotify_translate_latest.sql" ]; then echo "Không thấy db/dumps/spotify_translate_latest.sql"; exit 1; fi
	@set -a && source "$(ENV_FILE)" && set +a && \
	docker exec -i "$${MYSQL_CONTAINER:-spotify-translate-mysql}" mysql \
		--default-character-set=utf8mb4 \
		-u"$$MYSQL_USER" -p"$$MYSQL_PASSWORD" "$$MYSQL_DATABASE" \
		< db/dumps/spotify_translate_latest.sql
	@echo "Đã khôi phục dữ liệu từ db/dumps/spotify_translate_latest.sql"

db-reset: ## XÓA toàn bộ dữ liệu MySQL local và migrate lại từ đầu
	@read -r -p "CẢNH BÁO: Xóa toàn bộ volume mysql_data của spotify-translate? [y/N] " ans; \
	if [ "$$ans" = "y" ] || [ "$$ans" = "Y" ]; then \
		docker compose --env-file "$(ENV_FILE)" -f "$(COMPOSE_FILE)" down -v; \
		$(MAKE) db-up; \
		$(MAKE) db-migrate; \
	else \
		echo "Đã hủy."; \
	fi

##@ Phát triển (Dev Servers)
dev-api: ## Chạy Backend FastAPI (Uvicorn --reload) tại 127.0.0.1:4000
	uv run uvicorn spotify_translate_api.main:app --reload --host $${API_HOST:-127.0.0.1} --port $${API_PORT:-4000}

dev-web: ## Chạy Web Next.js dev server tại http://localhost:3000
	npm run dev:web

##@ Build & Spicetify
build-web: ## Build production Next.js (apps/web)
	npm run build:web

build-spicetify: ## Build Spicetify Custom App (esbuild -> apps/spicetify/dist)
	npm run build:spicetify

install-spicetify: build-spicetify ## Build và copy Extension vào ~/.config/spicetify/Extensions/spotify-translate.js
	npm run install:spicetify

apply-spicetify: install-spicetify ## Cài Extension, gỡ icon CustomApp cũ (giữ marketplace) và apply vào Spotify
	$(SPICETIFY_BIN) config custom_apps spotify-translate- || true
	$(SPICETIFY_BIN) config extensions spotify-translate.js
	$(SPICETIFY_BIN) apply

##@ Kiểm tra chất lượng (Lint, Typecheck, Test)
lint: ## Chạy ESLint (web) và Ruff (backend, ai, db)
	npm run lint:web
	uv run ruff check backend/src backend/tests ai/src ai/tests db/src db/alembic

typecheck: ## Kiểm tra kiểu TypeScript cho web, spicetify và romanization
	npm run typecheck:web
	npm run typecheck:spicetify
	npm run typecheck:romanization

test: ## Chạy unit test Python (backend + ai) và JS/TS (spicetify + romanization)
	uv run pytest
	npm run test:spicetify
	npm run test:romanization

check: lint typecheck test build-spicetify ## Chạy toàn bộ kiểm tra chất lượng trước khi commit

##@ Dọn dẹp
clean: ## Xóa thư mục build và cache tạm (.next, dist, __pycache__, .pytest_cache)
	rm -rf apps/web/.next apps/web/out apps/web/tsconfig.tsbuildinfo apps/spicetify/dist .pytest_cache .ruff_cache
	find backend ai db -type d \( -name "__pycache__" -o -name ".pytest_cache" -o -name ".ruff_cache" \) -prune -exec rm -rf {} +
