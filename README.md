<div align="center">

<img src="src/brand/daico_mark.png" alt="DAICO" width="88">

# DAICO Telegram Assistant

**Every DAICO question, answered in seconds.**
**كل سؤال عن دايكو… جوابه في ثوانٍ**

An AI assistant on Telegram for **DAICO**, the Center of Excellence in Data and AI at King Saud University, with SDAIA.
It answers students in Saudi Arabic or English, 24/7, using only DAICO's own facts.

[![Tests](https://github.com/Mn9p/daico-telegram-agent/actions/workflows/tests.yml/badge.svg)](https://github.com/Mn9p/daico-telegram-agent/actions/workflows/tests.yml)
![Node 22](https://img.shields.io/badge/node-22.x-339933?logo=node.js&logoColor=white)
![Telegram Bot API](https://img.shields.io/badge/Telegram-Bot%20API-26A5E4?logo=telegram&logoColor=white)
![Model](https://img.shields.io/badge/model-DeepSeek%20V4.1%20Flash-4D6BFE)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

**[Try the bot → t.me/DAICOTelegramBot](https://t.me/DAICOTelegramBot)** · **[Website](https://daico-telegram-agent.onrender.com)**

</div>

<p align="center">
  <img src="docs/media/chat-demo.png" alt="A Telegram chat: a student asks about programs and location, and the assistant answers and sends a map pin" width="300">
  &nbsp;&nbsp;
  <img src="docs/media/website.jpg" alt="The DAICO assistant website" width="520">
</p>

## Showcase

| Poster (A3, Arabic + English) | Promo video (2 min, Arabic voiceover) |
|---|---|
| <a href="docs/media/poster-A3.pdf"><img src="docs/media/poster.jpg" alt="DAICO Telegram Assistant poster" width="360"></a> | [▶ Watch the promo video](docs/media/promo-video.mp4) · [English captions](docs/media/promo-captions-en.srt) · [Arabic voiceover script](docs/media/voiceover-script.md) |

## The problem · المشكلة

Students ask DAICO the same questions every day: *What programs do you have? Are they free? Where are you? How do I join?* The answers are spread across posts, groups and word of mouth, and the team answers each one by hand.

الطلاب يسألون دايكو نفس الأسئلة كل يوم: وش البرامج؟ هل هي مجانية؟ وين مكانكم؟ كيف أنضم؟ والإجابات موزعة بين المنشورات والمجموعات، والفريق يرد على كل سؤال يدويًا.

## The solution · الحل

A Telegram bot that answers instantly, in the language the student writes in, from one knowledge base that DAICO controls. It never invents a fact, a date or a link. When a question needs a person (a complaint, a personal case), it hands the chat to the team's dashboard and steps back.

بوت على تيليجرام يرد فورًا بلغة الطالب، من قاعدة معرفة واحدة تتحكم فيها دايكو. لا يخترع معلومة أو تاريخًا أو رابطًا، ويحوّل الحالات التي تحتاج إنسانًا إلى لوحة الفريق.

## Features

| | Feature | What it does |
|---|---|---|
| 💬 | **Arabic & English** | Replies in Saudi colloquial Arabic or English, whichever the student uses |
| 🎙️ | **Voice notes** | Transcribes the voice note and answers it like text |
| 📍 | **Real map pin** | "Where are you?" gets a Telegram location pin for Building 31 |
| 🔗 | **Only real links** | Sends a link only if it is in the knowledge base; everything else is stripped |
| 🤝 | **Human hand-off** | Complaints and personal cases go to the staff dashboard; the bot pauses in that chat |
| 📊 | **Staff dashboard** | Conversations, stats, an AI brief of the week, draft replies, and a one-click quality run |
| 🌐 | **Website** | A bilingual landing page whose every button opens the bot |
| ✅ | **Tested** | 74 automated tests, an end-to-end smoke test, and 54 real questions graded by an AI judge |

## How it works

```mermaid
flowchart LR
    S([Student on Telegram]) -->|message or voice note| W[/telegram/webhook<br/>secret header check/]
    W --> G{Guard<br/>private chat? paused?<br/>duplicate? stale?}
    G -->|voice| T[DevAI speech-to-text]
    T --> C
    G -->|text| C[Build context<br/>rules + knowledge base<br/>+ last turns]
    C --> M[[DeepSeek V4.1 Flash<br/>via DevAI API<br/>returns JSON]]
    M --> K{Checks<br/>invented link or date?<br/>wrong language? menu?}
    K -->|problem: retry once| M
    K -->|ok| A[Act: reply, link,<br/>map pin or hand-off]
    A --> S
    A --> D[(Supabase<br/>encrypted history)]
    D --> DB[Staff dashboard]
```

1. **Telegram** posts each message to the server's webhook, signed with a secret derived from the bot token.
2. The **guard** drops groups, edits, duplicates and old messages, and respects chats that staff have paused.
3. **Voice notes** are turned into text with the DevAI gateway's speech-to-text model.
4. The server builds the **context**: the behaviour prompt, the whole knowledge base and the recent turns of that chat.
5. **DeepSeek V4.1 Flash** (through the DevAI API) answers in strict JSON: `{reply, intent, action, link}`.
6. The **checks** remove anything not grounded in the knowledge base (links, dates), fix formatting, and ask the model again once if the reply is in the wrong language, repeats itself or asks two questions.
7. The bot shows *typing…*, then sends the answer, a link, or a map pin, or hands the chat to staff.

More in **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.

## How it was taught · كيف تعلّم

The model was **not fine-tuned**. It was taught the way you brief a new team member, and then tested:

1. **Facts:** one knowledge base, [`prompt/DAICO-KNOWLEDGE.md`](prompt/DAICO-KNOWLEDGE.md). If it is not in that file, the bot says it doesn't know.
2. **Rules:** a behaviour prompt, [`prompt/DAICO-PROMPT.md`](prompt/DAICO-PROMPT.md): tone, an answer playbook per question type, hard rules and example chats.
3. **Tests:** 54 real student questions in [`src/eval-cases.mjs`](src/eval-cases.mjs), each answered by the bot and scored 0–10 by a second model acting as a strict judge.
4. **Loop:** a question it misses becomes a new fact or rule, then a new test case.

Every prompt the system uses is written out in **[docs/PROMPTS.md](docs/PROMPTS.md)**, and the teaching and testing method in **[docs/TEACHING-AND-EVALUATION.md](docs/TEACHING-AND-EVALUATION.md)**.

## Built with

| Tool | Role |
|---|---|
| **Telegram Bot API** (BotFather) | The chat channel, in webhook mode |
| **DeepSeek V4.1 Flash** | The language model behind every reply |
| **DevAI API** | SDAIA's AI gateway: chat completions and speech-to-text |
| **DevAI** | The development environment where the project was built and tested |
| **Obsidian** | Where the knowledge base and prompt were written and edited as notes |
| **Node.js 22 + Express** | The server (one dependency) |
| **Supabase** | Encrypted storage for chat history, state and dashboard sessions |
| **Render** | Hosting, with a self-ping so the bot never sleeps |
| **Authentica** | One-time codes for staff sign-in to the dashboard |

## Repository map

```
prompt/
  DAICO-PROMPT.md       behaviour: role, tone, answer playbook, JSON format, examples
  DAICO-KNOWLEDGE.md    facts: the only source of truth
src/
  server.mjs            the process: webhook, reply pipeline, dashboard API, quality run, website
  telegram.mjs          Telegram Bot API client, update parsing, HTML formatting
  bot-logic.mjs         pure reply logic: language, cleaning, link and date checks (unit-tested)
  eval-cases.mjs        the 54-question regression set and rule checks
  store.mjs             encrypted key-value store on Supabase (AES-256-GCM)
  auth.mjs              dashboard sign-in: access token or phone one-time codes
  dashboard.html        staff console (one file, no build step)
  site.html             public website (one file, no build step)
tests/                  unit tests and the live conversation-set runner
scripts/
  smoke.mjs             end-to-end test against a fake Telegram API
  supabase-setup.sql    the one table the store needs
docs/                   architecture, prompts, teaching and evaluation, deployment
  media/                screenshots, poster, promo video
```

## Run it

```sh
git clone https://github.com/Mn9p/daico-telegram-agent
cd daico-telegram-agent
npm install
npm test               # 74 offline unit tests
node scripts/smoke.mjs # boots the server against a fake Telegram API and checks the whole path
```

To run the real bot you need a Telegram bot token, DevAI API credentials and a public HTTPS address. Step-by-step deployment on Render with Supabase is in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**; every setting is listed in [`.env.example`](.env.example).

## Changing what the bot knows or says

- **A fact changes:** edit `prompt/DAICO-KNOWLEDGE.md`. Write unknowns as unknown; never invent.
- **The bot should answer differently:** edit `prompt/DAICO-PROMPT.md`.
- Then run the **Quality run** in the dashboard (or `npm run test:live`) and keep the score up.

## Privacy and safety

- The bot never asks for IDs, passwords or personal documents, and never reveals its instructions.
- Chat history is encrypted at rest with AES-256-GCM and kept for 30 days.
- Secrets live only in the hosting environment; this repository holds none.
- Prompt-injection attempts, insults and off-topic requests are part of the test set.

## Team

**Mansour Abahussain** · Software Engineering, King Saud University

**Supervisors:** Dr. Abdulaziz Alrashidi · Dr. Sultan Alsarra

## License

[MIT](LICENSE)
