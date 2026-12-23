# Slam book

Friends open the link and answer a few one-line questions. Only you can read the answers, at `/read`, with your key.

```
friend ── / ──────► POST /api/entries ──► D1 database
you ───── /read ──► GET  /api/entries ◄── needs OWNER_KEY
```

- `public/questions.js`: the questions. Edit this to change the book.
- `public/index.html`, `fill.js`: the page your friends see. Your name is in `index.html`, `fill.js` and `questions.js`.
- `public/read.html`, `read.js`: your page.
- `public/flock.js`: the scene: birds, train and sky. It uses the drawing code in `public/shared/`. Both came from `departures.html` in the ascii-web repo.
- `worker.js`: saves entries, and checks your key before it returns any.

## Run it on this machine

```sh
echo "OWNER_KEY=$(openssl rand -hex 16)" > .dev.vars   # your local key, ignored by version control
wrangler d1 migrations apply slambook --local
wrangler dev --ip 127.0.0.1
```

## Check your changes

```sh
npm ci
npm run check   # lint, typecheck, unit tests, and wrangler deploy --dry-run
npm run types   # regenerate worker-configuration.d.ts after changing wrangler.jsonc bindings
```

## Auto-deploy from GitHub

`.github/workflows/ci.yml` runs `npm run check` on every push and pull request. To auto-deploy `main` to `https://slam.sophic.dev`, pick **one** of:

- **Cloudflare Workers Builds (recommended):** Dashboard → **Workers & Pages** → `slambook` → **Settings** → **Builds** → **Connect** → `sophic00/slam` (Build command: `npm run check`, Deploy command: `npx wrangler deploy`).
- **GitHub Actions:** Add `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit + Workers Routes Edit + D1 Edit) and `CLOUDFLARE_ACCOUNT_ID` as repository secrets. Once set, the `deploy` job in `.github/workflows/ci.yml` runs after `check` passes on `main`.

## Put it on Cloudflare (first time)

```sh
wrangler login
wrangler d1 create slambook                      # copy the database_id it prints into wrangler.jsonc
wrangler d1 migrations apply slambook --remote
wrangler deploy
openssl rand -hex 16                             # your key: keep it in a password manager
wrangler secret put OWNER_KEY                    # paste the key
```

Until `OWNER_KEY` is set, nobody can read entries, including you.

## Look after it

```sh
wrangler d1 execute slambook --remote --command "SELECT id, name, created_at FROM entries"
wrangler d1 execute slambook --remote --command "DELETE FROM entries WHERE id = 3"
wrangler d1 export slambook --remote --output backup.sql   # private: don't commit it
```
