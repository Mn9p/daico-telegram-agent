# Architecture

One Node.js process does everything: it receives Telegram messages, answers them, serves the staff dashboard and the public website. There is one dependency (Express) and no build step.

```mermaid
flowchart TB
    subgraph Telegram
        U([Student])
        TG[Telegram Bot API]
    end
    subgraph Render["Render web service (Node 22)"]
        WH["/telegram/webhook"]
        P[Reply pipeline]
        DASH["/dashboard + /api/dash/*"]
        SITE["/ (website)"]
        HZ["/healthz + self-ping every 4 min"]
    end
    subgraph DevAI["DevAI API (SDAIA)"]
        LLM[DeepSeek V4.1 Flash<br/>chat/completions]
        STT[ASR<br/>audio/transcriptions]
    end
    SB[(Supabase<br/>AES-256-GCM rows)]
    U <--> TG
    TG -- webhook --> WH --> P
    P -- reply, link, pin --> TG
    P --> LLM
    P --> STT
    P <--> SB
    DASH <--> SB
    DASH --> LLM
```

## The reply pipeline

| Step | Where | What happens |
|---|---|---|
| Receive | `server.mjs` `/telegram/webhook` | Checks the `x-telegram-bot-api-secret-token` header (a hash of the bot token). Answers 200 at once and works in the background. |
| Parse | `telegram.mjs` `entryFromUpdate()` | Turns a Telegram update into one message: chat id, name, language, text, voice file, command. |
| Guard | `server.mjs` `handleUpdate()` | Drops repeats by `update_id`, groups and channels, edits, and messages older than 10 minutes (kept as history, not answered). Skips chats staff have paused. |
| Voice | `server.mjs` `transcribeAudio()` | Downloads the voice note and sends it to the DevAI `audio/transcriptions` endpoint. |
| Burst merge | `server.mjs` `scheduleReply()` | Messages sent within 1.5 s of each other become one input. |
| Nonsense stop | `bot-logic.mjs` | Repeated meaningless messages get one clarifying line, then a 30-minute pause. |
| Generate | `server.mjs` `generateReply()` | Behaviour prompt + knowledge base + "this chat" block + recent turns → DeepSeek V4.1 Flash, JSON out. |
| Clean | `bot-logic.mjs` `finalizeReply()` | Recovers the JSON, strips links not in the knowledge base, placeholders, menus, filler and profanity, caps the length, checks dates against the knowledge base, and lists any problems. |
| Retry once | `server.mjs` `autoReply()` | Wrong language, repetition, two questions, vague or unsupported dates: ask again once with a plain instruction. |
| Act | `server.mjs` | `send_link` adds a checked link, `send_location` sends a Telegram location pin, `handoff` tags the chat for staff and pauses the bot for 6 hours, `pause` pauses it. |
| Send | `telegram.mjs` | Shows *typing…* for a moment, converts `*bold*` to Telegram HTML (everything else escaped), sends. Falls back to plain text if Telegram rejects the formatting. |
| Save | `store.mjs` | State, history and dashboard sessions are sealed with AES-256-GCM and saved to one Supabase table. |

## Why these choices

- **Webhook, not polling:** Telegram pushes each message to the server, so replies start immediately and the server does no busy waiting.
- **Knowledge in the prompt, not a vector database:** the knowledge base is about 110 lines. The whole file fits in every request, so the model always sees every fact and there is no retrieval step to miss one.
- **JSON output:** the model returns `reply`, `intent`, `action` and `link` separately, so code can check the link, send the map pin and count intents for the dashboard.
- **Checks in code, not only in the prompt:** a model can still slip. Links and dates are verified against the knowledge base in code before anything is sent.
- **One process:** there is exactly one thing that replies to students, so no message is ever answered twice.
- **Always on:** the server pings its own `/healthz` every 4 minutes, so the hosting never puts it to sleep, and everything it needs after a restart is loaded from Supabase before the first reply.

## The dashboard

`/dashboard` is for the DAICO team. Staff sign in with a phone one-time code (Authentica) or the access token.

- **Overview:** messages, active chats, hand-offs, fallbacks and unanswered questions over a chosen period, with charts.
- **Conversations:** every chat with its transcript; staff can reply from the console (the bot then pauses in that chat), pause or resume the bot.
- **AI brief:** a few bullets on what students asked this period and what to add to the knowledge base.
- **AI tools per chat:** a three-line summary, or a draft reply for staff to edit and send.
- **Quality run:** runs the 54 test questions through the live model and the judge, and shows the pass rate and average score.

## Data and privacy

- Stored: the text of each chat (30 days), the bot's state per chat, dashboard sessions (as hashes).
- Not stored: tokens, passwords or anything the bot is told not to ask for.
- Everything in Supabase is encrypted with `STORE_SECRET`; without it the rows are unreadable.
