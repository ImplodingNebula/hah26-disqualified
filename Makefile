# Run from Git Bash. Python on Windows is "py -3"; the API uses its own venv in api/.venv.
PY := api/.venv/Scripts/python

.DEFAULT_GOAL := help
.PHONY: help up down api web test validate eval

help: ## Show this list of commands
	@echo "Aftershock - run these from Git Bash, in the project root:"
	@echo ""
	@grep -E '^[a-zA-Z_-]+:.*## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*## "} {printf "  make %-10s %s\n", $$1, $$2}'
	@echo ""
	@echo "Model provider and API key are read from .env (copy .env.example to start)."

up: ## Build and start everything in Docker at http://localhost:8000
	docker compose up --build

down: ## Stop the Docker container
	docker compose down

api: ## Run the backend on its own at http://localhost:8000 (reloads on change)
	cd api && ../$(PY) -m uvicorn app.main:app --reload --port 8000

web: ## Run the frontend dev server at http://localhost:5173
	cd web && npm run dev

test: ## Run the backend tests
	cd api && ../$(PY) -m pytest -q

validate: ## Check every event and saved run in data/ against the format rules
	cd api && ../$(PY) -m app.validate ../data

eval: ## Measure the policy lookup against the policies each past event cites (offline)
	cd api && ../$(PY) -m app.eval_retrieval ../data
