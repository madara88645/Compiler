.PHONY: install dev dev-backend dev-web test test-backend test-web check-server check build clean

install:
	python -m pip install -e ".[dev,docs]"
	cd web && npm ci

dev-backend:
	ENV=development python -m uvicorn api.main:app --reload --port 8080

dev-web:
	cd web && npm run dev

dev:
	@echo "Starting backend (8080) + web (3000) in parallel..."
	$(MAKE) -j2 dev-backend dev-web

check-server:
	python -m scripts.check_server

check:
	python -m ruff check .
	cd web && npm run typecheck && npm run lint

test-backend:
	python -m pytest -q -m "not live"

test-web:
	cd web && npm test && npm run test:contracts

test: test-backend test-web

build:
	cd web && npm run build

clean:
	rm -rf __pycache__ .pytest_cache .ruff_cache .mypy_cache
	rm -rf web/.next web/node_modules/.cache
