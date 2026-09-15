# TradeVector — Vercel Deployment, Step by Step

**Written 15 September 2026, against Vercel CLI 59.x.** This is the
error-free path, in order. Every step is verified before the next.

This is CLI-first on purpose. Vercel's dashboard is redesigned often and the
screenshots in any guide go stale in months; the CLI commands do not. Where a
dashboard equivalent exists it is given, but the terminal is the source of truth.

If you only read one thing: **Vercel never reads `.env.local`.** That file is
gitignored, so it is not even in the repository Vercel clones. Vercel gets its
variables from its own settings, nowhere else — §3 below.

---

## 0. Where things stand before you start

| Done already | Where |
|---|---|
| Neon project in Singapore, three branches (`production`, `dev`, `test`) | `docs/deployment.md` §1 |
| `production` branch migrated — 19 tables, tracked by `drizzle.__drizzle_migrations` | §5 below |
| Function region pinned to Singapore | `vercel.json` in the repo root |
| Code on GitHub, `main` branch, private repo under your personal account | `github.com/madhurstudies/tradeVector_sms` |

| You need | Check |
|---|---|
| Node 22+ | `node -v` |
| The `production` branch **pooled** connection string | Neon console → `production` → Connect → the host with `-pooler` |
| A browser, for the one-time login | |

You do **not** need the Vercel CLI installed globally. `npx vercel` runs it
without installing — and a global install fails on this machine anyway because
npm's prefix is `/usr/local`.

---

## 1. Log in (once)

```bash
cd ~/projects_and_paths/tradeVector_sms
npx vercel login
```

This is a **device-code flow**, not a password prompt. The CLI prints:

```
  Visit https://vercel.com/oauth/device?user_code=XXXX-XXXX

Waiting for authentication...
```

Open that URL in any browser, sign in with **GitHub**, confirm the code
matches, click **Authorize**. Back in the terminal it finishes with
`Congratulations! You are now logged in.`

Verify:

```bash
npx vercel whoami      # prints your username
```

The session is stored in `~/.local/share/com.vercel.cli/` and survives reboots.
You will not do this again unless you log out.

---

## 2. Link the folder to a Vercel project

```bash
npx vercel link
```

It asks four things. Answer:

| Prompt | Answer |
|---|---|
| Set up `~/projects_and_paths/tradeVector_sms`? | **Y** |
| Which scope? | your personal account (the only option on Hobby) |
| Link to existing project? | **N** the first time — it creates one. (**Y** if you already made one in the dashboard; then pick it.) |
| What's your project's name? | `tradevector` |

It writes `.vercel/project.json` (already gitignored). Verify:

```bash
cat .vercel/project.json     # {"projectId":"prj_...","orgId":"team_..."}
```

> **If you created the project in the dashboard first** (by clicking
> "Import" on the website), answer **Y** to "link to existing" and choose it.
> Do not create a second one — two projects pointing at one repo means two
> deployments per push and confusion about which URL is real.

**Dashboard equivalent:** vercel.com → Add New → Project → Import
`tradeVector_sms`. Framework auto-detects as Next.js. **Click nothing else,
and do not press Deploy yet** — the build will fail without §3.

---

## 3. Environment variables

This is the step the dashboard makes confusing and the CLI makes exact.

### What goes where, and why

| Variable | Production | Preview | Value |
|---|---|---|---|
| `DATABASE_URL` | ✅ | — | `production` branch, **pooled** string |
| `DATABASE_URL` | — | ✅ | **`dev`** branch, pooled string |
| `AUTH_SECRET` | ✅ | — | random, 32 bytes |
| `AUTH_SECRET` | — | ✅ | a **different** random value |
| `SIGNUP_INVITE_CODE` | optional | optional | **leave unset** — registration is then closed in production (yours exists already). Set a value of 8+ characters only to let a specific person register with it. See `docs/legal.md` |

**Production** = deployments from `main`, at your real URL.
**Preview** = every other branch and pull request — code you have not merged
yet. It must never touch the `production` database. A preview is unreviewed
code; the trade record is irreplaceable.

Two `AUTH_SECRET`s because a session cookie signed by one must not be valid
against the other. If a preview secret ever leaks, production sessions stay
unforgeable.

**Never set `TV_DEV_USER`, `TV_FIXED_TIME`, `TV_PROVIDER`, or `TV_SCALE` on
Vercel.** `lib/env.ts` refuses to boot with any of them in production. That is
not a bug to work around; it is the guard that stops a bypassed login or a fake
clock from ever running against your real trades.

### Generate the secrets

Run this **twice** — one output per scope:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

### Set them — CLI (exact)

`vercel env add NAME ENVIRONMENT` reads the value from standard input, so pipe
it in. This avoids the value landing in your shell history:

```bash
# Production
printf '%s' '<production branch pooled string>' | npx vercel env add DATABASE_URL production
printf '%s' '<first secret>'                     | npx vercel env add AUTH_SECRET  production

# Preview
printf '%s' '<dev branch pooled string>'         | npx vercel env add DATABASE_URL preview
printf '%s' '<second secret>'                    | npx vercel env add AUTH_SECRET  preview
```

Single quotes matter — the connection string contains `&`, which the shell
would otherwise treat as a background-job operator.

Verify all four landed in the right scope:

```bash
npx vercel env ls
```

```
 name           value        environments    created
 AUTH_SECRET    Encrypted    Preview         1m ago
 DATABASE_URL   Encrypted    Preview         1m ago
 AUTH_SECRET    Encrypted    Production      1m ago
 DATABASE_URL   Encrypted    Production      1m ago
```

Four rows, each in exactly one environment. If a row says
`Production, Preview` you added it to both — remove it and re-add:

```bash
npx vercel env rm DATABASE_URL production     # then re-add to the right scope
```

### Set them — dashboard equivalent

Project → **Settings** → **Environment Variables**. For each of the four:

1. **Key**: the name
2. **Value**: paste
3. **Environments**: this is the part people get wrong. It is a set of
   checkboxes (Production / Preview / Development) and **defaults to all
   three checked**. Untick until **exactly one** is checked.
4. Save.

Leave **Development** unchecked on all four. That scope is for `vercel dev`,
which you do not use — `npm run dev` reads `.env.local` instead.

---

## 4. Server location (function region)

"Server" here means where your Next.js code runs when a page is requested —
Vercel calls this the **Function Region**. It is **not** where the build runs
(the log line `Running build in Washington, D.C.` is the build machine and is
irrelevant).

**The default is `iad1`, Washington D.C., for every new project.** Your
database is in Singapore. Left at the default, every query crosses the Pacific
— ~230 ms instead of ~40 ms, on every query, every page.

### It is already set

[`vercel.json`](../vercel.json) in the repo root:

```json
{
  "$schema": "https://openapi.vercel.sh/vercel.json",
  "regions": ["sin1"]
}
```

`sin1` is `ap-southeast-1` — Singapore, the same region as the Neon project.
This file is in git, so it applies to every deployment automatically and
survives anyone clicking around the dashboard.

### To change it later

Edit the array and push. One region only on Hobby. Codes that matter to you:

| Code | Location | Use when |
|---|---|---|
| `sin1` | Singapore | **now** — matches Neon |
| `bom1` | Mumbai | only if Neon ever moves to `ap-south-1` |

Functions go in the **database's** region, not yours: a page render makes
several database round trips but only one trip back to you.

**Dashboard equivalent:** Settings → **Functions** → **Function Region**. The
`vercel.json` value wins if both are set; keep the dashboard on its default and
let the file be the single source of truth.

---

## 5. The production database schema (already applied)

`production` was an empty branch until the schema was migrated on 15 Sept 2026.
For the record, and for next time the schema changes:

```bash
npm run db:generate      # writes drizzle/NNNN_*.sql — READ IT before applying
```

Check the file for anything destructive (`DROP`, `TRUNCATE`,
`ALTER ... DROP COLUMN`). The initial migration had none: 19 `CREATE TABLE`,
22 `CREATE INDEX`.

Then apply it to production using the **direct** host — the pooled host with
`-pooler` removed from the hostname:

```bash
DATABASE_URL="<production DIRECT string>" npx drizzle-kit migrate
```

**Never `drizzle-kit push --force` against production.** `push` diffs the live
schema and applies whatever it decides; `migrate` applies the SQL you read.
`--force` skips the confirmation. Together, against real data, they are how a
column with two hundred trades in it disappears.

Take a snapshot first once the branch holds real trades (`npm run db:snapshot`,
`docs/deployment.md` §6). The first migration skipped this only because the
branch was empty.

---

## 6. Deploy

```bash
npx vercel --prod
```

Watch for these lines in order:

```
🔍  Inspect: https://vercel.com/.../tradevector/<id>
✅  Production: https://tradevector-<hash>.vercel.app
```

Takes about a minute. If it fails, the error is one of those in §8 — every
one of them is a configuration message, not a code bug.

### From now on, `git push` deploys

Because the project is linked to the GitHub repo, every push to `main` builds
and deploys to production automatically. Every push to any other branch gets a
**preview** URL against the `dev` database. You will rarely run
`vercel --prod` by hand again — the command exists for "deploy exactly what is
on my disk right now."

---

## 7. Verify — do not skip

```bash
curl -s https://tradevector-rosy.vercel.app/api/health | python3 -m json.tool
```

```json
{
    "status": "ok",
    "db": "reachable",
    "latencyMs": 812,
    "environment": "production",
    "market": { "session": "CLOSED", "tradingDayIST": "2026-09-15", ... },
    "seedData": { "users": 0, "trades": 0, "leaked": false }
}
```

Check four things:

| Field | Must be | Otherwise |
|---|---|---|
| `status` | `ok` | §8 |
| `environment` | `production` | you deployed a preview, or `NODE_ENV` is wrong |
| `seedData.leaked` | `false` | test data reached production — `docs/deployment.md` §9 |
| `seedData.users` | `0` | same |

Then run it **again**:

```bash
curl -s https://tradevector-rosy.vercel.app/api/health | grep latencyMs
```

The first call was a Neon cold start (~800 ms, expected). The **second** should
be **double digits**. If it is ~250 ms or more, the function is not in
Singapore — check the deployment's summary page for its region, and that
`vercel.json` was in the commit that got deployed.

Finally, open the URL in a browser. You should land on `/login`. Create your
real account with **Register** — this is the account whose trades are the
point of the project, so use a real email and a passphrase you will remember.

---

## 8. Every error you will actually see

All of these have appeared during this project's setup. None is a code bug.

| In the build log | Meaning | Fix |
|---|---|---|
| `FATAL: invalid environment.` <br>`DATABASE_URL: DATABASE_URL is required` | Deployed before §3 | Do §3, redeploy. The guard failed the *build* so you did not get an app that 500s. |
| `FATAL: AUTH_SECRET is required in production` | Same, for the secret | Same |
| `FATAL: TV_DEV_USER is set in production` (or any `TV_*`) | A dev seam reached Vercel | Delete it from env vars. The guard just protected your trade record. |
| `Error: Command "npm run build" exited with 1` | Wraps one of the above | Scroll up for the `FATAL:` line |
| `Deploying to more regions than your plan allows` | `vercel.json` `regions` has two entries | Hobby is one region. Keep `["sin1"]` only. |

| At runtime | Meaning | Fix |
|---|---|---|
| Every page 500s, health says `db: unreachable` | `DATABASE_URL` wrong, or points at an unmigrated branch | `npx vercel env ls`; confirm the value is the `production` pooled string and §5 has been run |
| `relation "users" does not exist` | Schema not migrated on this branch | §5 |
| `too many connections` | Using the direct host in `DATABASE_URL` | Must be the `-pooler` host. Direct is for `migrate`/`pg_dump` only. |
| `latencyMs` ~250 when warm | Wrong function region | §4 |
| Login works locally, fails on Vercel | `AUTH_SECRET` missing in that scope | `npx vercel env ls` |

| In the terminal | Meaning | Fix |
|---|---|---|
| `npm i -g vercel` → `EACCES` / `exit -13` | Global prefix is root-owned | Use `npx vercel` — no install needed |
| `vercel login` prints a URL and waits | That is the login. It is a device flow. | Open the URL, authorise, wait |
| `Error: No existing credentials found` | Not logged in | §1 |
| `Error: Your codebase isn't linked to a project` | Not linked | §2 |
| `vercel env add` hangs | It is waiting for the value on stdin | Pipe it: `printf '%s' '<value>' \| npx vercel env add ...` |

---

## 9. Checklist

Tick in order. Each depends on the one above.

- [ ] `npx vercel whoami` prints your username
- [ ] `.vercel/project.json` exists, one project named `tradevector`
- [ ] `npx vercel env ls` shows four rows, each in exactly one environment
- [ ] No `TV_*` variable anywhere in `npx vercel env ls`
- [ ] `vercel.json` says `["sin1"]` and is committed
- [ ] `production` branch has 19 tables (§5 — already true)
- [ ] `npx vercel --prod` ends with `✅ Production: https://...`
- [ ] `/api/health` → `ok` / `production` / `leaked: false` / `users: 0`
- [ ] Second `/api/health` call → `latencyMs` under 100
- [ ] `/login` renders in a browser; you can register and reach `/dashboard`
- [ ] `gh secret set DATABASE_URL --body '<production pooled string>'` — so the
      GitHub Actions jobs (`docs/deployment.md` §3) can reach production

---

*Companion to `docs/deployment.md`. That document explains the constraints;
this one is the checklist.*
