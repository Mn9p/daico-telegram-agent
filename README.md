# DAICO Telegram assistant

The Telegram assistant of **DAICO**, the Center of Excellence in Data and AI at King Saud University (with SDAIA). It answers students on Telegram about DAICO's programs, location, joining the community and contact, from one knowledge file, using the same DevAI model as the Zaizoom WhatsApp assistant. It also serves the staff **dashboard** (`/dashboard`) and the DAICO **website** (`/`).

This is a separate project from the Zaizoom assistant: its own repository, Render service, bot, knowledge and data. It shares the reply engine (`src/bot-logic.mjs`), the dashboard and the quality run with Zaizoom, and only the messaging layer is different.

## How it works

```
Telegram ──webhook──▶ /telegram/webhook ──▶ reply pipeline ──▶ Telegram sendMessage
                                         (burst merge, guard, model, clean, retry once)
                                                   │
                                Supabase (state + chat history, encrypted)
                                                   │
                                   /dashboard  (chats, stats, AI brief, quality run)
```

- **Webhook, not polling.** Telegram posts each message to `/telegram/webhook`, checked with a secret header derived from the bot token. The server answers 200 at once and replies in the background, and drops Telegram's retries by `update_id`.
- **Stays awake on the free plan.** The server pings its own `/healthz` every 4 minutes (`KEEPALIVE_MS`, `0` turns it off), so Render never puts it to sleep and replies stay instant. If it ever does sleep (a restart), the first message wakes it, and state and history load from Supabase before the first reply. Messages older than 10 minutes when they arrive are saved but not answered out of the blue.
- **Private chats only.** Groups and channels are ignored.
- **Voice notes** are transcribed with the DevAI gateway (`STT_MODEL`, default `ASR`) and answered like text.
- **Location** questions get a real map pin for Building 31.
- **Handoffs** (complaints, personal cases) pause the bot in that chat and show on the dashboard. There is no Telegram alert.
- **Formatting:** the pipeline writes `*bold*`; `src/telegram.mjs` turns it into Telegram HTML and escapes everything else.

## Repository map

| Path | What it is |
|---|---|
| `src/server.mjs` | The process: Telegram webhook, reply pipeline, dashboard API, AI tools, quality run, website |
| `src/telegram.mjs` | Telegram Bot API client, update parsing, HTML formatting |
| `src/bot-logic.mjs` | Pure reply logic (shared with the Zaizoom assistant) |
| `src/store.mjs` | Encrypted key-value store on Supabase |
| `src/auth.mjs` | Dashboard sign-in (token, or phone codes with Authentica) |
| `src/eval-cases.mjs` | The 54-message DAICO regression set and rule checks |
| `prompt/DAICO-PROMPT.md` | Behaviour: tone, answer playbook, JSON format, examples |
| `prompt/DAICO-KNOWLEDGE.md` | Facts. The only source of truth |
| `src/dashboard.html`, `src/site.html` | Staff console and public website (one file each, no build) |

## Setup

1. **Bot:** in Telegram, @BotFather → `/newbot`. Keep the token secret.
2. **Supabase:** run `scripts/supabase-setup.sql` once (skip if the Zaizoom bot already uses the same project).
3. **Render:** New → Web Service from this repo (or the `render.yaml` blueprint), plan Free. Set the environment from `.env.example`: `TELEGRAM_BOT_TOKEN`, `LLM_APIKEY`, `LLM_BASEURL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `STORE_SECRET` (32+ random characters, never change it later), `API_TOKEN`.
4. Deploy. On start the server registers the webhook with Telegram and sets the bot's description and `/start` command. Check `/healthz`: `"telegram": {"state": "open"}`.
5. Open `/dashboard` and sign in. With `AUTHENTICA_API_KEY` and `DASHBOARD_PHONES` set, staff sign in with their phone number and a one-time code (Authentica); the session lasts `DASHBOARD_SESSION_HOURS` (12) and survives restarts. `API_TOKEN` always works as a fallback.

## Tests

```sh
npm test               # offline unit tests
node scripts/smoke.mjs # boots the server against a fake Telegram API and checks the whole path
npm run test:live      # the regression set through the real model (needs LLM credentials)
```

## Changing facts or behaviour

- A fact changes: edit `prompt/DAICO-KNOWLEDGE.md` (write unknowns as unknown; never invent).
- The assistant should answer differently: edit `prompt/DAICO-PROMPT.md`. No numbered menus, at most one question, answer first.
- Then run the dashboard's **Quality run**.
