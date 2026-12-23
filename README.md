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

## Put it on Cloudflare

Nothing leaves this machine until you run these.

```sh
wrangler login
wrangler d1 create slambook                      # copy the database_id it prints into wrangler.jsonc
wrangler d1 migrations apply slambook --remote
wrangler deploy                                  # prints the link to share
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
