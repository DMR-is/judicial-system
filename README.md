# Judicial system (Réttarvörslugátt)

DMR's judicial system. Started as a pruned copy of [island-is/island.is](https://github.com/island-is/island.is). This repo is now the source of truth; there is no upstream sync.

## DMR judicial system (dev)

Runs only the judicial system, on DMR's own AWS (ECS/Fargate) instead of island.is Kubernetes. Prod: [rettarvorslugatt.is](https://rettarvorslugatt.is), releases in `docs/release.md`.

| What                   | Where                                                                                                            |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Web                    | [judicial-system.rettarvorslugatt.dev.dmr-dev.cloud](https://judicial-system.rettarvorslugatt.dev.dmr-dev.cloud) |
| API                    | same host, `/api/*`                                                                                              |
| AWS                    | account profile `dmr-judev`, `eu-west-1`, ECS cluster `dev-dmr-judicial`                                         |
| Internal names         | `<service>.judicial-dmr.local:3333` (CloudMap)                                                                   |
| X-Road security server | `ss.xroad.dev.dmr-dev.cloud`                                                                                     |
| X-Road client          | `IS-DEV/GOV/10014/Judicial-Client`                                                                               |
| X-Road provider        | `IS-DEV/GOV/10014/Judicial-Protected` (`judicial-system-v2`, `judicial-system-mailbox-api`)                      |

Services (`apps/judicial-system/`):

| Service                          | Runs as                                       |
| -------------------------------- | --------------------------------------------- |
| `web`, `api`, `backend`          | ECS services behind the public ALB            |
| `xrd-api`, `digital-mailbox-api` | ECS services, reached through X-Road          |
| `message-handler`                | ECS service (SQS worker)                      |
| `scheduler`                      | Scheduled ECS task, `cron(0 2,9 * * ? *)` UTC |

Paths:

| Path                              | What                                                                  |
| --------------------------------- | --------------------------------------------------------------------- |
| `terraform/dev/`                  | Service Terraform (task defs, env, secrets)                           |
| `.github/workflows/ci.yml`        | Lint, test, build, Docker images, `terraform apply` on push to `main` |
| `.github/workflows/terraform.yml` | Terraform plan on PRs                                                 |
| `scripts/dmr/docker-build.sh`     | Shared Docker build for all services                                  |
| [`docs/`](docs/README.md)         | Docs index, incl. [release flow](docs/release.md)                     |
| `docs/dmr/`                       | Workplan, decisions, CI, X-Road, prod todo                            |

Network, ALB, database and X-Road security server live in the separate `DMR-is/infrastructure` repo (`judicial/` and `xroad/`).

## Local development

Needs Node `22` (see `package.json` `engines`), Yarn 4 (corepack), Docker, and Java (for OpenAPI codegen).

```bash
yarn install
yarn codegen
```

| Task             | Command                                                                                                            |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| Dev server       | `yarn start judicial-system-<app>`                                                                                 |
| Build            | `yarn build judicial-system-<app>`                                                                                 |
| Unit tests       | `yarn test judicial-system-<app>`                                                                                  |
| Lint             | `yarn nx affected -t lint --base=origin/main`                                                                      |
| Format           | `yarn nx format:write`                                                                                             |
| E2E (Playwright) | `yarn playwright test -c apps/system-e2e/src --project judicial-system`                                            |
| Local DB         | `docker compose` in `apps/judicial-system/backend`, then `yarn nx run judicial-system-backend:migrate` and `:seed` |

Apps: `apps/judicial-system/{web,api,backend,xrd-api,digital-mailbox-api,message-handler,scheduler}`.
Agent and code conventions: `apps/judicial-system/AGENTS.md`.
