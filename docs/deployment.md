# Deploying to a VPS

The first version runs as three containers on one server: PostgreSQL, the app (API and web app in
one image) and Caddy, which obtains and renews the HTTPS certificate by itself.

## What you need

- A VPS with a public IP address, 1 GB of memory or more, running a current Linux (Ubuntu 24.04
  or Debian 12 are fine).
- A host name pointing at it, for example an `A` record `pfm.example.com → <server IP>`.
- Ports 80 and 443 open to the internet. Nothing else has to be reachable.

## First deployment

On the server:

```bash
curl -fsSL https://get.docker.com | sh
```

```bash
git clone https://github.com/patrickvanleuveren/patpfm.git && cd patpfm
```

```bash
cp .env.example .env
```

Fill in `.env`. Generate the two random values with `openssl rand -hex 32`:

| Setting | Meaning |
|---|---|
| `DOMAIN` | The host name that points at the server |
| `APP_PASSWORD` | The password you sign in with. Use a long one: it is the only thing between the internet and the data |
| `POSTGRES_PASSWORD` | Database password, only used inside the server |
| `SESSION_SECRET` | Signs the sign-in cookie |
| `INGEST_TOKEN` | Optional. Lets a script upload transactions (see [api.md](api.md)) |
| `SEED_DEMO` | `true` loads two years of demo transactions on the first start; `false` starts empty |

Then start it:

```bash
docker compose up -d --build
```

The first start creates the database schema, loads the reference data (categories, merchants) and,
unless switched off, the demo transactions. After about a minute `https://<DOMAIN>` shows the
sign-in page.

## Day-to-day

Update to the latest version:

```bash
git pull && docker compose up -d --build
```

Look at the logs:

```bash
docker compose logs -f app
```

Back up the database (do this on a schedule and copy the file off the server):

```bash
docker compose exec -T db pg_dump -U patpfm patpfm | gzip > patpfm-$(date +%F).sql.gz
```

Restore a backup into an empty database:

```bash
gunzip -c patpfm-2026-12-09.sql.gz | docker compose exec -T db psql -U patpfm patpfm
```

Start over with fresh demo data (this deletes everything):

```bash
docker compose down -v && docker compose up -d --build
```

## Things to know

- **Demo data and your own data.** With `SEED_DEMO=true` you get a demo household. To work with
  your own transactions, set `SEED_DEMO=false` before the first start: you then sign in to an
  empty household and load transactions with the upload endpoint ([api.md](api.md)). An account
  is created the first time its reference appears; its balance starts at zero and follows the
  uploaded transactions, so set the real balance once with `PATCH /api/accounts/{id}`. Do not mix:
  the demo data cannot be removed separately, only by starting over.
- **Schema changes.** The schema is created once on an empty database. Until numbered migrations
  exist, an update that changes the schema needs a fresh database (`down -v`). Updates that do
  so will say it in their description.
- **Without a domain.** For a quick look without DNS, set `DOMAIN=:80` and `COOKIE_SECURE=false`
  in `.env` and open `http://<server IP>`. That is unencrypted: do not use it with real data.
- **Security.** One shared password protects the app; five wrong attempts block an address for
  15 minutes. PostgreSQL is not exposed outside the Docker network. Keeping the server patched
  and the backup file safe is up to you.

## How this was verified

The image was built and the whole stack (database, app, Caddy) was started with Docker Compose,
then exercised over HTTPS: sign-in, every screen's API, a batch upload (twice, to confirm
duplicates are skipped), re-categorising a transaction, and a restart of the app container.
What could not be tested here is the certificate request for a real domain, which needs your
DNS record and open ports.
