db\:up:
	docker compose up -d postgres

db\:down:
	docker compose down

db\:nuke:
	docker compose down -v

dev:
	pnpm dev

dev\:web:
	pnpm exec turbo run dev --filter=@briefavane/web

dev\:server:
	pnpm exec turbo run dev --filter=@briefavane/server

test:
	pnpm --filter @briefavane/server test

test\:coverage:
	pnpm --filter @briefavane/server test:coverage

test\:e2e:
	pnpm exec playwright test

test\:e2e-install:
	pnpm exec playwright install chromium

test\:all:
	make test && make test:e2e

clean:
	pnpm clean

clean\:all:
	pnpm clean:all
