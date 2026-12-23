# Slam book

Friends open the link and answer a few one-line questions. Only you can read the answers, at `/read`, with your key.

```
friend ── / ──────► POST /api/entries ──► D1 database
you ───── /read ──► GET/DELETE /api/entries ◄── needs OWNER_KEY
```

- `src/questions.ts`: the questions. Edit this to change the book.
- `public/index.html`, `src/client/fill.ts`: the page your friends see. Your name is in both, and in `questions.ts`.
- `public/read.html`, `src/client/read.ts`: your page.
- `src/client/flock.ts`: the scene: birds, train and sky. It uses the drawing code in `src/client/scene/`. Both came from `departures.html` in the ascii-web repo.
- `src/worker.ts`: saves entries, and checks your key before it returns any.
- `src/api.ts`: what the server sends to your page.

Browsers can't run TypeScript, so `npm run build` turns the two pages' scripts into `public/build/`. Wrangler runs it for you before `dev` and `deploy`, and again when you save a file in `src/`. Don't edit or commit `public/build/`.

## Run it on this machine

You need Node 22.18 or newer.

```sh
npm ci
echo "OWNER_KEY=$(openssl rand -hex 16)" > .dev.vars   # your local key, ignored by version control
npx wrangler d1 migrations apply slambook --local
npm run dev
```

## Check your changes

```sh
npm run check   # lint, typecheck, unit tests, and wrangler deploy --dry-run
npm run types   # regenerate worker-configuration.d.ts after changing wrangler.jsonc bindings
```

TypeScript is installed twice: `@typescript/native` is version 7 and does the type check. `typescript` is version 6, only because typescript-eslint can't use 7 yet.

## Auto-deploy from GitHub

`.github/workflows/ci.yml` runs `npm run check` on every push and pull request. To auto-deploy `main` to `https://slam.sophic.dev`, pick **one** of:

- **Cloudflare Workers Builds (recommended):** Dashboard → **Workers & Pages** → `slambook` → **Settings** → **Builds** → **Connect** → `sophic00/slam` (Build command: `npm run check`, Deploy command: `npx wrangler deploy`).
- **GitHub Actions:** Add `CLOUDFLARE_API_TOKEN` (Workers Scripts Edit + Workers Routes Edit + D1 Edit) and `CLOUDFLARE_ACCOUNT_ID` as repository secrets. Once set, the `deploy` job in `.github/workflows/ci.yml` runs after `check` passes on `main`.

## Put it on Cloudflare (first time)

Run `npm ci` first.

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
