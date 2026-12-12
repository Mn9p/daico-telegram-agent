# Deployment

The live bot runs on a free Render web service with Supabase for storage. Any host that runs Node 22 and gives a public HTTPS address works the same way.

## What you need

| Thing | Where | Setting |
|---|---|---|
| Telegram bot token | Telegram → @BotFather → `/newbot` | `TELEGRAM_BOT_TOKEN` |
| Model credentials | DevAI API (OpenAI-compatible gateway) | `LLM_APIKEY`, `LLM_BASEURL`, `LLM_MODEL` (default `DeepSeek-V4.1-Flash`), `STT_MODEL` (default `ASR`) |
| Storage | A free Supabase project | `SUPABASE_URL`, `SUPABASE_SECRET_KEY` |
| Encryption secret | Any random string of 32+ characters | `STORE_SECRET` (never change it once set) |
| Dashboard token | Any long random string | `API_TOKEN` |
| Phone sign-in (optional) | Authentica | `AUTHENTICA_API_KEY`, `DASHBOARD_PHONES` |

Every setting, with its default, is in [`.env.example`](../.env.example). Never commit real values.

## Steps

1. **Create the bot.** In Telegram open @BotFather, send `/newbot`, choose a name and a username ending in `bot`. Keep the token secret.
2. **Create the table.** In Supabase → SQL Editor, run [`scripts/supabase-setup.sql`](../scripts/supabase-setup.sql) once.
3. **Create the service.** In Render: New → Web Service → this repository (or New → Blueprint, which reads [`render.yaml`](../render.yaml)). Plan Free, Node 22, start command `npm start`, health check `/healthz`.
4. **Add the settings** from the table above in the service's Environment tab.
5. **Deploy.** On start the server registers its webhook with Telegram (`<public URL>/telegram/webhook`), and sets the bot's description and `/start` command in Arabic and English.
6. **Check** `https://<your-service>.onrender.com/healthz`:

   ```json
   {"ok": true, "telegram": {"state": "open", "bot": "DAICOTelegramBot"}, "store": "supabase", "keepAlive": {"selfEverySec": 240}}
   ```

7. **Open** `/dashboard`, sign in with `API_TOKEN` (or a phone code), and press **Quality run** to grade the bot.

## Staying awake on the free plan

Render's free plan sleeps a service after 15 idle minutes. The server pings its own `/healthz` every 4 minutes (`KEEPALIVE_MS=240000`), so it stays awake and replies stay instant. If it restarts anyway, state and history load from Supabase before the first reply, and messages older than 10 minutes are kept but not answered out of the blue.

## Running locally

```sh
npm install
cp .env.example .env     # fill in the values
npm start                # http://localhost:7620
```

Telegram needs a public HTTPS address for the webhook. For local testing, expose the port with a tunnel and set `PUBLIC_URL` to it, or use `node scripts/smoke.mjs`, which runs the whole server against a fake Telegram API with no keys at all.
