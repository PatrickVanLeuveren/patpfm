# Deploying to a VPS

The app is meant to run at **https://patpfm.vanleuveren.nl**, behind the Traefik proxy that is
already on the VPS, in the same way as architool: Traefik handles HTTPS (Let's Encrypt, resolver
`myresolver`) and routes on host name; GitHub Actions deploys after a merge to `main`.

## Once

1. **DNS**: an A record `patpfm.vanleuveren.nl → <IP address of the VPS>`.
2. **Traefik** is already running, with the external Docker network `proxy` and the entrypoint
   `websecure`.
3. **Get the code** in the home directory of the deploy user (the repository is public, so no
   deploy key is needed):
   ```bash
   git clone https://github.com/PatrickVanLeuveren/patpfm.git ~/patpfm
   ```
4. **Settings**: create `~/patpfm/deploy/vps/.env`. It is not in git and stays on the VPS.
   ```bash
   cd ~/patpfm/deploy/vps && cp .env.example .env
   ```
   Fill in `APP_PASSWORD` (the password you sign in with; choose a long one) and generate
   `POSTGRES_PASSWORD` and `SESSION_SECRET` with `openssl rand -hex 32`. `SEED_DEMO=true` loads
   two years of demo transactions on the first start. `APP_TIME_ZONE` (default
   `Europe/Amsterdam`) is the calendar the app follows for "today": the day changes at midnight
   there, whatever time zone the server runs in.
5. **Start**:
   ```bash
   docker compose -f docker-compose.traefik.yml up -d --build
   ```

About a minute later https://patpfm.vanleuveren.nl shows the sign-in page. Check with
`curl -I https://patpfm.vanleuveren.nl` and `docker logs -f patpfm`.

## Automatic deployment (GitHub Actions)

Same chain as architool:

1. A pull request runs the workflow `CI`: type check, unit tests, web build, a smoke test that
   starts the server against PostgreSQL and calls the API, and a Docker build.
2. After the merge, `CI` runs again on `main`.
3. When that run succeeds, the workflow `deploy-vps` logs in to the VPS over SSH, fast-forwards
   `~/patpfm` to exactly the tested commit, rebuilds with `deploy/vps/docker-compose.traefik.yml`
   and restarts. The database volume and `.env` are untouched.

Only commits that reached `main` through a merged pull request are deployed automatically; a
direct push to `main` is refused. `deploy-vps` can also be started by hand (*Actions →
deploy-vps → Run workflow*), which deploys the current `main`. A failed deployment opens an
issue assigned to the owner.

Secrets in this repository (*Settings → Secrets and variables → Actions*). They are per
repository, so the ones in architool have to be entered here again, with the same values:

| Secret | Content |
|---|---|
| `VPS_HOST` | Host name or IP of the VPS |
| `VPS_USER` | SSH user |
| `VPS_SSH_KEY` | Private SSH key of that user |
| `VPS_FINGERPRINT` | SHA256 fingerprint of the VPS host key. While empty, the host key is not checked |

The repository needs a `main` branch as default branch for this to work.

## Without Traefik

On a server without a proxy, the `docker-compose.yml` in the repository root brings its own
(Caddy, ports 80 and 443): copy `.env.example` to `.env`, fill it in including `DOMAIN`, and run
`docker compose up -d --build`. Do not use it on the VPS above: Traefik already owns those ports.

## Day-to-day

Commands run in `~/patpfm/deploy/vps`. Updating by hand (normally the workflow does this):

```bash
git pull --ff-only && docker compose -f docker-compose.traefik.yml up -d --build
```

Back up the database (do this on a schedule and copy the file off the server):

```bash
docker exec patpfm-db pg_dump -U patpfm patpfm | gzip > patpfm-$(date +%F).sql.gz
```

Restore a backup into an empty database:

```bash
gunzip -c patpfm-2026-12-09.sql.gz | docker exec -i patpfm-db psql -U patpfm patpfm
```

Start over with fresh demo data (this deletes everything):

```bash
docker compose -f docker-compose.traefik.yml down -v && docker compose -f docker-compose.traefik.yml up -d --build
```

## Things to know

- **Demo data and your own data.** With `SEED_DEMO=true` you get a demo household. To work with
  your own transactions, set `SEED_DEMO=false` before the first start: you then sign in to an
  empty household and load transactions with the upload endpoint ([api.md](api.md)). An account
  is created the first time its reference appears; its balance starts at zero and follows the
  uploaded transactions, so set the real balance once with `PATCH /api/accounts/{id}`. Do not mix them;
  the demo data of the first household can be replaced or emptied under Preferences → Start again.
- **Schema changes.** The schema is created once on an empty database. Until numbered migrations
  exist, an update that changes the schema needs a fresh database (`down -v`). Updates that do
  so will say it in their description.
- **Security.** One shared password protects the app; five wrong attempts block an address for
  15 minutes. PostgreSQL is only reachable from the app container. The app container runs as a normal user with a read-only file system and without Linux capabilities. Keeping the server patched
  and the backup file safe is up to you.
- **Security headers.** The proxy adds them to every answer: Traefik through the middlewares
  `patpfm-headers` and `patpfm-csp` in `deploy/vps/docker-compose.traefik.yml`, Caddy through
  `deploy/Caddyfile`. They are HTTPS only for a year (HSTS), no content sniffing, no framing by
  other sites, no referrer, no camera, microphone, location, payment, USB or serial port, and a
  content security policy: only the app's own scripts (no inline script, no `eval`), pictures from
  any https address (account logos), the merchant map from openstreetmap.org, and the API only on
  the app's own address. The payment-request page `/r/…` sends a stricter policy itself (no scripts
  at all), so Traefik routes it through a router of its own without `patpfm-csp`. When the app
  needs something new from elsewhere (a script, a frame, a font), change the policy in both files;
  `apps/backend/test/headers.test.ts` checks that they agree. To see what the live site sends:
  ```bash
  curl -sI https://patpfm.vanleuveren.nl | grep -iE 'strict|content-security|frame|nosniff|referrer|permissions|cross-origin'
  ```

## Camunda (optional)

Set `CAMUNDA_URL` and a user (`CAMUNDA_USER`, `CAMUNDA_PASSWORD`) or an OAuth client in `deploy/vps/.env`
to have Camunda 8 follow transfers, bill cover and scheduled payments as processes, remind people before
their permission to read a bank account ends, and give administrators a Tasklist task for a transfer the
bank does not carry out. The app deploys its BPMN models and form itself and needs to reach Camunda's REST API; Camunda needs no access to the app. If Camunda
runs on the same VPS, put both on the `proxy` network and use the service name, e.g. `http://camunda:8080`.
That traffic does not pass Traefik, so an IP allowlist on Camunda's public host does not block the app.
Set `CAMUNDA_OPERATE_URL` to the public address (e.g. `https://camunda.example.org/operate`): that link
is opened by the administrator's browser, not by the app. The same goes for `CAMUNDA_TASKLIST_URL`
(e.g. `https://camunda.example.org/tasklist`). `CAMUNDA_ESCALATE_AFTER` (default `PT4H`) is how long a
transfer may go without an answer from the bank before it becomes a task. Check the connection from the app container with
`docker exec patpfm node -e 'fetch("http://camunda:8080/v2/topology",{headers:{authorization:"Basic "+btoa("user:password")}}).then(r=>console.log(r.status))'`
(200 is good; 401 means wrong credentials or a Camunda that uses OAuth instead).
See [camunda.md](camunda.md).

## PostgreSQL major versions

The database image is PostgreSQL 19. Each major version gets its own volume (`patpfm_pgdata19`), because a newer major version
cannot read the data files of an older one. Moving to a new major version therefore starts with an **empty database**: the app
creates the schema again, and the demo data when `SEED_DEMO` is on. Users, accounts and transactions that were added are not
carried over.

- The previous volume (`patpfm_pgdata`, PostgreSQL 16) is left on disk. Remove it when you no longer want it: `docker volume rm patpfm_pgdata`.
- To keep data across a major version instead, dump before and restore after:
  `docker exec patpfm-db pg_dump -U patpfm -Fc patpfm > patpfm.dump` on the old version, and
  `docker exec -i patpfm-db pg_restore -U patpfm -d patpfm --clean --if-exists < patpfm.dump` once the new one runs
  (stop the app container while restoring).

## How this was verified

The image was built and the Traefik compose file was started with Docker (database and hardened
app container on a `proxy` network), then signed in to and called. Earlier the stand-alone stack
was exercised over HTTPS through Caddy. The security headers were checked with Traefik's own code
(3.8.2): the labels as Compose reads them, decoded as the Docker provider does, routed by its muxer
and sent through its headers middleware. Then every page of the app was opened in Chromium with
those headers, without a policy violation. Not tested here: the two GitHub workflows (they have
not run yet), Traefik's routing and certificate on the real VPS, and the SSH step.
