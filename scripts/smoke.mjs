// End-to-end smoke test without the internet: a fake Telegram API on :7631, the bot on
// :7632, then one webhook message in. Run with: node scripts/smoke.mjs
import http from 'node:http';
import { spawn } from 'node:child_process';
import { rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { webhookSecretFrom } from '../src/telegram.mjs';

const calls = [];
const fake = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    const method = req.url.split('/').pop();
    calls.push({ method, body: body ? JSON.parse(body) : {} });
    const result = method === 'getMe' ? { id: 1, is_bot: true, username: 'DAICOTelegeramBot', first_name: 'DAICO' }
      : method === 'getWebhookInfo' ? { url: '' }
      : method === 'sendMessage' || method === 'sendLocation' ? { message_id: 100 + calls.length }
      : true;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ ok: true, result }));
  });
}).listen(7631);

const env = { ...process.env, PORT: '7632', HOST: '127.0.0.1', TELEGRAM_BOT_TOKEN: '123:TEST', TELEGRAM_API_BASE: 'http://127.0.0.1:7631', PUBLIC_URL: 'https://daico.example', API_TOKEN: 'tok', DATA_DIR: '/tmp/daico-smoke', LLM_APIKEY: '', LLM_BASEURL: '' };
rmSync(env.DATA_DIR, { recursive: true, force: true }); // start clean: saved history from an earlier run changes the answers
const bot = spawn(process.execPath, ['src/server.mjs'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
let log = '';
bot.stdout.on('data', (d) => (log += d));
bot.stderr.on('data', (d) => (log += d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const get = (p, h = {}) => fetch('http://127.0.0.1:7632' + p, { headers: h });
let failed = 0;
const check = (name, ok) => { console.log(ok ? 'ok  ' : 'FAIL', name); if (!ok) failed++; };

try {
  for (let i = 0; i < 400; i++) { await sleep(250); try { if ((await get('/healthz')).ok) break; } catch {} }
  await sleep(800);
  const h = await (await get('/healthz')).json();
  check('healthz says telegram open', h.telegram?.state === 'open' && h.telegram?.bot === 'DAICOTelegeramBot');
  check('webhook registered with a secret', calls.some((c) => c.method === 'setWebhook' && c.body.url === 'https://daico.example/telegram/webhook' && c.body.secret_token));
  const secret = webhookSecretFrom('123:TEST', createHash);
  const hook = (body, s = secret) => fetch('http://127.0.0.1:7632/telegram/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'x-telegram-bot-api-secret-token': s }, body: JSON.stringify(body) });
  check('webhook without the secret is refused', (await hook({ update_id: 1 }, 'wrong')).status === 401);
  const now = Math.floor(Date.now() / 1000);
  const msg = { update_id: 10, message: { message_id: 5, date: now, chat: { id: 777, type: 'private' }, from: { id: 777, first_name: 'Noura', language_code: 'ar' }, text: 'وين موقعكم؟' } };
  check('webhook accepted', (await hook(msg)).status === 200);
  await hook(msg); // Telegram retry: must not double-answer
  await hook({ update_id: 11, message: { message_id: 6, date: now, chat: { id: -5, type: 'group' }, from: { id: 9 }, text: 'hi' } });
  for (let i = 0; i < 40 && !calls.some((c) => c.method === 'sendMessage'); i++) await sleep(250);
  await sleep(1500);
  const sends = calls.filter((c) => c.method === 'sendMessage');
  check('one reply sent to the private chat (no model: the fallback line)', sends.length === 1 && sends[0].body.chat_id === 777 && /خلل/.test(sends[0].body.text));
  check('typing shown first', calls.some((c) => c.method === 'sendChatAction' && c.body.chat_id === 777));
  check('group message ignored', !sends.some((c) => c.body.chat_id === -5));
  const ov = await (await get('/api/dash/overview?range=24h', { 'x-api-token': 'tok' })).json();
  check('dashboard lists the chat with the student name', ov.chats?.some((c) => c.jid === 'tg:777' && c.name === 'Noura'));
  check('dashboard reports telegram status', ov.bot?.connection === 'open' && ov.bot?.self === '@DAICOTelegeramBot');
  const chat = await (await get('/api/dash/chat?jid=tg:777', { 'x-api-token': 'tok' })).json();
  check('chat transcript has both sides', chat.turns?.some((t) => t.r === 'user') && chat.turns?.some((t) => t.r !== 'user'));
  const send = await fetch('http://127.0.0.1:7632/api/dash/send', { method: 'POST', headers: { 'content-type': 'application/json', 'x-api-token': 'tok' }, body: JSON.stringify({ jid: 'tg:777', text: 'هلا، معك فريق دايكو' }) });
  check('staff reply from the dashboard goes out', send.ok && calls.filter((c) => c.method === 'sendMessage').length === 2);
  check('dashboard API needs the token', (await get('/api/dash/overview')).status === 401);
  const site = await (await get('/')).text();
  check('site links to the bot', site.includes('https://t.me/DAICOTelegeramBot') && !site.includes('{{TG_LINK}}'));
  check('dashboard page served', (await get('/dashboard')).ok);
  check('brand image served', (await get('/brand/daico_mark.png')).ok);
} catch (e) {
  console.log('FAIL', e?.message);
  failed++;
} finally {
  bot.kill('SIGTERM');
  fake.close();
  await sleep(300);
  if (failed) console.log('\n--- server log ---\n' + log.slice(-3000));
  console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
  process.exit(failed ? 1 : 0);
}
