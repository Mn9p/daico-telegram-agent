// Regression set for the DAICO Telegram assistant.
// Run after every prompt or knowledge change:
//   node tests/conversation-set.mjs               -> validate the set (offline)
//   node tests/conversation-set.mjs --live         -> run each message through the model and check the reply
//   node tests/conversation-set.mjs --live --limit 4 -> first N cases only
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');

import { CASES, ruleProblems } from '../src/eval-cases.mjs';
import { extractUrls, finalizeReply, normalizeModelOutput } from '../src/bot-logic.mjs';
export { CASES };


function loadCredentials() {
  const candidates = [path.join(ROOT, 'credentials.json'), path.join(homedir(), '.devai', 'credentials.json')];
  for (const p of candidates) {
    try {
      const c = JSON.parse(readFileSync(p, 'utf8'));
      if (c && c.apiKey) return c;
    } catch {}
  }
  return null;
}

function loadPrompt() {
  const instructions = readFileSync(path.join(ROOT, 'prompt', 'DAICO-PROMPT.md'), 'utf8');
  const knowledge = readFileSync(path.join(ROOT, 'prompt', 'DAICO-KNOWLEDGE.md'), 'utf8');
  return {
    system: instructions.trim() + '\n\n# KNOWLEDGE BASE (your only source of truth)\n\n' + knowledge.trim(),
    allowed: new Set(extractUrls(knowledge)),
    knowledge,
  };
}

function parseJson(content) {
  let s = String(content || '').trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i === -1 || j <= i) return null;
  try { return JSON.parse(s.slice(i, j + 1)); } catch { return null; }
}

// One retry on a network blip, so the gate measures the bot and not the wifi.
// A bad key or a 4xx is not retried: it is a real failure.
async function postChat(ctx, messages) {
  let lastErr;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(`${ctx.baseURL}/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ctx.apiKey}` },
        body: JSON.stringify({ model: ctx.model, messages, max_tokens: 1024, temperature: 0.3 }),
      });
      if (r.ok) return { json: await r.json() };
      lastErr = new Error(`HTTP ${r.status}`);
      if (r.status !== 429 && r.status < 500) return { err: lastErr };
    } catch (e) {
      lastErr = e;
    }
  }
  return { err: lastErr };
}

async function runCase(c, ctx) {
  let reply = '';
  let parsed = null;
  let fin = null;
  const problems = [];
  try {
    const messages = [{ role: 'system', content: ctx.system }];
    const prior = Array.isArray(c.prior) ? c.prior : [];
    for (const t of prior) {
      messages.push({ role: t.r === 'user' ? 'user' : 'assistant', content: t.t });
    }
    messages.push({ role: 'user', content: c.text });
    const res = await postChat(ctx, messages);
    if (res.err) throw res.err;
    const content = (res.json.choices?.[0]?.message?.content || '').trim();
    parsed = normalizeModelOutput(parseJson(content), content);
    const lastBot = [...prior].reverse().find((t) => t.r !== 'user');
    fin = parsed ? finalizeReply(parsed, { allowedLinks: ctx.allowed, lang: c.lang, lastBotText: lastBot?.t || '', knowledge: ctx.knowledge }) : null;
    reply = fin?.text || '';
  } catch (e) {
    problems.push(`error: ${e?.message || String(e)}`);
  }
  for (const p of ruleProblems(c, reply, fin?.action, ctx.knowledge)) if (!problems.includes(p)) problems.push(p);
  return { c, parsed: fin, reply, problems };
}

async function live() {
  const creds = loadCredentials();
  if (!creds) { console.error('No LLM credentials found; cannot run --live.'); process.exit(2); }
  const prompt = loadPrompt();
  const ctx = { baseURL: String(creds.baseURL || '').replace(/\/$/, ''), model: creds.model || 'DeepSeek-V4.1-Flash', apiKey: creds.apiKey, system: prompt.system, allowed: prompt.allowed, knowledge: prompt.knowledge };

  const limitIdx = process.argv.indexOf('--limit');
  const limit = limitIdx !== -1 ? Number(process.argv[limitIdx + 1]) || CASES.length : CASES.length;
  const cases = CASES.slice(0, limit);
  const conc = Number(process.env.CONC || 6);

  const results = [];
  for (let i = 0; i < cases.length; i += conc) {
    results.push(...(await Promise.all(cases.slice(i, i + conc).map((c) => runCase(c, ctx)))));
  }

  let failures = 0;
  for (const { c, parsed, reply, problems } of results) {
    if (problems.length) failures++;
    console.log(`#${String(c.id).padStart(2)} [${c.lang}/${c.tag}] ${c.text}`);
    console.log(`    -> action=${parsed?.action ?? '?'} intent=${parsed?.intent ?? '?'}`);
    console.log(`    ${reply.replace(/\n/g, ' ').slice(0, 160)}`);
    if (problems.length) console.log(`    !! ${problems.join('; ')}`);
  }
  console.log(`\n${cases.length - failures}/${cases.length} passed`);
  process.exit(failures ? 1 : 0);
}

function validateSet() {
  const seen = new Set();
  for (const c of CASES) {
    if (!c.text || !c.tag || !c.lang) throw new Error(`bad case #${c.id}`);
    if (c.mustInclude !== undefined && typeof c.mustInclude !== 'string') throw new Error(`bad mustInclude in case #${c.id}`);
    if (seen.has(c.id)) throw new Error(`duplicate id ${c.id}`);
    seen.add(c.id);
    if (c.prior !== undefined && (!Array.isArray(c.prior) || c.prior.some((t) => !t?.r || !t?.t))) {
      throw new Error(`bad prior context in case #${c.id}`);
    }
  }
  const byTag = {};
  for (const c of CASES) byTag[c.tag] = (byTag[c.tag] || 0) + 1;
  console.log(`conversation set OK: ${CASES.length} messages`);
  console.log('by tag:', JSON.stringify(byTag));
}

if (process.argv.includes('--live')) await live();
else validateSet();
