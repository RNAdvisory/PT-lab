# PT-lab

A small, password-protected notes app running on Cloudflare Workers.
It's a learning project: the same build → review → deploy cycle used for client apps.

## How it's put together

| File | What it does |
|---|---|
| `src/index.js` | The app's "back end": checks the password, reads and writes notes |
| `src/page.js` | The web page, its script and styles |
| `wrangler.jsonc` | Tells Cloudflare what to deploy and which database to use |
| `package.json` | Pins the version of Cloudflare's deploy tool (Wrangler) |

Notes are stored in **Cloudflare D1** (Cloudflare's built-in database). Cloudflare
creates it automatically on the first deploy. Later this will move to PostgreSQL on AWS.

## Security

- Every page and API call needs the password. The password is a Cloudflare **secret**,
  never stored in this repository.
- If no password is set, the app refuses to work.
- Add/delete requests are only accepted from the app's own page.
- Database queries use placeholders, so typed text can never run as SQL.
- Notes are displayed as plain text, so typed text can never run as code in the browser.
- Strict browser security headers (Content-Security-Policy, no framing, HTTPS only).

## Deploying

Cloudflare deploys automatically whenever `main` changes (Workers Builds).

**One-time setup after the first deploy:** Cloudflare dashboard → **Workers & Pages** →
**pt-lab** → **Settings** → **Variables and Secrets** → **Add** → Type **Secret**,
name `APP_PASSWORD`, value: a long password from your password manager → **Deploy**.

## Testing locally (optional, e.g. in Codespaces)

```
npm install
cp .dev.vars.example .dev.vars
npm run dev
```

Open the address it shows and sign in with any username and the password from `.dev.vars`.
