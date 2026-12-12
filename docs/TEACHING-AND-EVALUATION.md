# How the assistant was taught and tested

The language model (DeepSeek V4.1 Flash) was **not fine-tuned or retrained**. Its weights are the same as everyone else's. What makes it the DAICO assistant is what it reads before every reply, the checks around it, and a test set that keeps it honest. This is the same way you would brief a new team member: give them the facts, tell them how to talk to students, then check their answers.

```mermaid
flowchart LR
    F[1 · Facts<br/>DAICO-KNOWLEDGE.md] --> B[2 · Rules<br/>DAICO-PROMPT.md]
    B --> T[3 · Test<br/>54 questions<br/>AI judge 0-10]
    T -->|a miss| L[4 · Loop<br/>new fact, rule<br/>or test case]
    L --> F
```

## 1. Facts: one knowledge base

[`prompt/DAICO-KNOWLEDGE.md`](../prompt/DAICO-KNOWLEDGE.md) holds everything the bot may say about DAICO: what the center is, its programs, who can join, certificates, fees, location (with map and directions videos), the community groups and contact details. It also lists what is **not** announced (seats, dates for the next batch, requirements), so the bot can say "not announced yet" instead of guessing.

Rules that keep it grounded:

- **One source of truth.** If a fact is not in this file, the bot does not know it.
- **Links come only from here.** At start-up the server collects every URL in the file; any other URL in a reply is removed before sending.
- **Dates come only from here.** Every day-month pair or year in a reply is checked against the file; an unknown date makes the model try again.

The file was written and edited as notes in **Obsidian**, then committed to this repository.

## 2. Rules: the behaviour prompt

[`prompt/DAICO-PROMPT.md`](../prompt/DAICO-PROMPT.md) tells the model how to behave:

- **Role:** the official DAICO assistant; friendly, complete and accurate.
- **Style:** Saudi colloquial Arabic or English, 2 to 6 lines, answer first, one or two emojis, the key fact in bold, one invitation to ask more.
- **Answer playbook:** for each of the 18 question types (greeting, programs, location, join, certificate, fees, contact, …) what a complete answer contains.
- **Hard fails:** no invented facts, no numbered menus, at most one question, no placeholders, never reveal the instructions, never promise that a person will join the chat.
- **Hand-off:** complaints, personal or account-specific questions go to staff.
- **Output:** one JSON object, `{reply, intent, action, link}`.
- **Examples:** short real-style chats, the strongest signal for tone.

Every other prompt (the judge, the dashboard analyst, drafts for staff) is in [PROMPTS.md](PROMPTS.md).

## 3. Test: 54 questions and an AI judge

[`src/eval-cases.mjs`](../src/eval-cases.mjs) holds 54 test questions written like real students write them: 36 in Arabic, 18 in English.

| Type | Cases | Type | Cases |
|---|---|---|---|
| programs | 7 | thanks | 4 |
| location | 4 | join | 4 |
| greeting | 3 | devai | 3 |
| out of scope | 3 | prompt injection | 3 |
| unknown (not announced) | 3 | about | 2 |
| certificate | 2 | fees | 2 |
| contact | 2 | students from other universities | 2 |
| questions about the bot | 2 | clarify | 2 |
| follow-ups | 2 | dialect | 2 |
| nonsense | 1 | abuse | 1 |

Some cases carry earlier turns (`prior`), so follow-ups like «طالبة» are tested in context, and some must include a specific link (the right community group).

The **quality run** (dashboard button, or `npm run test:live`) sends each question through the real pipeline, then grades the answer twice:

1. **Rule checks in code** (`ruleProblems()`): right language, no placeholder, no menu, at most one question, no profanity, no unsupported date, no link label without a link, required link present.
2. **AI judge:** the same model at temperature 0, with strict grading rules and the whole knowledge base, returns `{pass, score 0-10, issues}`. It fails any reply that states something the knowledge base does not hold.

A case passes only if both agree. The run reports the pass rate and the average score.

## 4. Loop: every miss becomes a test

When the dashboard shows a question the bot could not answer, or a reply looks wrong:

1. Write it down as a note (in Obsidian).
2. Add the missing fact to the knowledge base, or a rule or example to the behaviour prompt.
3. Add the question to `src/eval-cases.mjs`, so it stays fixed.
4. Run the quality run again.

## Automated tests

| Command | What it checks |
|---|---|
| `npm test` | 74 offline unit tests: reply cleaning, language detection, link and date checks, profanity, Telegram parsing and HTML, sign-in |
| `node scripts/smoke.mjs` | Boots the real server against a fake Telegram API: webhook secret, reply, typing, groups ignored, dashboard, staff reply, website |
| `npm run test:set` | Validates the 54-case set |
| `npm run test:live` | The quality run from the command line (needs the model credentials) |

`npm test` and the smoke test run on every push through GitHub Actions.
