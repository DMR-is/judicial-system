---
name: js-e2e
description: Run the judicial-system Playwright e2e suite locally against a production build and diagnose failures from the traces. Use when asked to run, rerun or debug the judicial-system e2e tests, or when a change touches apps/system-e2e/src/tests/judicial-system. Takes an optional spec path or filter as argument.
---

# Judicial-system e2e

The suite lives in `apps/system-e2e/src/tests/judicial-system` and is timed for a
production build of the web app. Against a dev server Next compiles every route on
first visit, which blows the 15s request waits and makes the suite look flaky.
The Playwright config handles the production build itself - your job is the
preconditions, the run, and reading the result honestly.

## 1. Preconditions

Check all of these before running. Fix what is fixable, report the rest.

- **Backend, api and database up**: `curl -s -o /dev/null -w '%{http_code}' http://localhost:3344/liveness`
  and the same on `:3333` both return 200, and `docker ps` lists `db_judicial_system`.
  If the database container is missing, tell the user - do not start it for
  them. A backend or api that is already running is used as it is, however
  it was started - never stop, restart or rebuild it. If one is down, build
  and start that one yourself, from a production build, from the repo root:

  1. Build what is missing:
     `yarn nx run-many -t build -c production --projects=judicial-system-backend,judicial-system-api`
     (name only the missing one if the other is up). It writes
     `dist/apps/judicial-system/<service>/main.cjs`, the build the deployed
     image is made from, and it type-checks. The backend build needs the
     generated court client: "Cannot find module '../../gen/fetch'" means
     `yarn nx run judicial-system-court-client:codegen/backend-client` has
     not been run in this checkout, and that generator needs a Java runtime.
  2. Start it with `node`, not `nx serve`, so nothing recompiles or restarts
     during the run:
     - backend: `NODE_ENV= AWS_PROFILE=dmr-judev node dist/apps/judicial-system/backend/main.cjs`
     - api: `NODE_ENV= node dist/apps/judicial-system/api/main.cjs`

  Leave `NODE_ENV` unset as shown: it is the build that is production, and
  with `NODE_ENV=production` the services drop their local defaults and
  require every variable to be set. `node` does not read a `.env` file the
  way `nx serve` does; if the checkout has one, pass it with
  `--env-file=<path>`.

  Inside Herdr run the build in a pane named `js-build` and each service in
  its own pane in the user's tab, named `js-backend` and `js-api`, with the
  `zsh -ic` wrapper; outside Herdr run each as a background command with its
  output going to a log file in your scratchpad. Wait for `/liveness` to
  return 200 with `curl --retry 90 --retry-delay 2 --retry-connrefused`; an
  already built service answers within seconds. Note which of the two you
  started: step 4 stops exactly those.

- **The database on 5432 is the local container**: `docker port db_judicial_system 5432/tcp`
  must report host port 5432. `sequelize.config.js` hardcodes `localhost:5432`
  for development, so whatever holds that port is what `db:migrate` and the
  seeders write to - an SSM tunnel to the dev database on that port would
  get the writes instead.
  Only one thing can bind the port, so the container publishing it is proof
  the local database is the target. If the command prints nothing or a
  different host port, stop and tell the user; never run `db:migrate` or
  `:seed` on a guess.
- **The backend has AWS credentials**: it signs every file upload with them,
  and without them every test that uploads fails. They come from the
  `dmr-judev` profile in `~/.aws/config`, DMR's judicial dev account
  (`640538430394`, `eu-west-1`), and the backend must have been started with
  `AWS_PROFILE=dmr-judev` in its environment. Check both:
  `aws sts get-caller-identity --profile dmr-judev` must print that account,
  and `ps eww -o command= -p "$(lsof -nP -t -iTCP:3344 -sTCP:LISTEN)" | tr ' ' '\n' | grep '^AWS_PROFILE='`
  must print the profile. If the session has expired, run
  `aws sso login --profile dmr-judev` and tell the user a browser tab is
  waiting for their approval. A backend you start yourself gets the variable
  from the command above. If one that was already running lacks it, ask the
  user to restart it with it - do not restart their services yourself. If the
  `aws` command or the profile is missing, stop and tell the user; never
  guess at account ids, role names or SSO urls.
- **Migrations applied**: in `apps/judicial-system/backend`, run
  `../../../node_modules/.bin/sequelize-cli db:migrate:status` and apply with
  `db:migrate` if any line says `down`. A stale schema makes every CreateCase
  return 500 "column ... does not exist".
- **Seeders run**: `yarn nx run judicial-system-backend:seed`. It is idempotent.
  It puts the e2e defender `0909090909` in `lawyer_registry`; without it the
  defender login redirects to `/?villa=innskraning-ekki-notandi`.
- **Port 4200 is free, or already serves this production build**:
  `lsof -nP -iTCP:4200 -sTCP:LISTEN`. Free is the good case - the config then
  builds and serves the bundle itself. The config sets `reuseExistingServer`,
  so any listener is reused as-is without checking what it is. If something
  holds the port, read its command with `ps -o command= -p <pid>`: only
  `node dist/apps/judicial-system/web/main.js` is safe to reuse. A dev server
  (`nx serve judicial-system-web`) brings the compile stalls back, and an
  unrelated listener makes the whole run meaningless - either way ask the user
  to stop it and wait. Do not kill their processes yourself. The port cannot
  change: the dev S3 upload bucket only allows that origin.

## 2. Run

```bash
yarn playwright test -c apps/system-e2e/src --project judicial-system --reporter=./apps/system-e2e/src/support/progress-reporter.mjs,json $ARGUMENTS
```

Set `PLAYWRIGHT_JSON_OUTPUT_NAME` to a file in your scratchpad so the JSON report
is readable afterwards. With nothing on 4200 the config runs
`nx build:production` (fast on an nx cache hit, about two minutes cold) and
serves `dist/apps/judicial-system/web/main.js` with `ENABLE_LOCAL_PROXY`,
and `MOCK_NATIONAL_REGISTRY`, then shuts it down.
A full run is about five minutes. Run it in the background and watch the log.

**Report progress as the run goes.** The reporter prints one line when a test
starts and one when it ends, so the log reads as the run's progress:

```text
running    Custody tests › prosecutor should submit a custody request to court
succeeded  Custody tests › prosecutor should submit a custody request to court (12.3s)
failed     Custody tests › judge should amend case (15.2s)
           regression/shared-steps/amend.ts:88
           TimeoutError: locator.click: Timeout 15000ms exceeded.
           trace: apps/system-e2e/src/dist/test-results/<dir>/trace.zip
skipped    Custody tests › prosecutor should appeal case
finished   10 succeeded, 1 failed, 1 skipped in 5m 12s
```

`skipped` is a test that did not run: skipped in its file, or behind an
earlier failure in the same serial block. Whenever you tell the user where
the run stands, give them these lines as they are, in a code block - the new
ones since your last update, never a paraphrase and never the raw Playwright
output. Say so in the first update after a failure rather than waiting for
the end. The last line is the tally for the report.

Do not pass `--workers`; the config pins one worker because the specs share
one database. Do not rerun a failed suite hoping it passes - find out why first.

## 3. Read failures from the traces

Every spec is `describe.serial`, so one failure skips the rest of its file; the
first failure per file is the one that matters. For each, unzip
`apps/system-e2e/src/dist/test-results/<test-dir>/trace.zip` into your
scratchpad and read:

- `0-trace.network`: one JSON line per request with `startedDateTime`, `time`
  and the response status. GraphQL bodies are in `request.postData.text` or,
  when large, in `resources/<sha1>`; the `operationName` tells you which
  mutation or query it was.
- `0-trace.trace`: the actions (`type: before/after`, `apiName`, selector) with
  timestamps, and the error on the failing action.

Common causes, in the order to check them:

| Symptom                                                                       | Cause                                                                                                                                                                                                                                       |
| ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GraphQL operation X returned errors: Internal server error`                  | backend 500 - usually pending migrations; reproduce with curl against `localhost:4200/api/graphql` and read `extensions.problem.detail`                                                                                                     |
| `CreatePresignedPost` returns `Could not load credentials from any providers` | the backend was started without AWS credentials; see preconditions                                                                                                                                                                          |
| upload `POST` to `*.s3.eu-west-1.amazonaws.com` returns 403                   | read the XML body in `resources/`: `InvalidAccessKeyId` or `ExpiredToken` - the AWS session has expired, see preconditions; `AccessDenied` - the role may not write to the bucket                                                           |
| login GET redirects to `/?villa=innskraning-ekki-notandi`                     | user not eligible - for the defender, the `lawyer_registry` seed is missing                                                                                                                                                                 |
| `page.waitForResponse: Timeout` right after an action                         | either the action did not fire the request (button still disabled - check the DOM state) or the wait was satisfied earlier by a response already in flight from a previous action; `verifyRequestCompletion` matches on operation name only |
| `page.goto` / chunk requests taking 5-30s                                     | the server on 4200 is a dev server; see preconditions                                                                                                                                                                                       |
| upload `POST` to `*.s3.eu-west-1.amazonaws.com` never completes               | wrong origin - the server is not on port 4200                                                                                                                                                                                               |

## 4. Stop what you started

Do this at the end of every run, passed or failed, once you have read what
you need from the service logs. Stop the backend and the api if you started
them in step 1 - `~/.local/bin/hc kill <name>` in Herdr, otherwise stop the
background commands - and only those: a service that was already running
when you began stays up. Then check that their ports are free, the service
port and the metrics port above it (3344 and 3345, 3333 and 3334), with
`lsof -nP -iTCP:<port> -sTCP:LISTEN`.

Playwright shuts the web app down itself. If the run was killed before it
could, the web app is still on 4200. It is yours when its command is
`node dist/apps/judicial-system/web/main.js`, its working directory is this
checkout (`lsof -a -p <pid> -d cwd -Fn`) and it started after your run did
(`ps -o lstart= -p <pid>`) - then stop it with `kill <pid>`. Otherwise leave
it and tell the user.

If the user asked to keep the services up, leave them and say they are
running.

## 5. Report

Give pass/fail/skipped counts, the run time, and for each failing file the first
failing test, its root cause in one sentence, and whether it is the test, the
app, or the environment. Point at the file and line. If you changed anything to
get the suite running (started the backend or api, applied migrations, ran
seeders), say so, and say that the services you started are stopped again.
