import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { toTelegramHtml, stripMarks, entryFromUpdate, commandText, webhookSecretFrom, telegramClient } from '../src/telegram.mjs';
import { createKv } from '../src/store.mjs';

test('WhatsApp-style marks become Telegram HTML, and everything else is escaped', () => {
  assert.equal(toTelegramHtml('المركز في *مبنى ٣١* 👇'), 'المركز في <b>مبنى ٣١</b> 👇');
  assert.equal(toTelegramHtml('*Free* for all'), '<b>Free</b> for all');
  assert.equal(toTelegramHtml('a < b & c > d'), 'a &lt; b &amp; c &gt; d');
  assert.equal(toTelegramHtml('<script>x</script>'), '&lt;script&gt;x&lt;/script&gt;');
  // A link keeps its underscores and is never turned into italics.
  assert.equal(toTelegramHtml('اكتب لنا:\nhttps://x.example/a_b_c?d=1&e=2'), 'اكتب لنا:\nhttps://x.example/a_b_c?d=1&amp;e=2');
  assert.equal(toTelegramHtml('_note_ and ~old~'), '<i>note</i> and <s>old</s>');
  // A lone asterisk or an email address is left alone.
  assert.equal(toTelegramHtml('2 * 3 = 6'), '2 * 3 = 6');
  assert.equal(toTelegramHtml('info@daicocenter.com'), 'info@daicocenter.com');
  assert.equal(stripMarks('هذا *مهم* جداً'), 'هذا مهم جداً');
});

const upd = (message, extra = {}) => ({ update_id: 1, message: { message_id: 7, date: 1800000000, chat: { id: 42, type: 'private' }, from: { id: 42, first_name: 'Sara', language_code: 'ar' }, ...message }, ...extra });

test('a Telegram update becomes the entry shape the reply pipeline uses', () => {
  const e = entryFromUpdate(upd({ text: 'وين موقعكم؟' }));
  assert.equal(e.jid, 'tg:42');
  assert.equal(e.id, '42:7');
  assert.equal(e.kind, 'text');
  assert.equal(e.text, 'وين موقعكم؟');
  assert.equal(e.sender, 'Sara');
  assert.equal(e.chatType, 'private');
  assert.equal(e.timestamp, 1800000000);

  const start = entryFromUpdate(upd({ text: '/start' }));
  assert.equal(start.command, 'start');
  assert.equal(commandText(start), 'السلام عليكم');
  assert.equal(commandText({ ...start, langCode: 'en' }), 'hi');
  assert.equal(entryFromUpdate(upd({ text: '/start@DAICOTelegeramBot' })).command, 'start');

  const voice = entryFromUpdate(upd({ voice: { file_id: 'F1', duration: 3 } }));
  assert.equal(voice.kind, 'audio');
  assert.equal(voice.fileId, 'F1');
  assert.equal(entryFromUpdate(upd({ photo: [{ file_id: 'p' }], caption: 'ss' })).kind, 'image');
  assert.equal(entryFromUpdate(upd({ sticker: { file_id: 's' } })).kind, 'sticker');
  assert.equal(entryFromUpdate(upd({ document: { file_id: 'd' } })).kind, 'document');
  assert.equal(entryFromUpdate(upd({ text: 'hi', chat: { id: -100, type: 'supergroup' } })).chatType, 'supergroup');
  const edited = entryFromUpdate({ update_id: 2, edited_message: { message_id: 7, date: 1, edit_date: 5, chat: { id: 42, type: 'private' }, from: { id: 42 }, text: 'x' } });
  assert.equal(edited.edited, true);
  assert.equal(edited.id, '42:7:e');
  assert.equal(entryFromUpdate({ update_id: 3 }), null);
});

test('the webhook secret is stable for a token and safe for Telegram', () => {
  const a = webhookSecretFrom('123:abc', createHash);
  assert.equal(a, webhookSecretFrom('123:abc', createHash));
  assert.notEqual(a, webhookSecretFrom('123:abd', createHash));
  assert.match(a, /^[A-Za-z0-9_-]{32,64}$/);
});

test('telegram client: HTML first, plain text if Telegram rejects the markup, waits on 429', async () => {
  const calls = [];
  let first = true;
  let limited = true;
  const fetchImpl = async (url, opts) => {
    const method = url.split('/').pop();
    const body = JSON.parse(opts.body);
    calls.push({ method, body });
    if (method === 'sendMessage' && body.parse_mode === 'HTML' && first) {
      first = false;
      return { ok: false, status: 400, json: async () => ({ ok: false, description: "Bad Request: can't parse entities" }) };
    }
    if (method === 'getMe' && limited) {
      limited = false;
      return { ok: false, status: 429, json: async () => ({ ok: false, description: 'Too Many Requests', parameters: { retry_after: 0.01 } }) };
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, result: { message_id: 9, username: 'DAICOTelegeramBot' } }) };
  };
  const tg = telegramClient({ token: 'T', fetchImpl, log: () => {} });
  const sent = await tg.sendText(42, 'هلا *والله*');
  assert.equal(sent.message_id, 9);
  assert.equal(calls[0].body.parse_mode, 'HTML');
  assert.equal(calls[0].body.text, 'هلا <b>والله</b>');
  assert.equal(calls[1].body.parse_mode, undefined);
  assert.equal(calls[1].body.text, 'هلا والله');
  const me = await tg.getMe();
  assert.equal(me.username, 'DAICOTelegeramBot');
  assert.equal(telegramClient({ token: '' }), null);
});

// A tiny in-memory Supabase REST (PostgREST) for one key-value table.
function parseIn(v) {
  // in.("a","b\"c") -> ['a', 'b"c']
  const inner = v.slice(4, -1);
  const out = [];
  let i = 0;
  while (i < inner.length) {
    if (inner[i] === ',') { i++; continue; }
    if (inner[i] !== '"') throw new Error('unquoted in() value');
    let j = i + 1, cur = '';
    while (inner[j] !== '"') { if (inner[j] === '\\') j++; cur += inner[j]; j++; }
    out.push(cur);
    i = j + 1;
  }
  return out;
}
function fakeSupabase({ status } = {}) {
  const rows = new Map();
  let calls = 0;
  const match = (filter) => {
    if (filter.startsWith('eq.')) return (k) => k === filter.slice(3);
    if (filter.startsWith('in.')) { const set = new Set(parseIn(filter)); return (k) => set.has(k); }
    if (filter.startsWith('like.')) { const pre = filter.slice(5).replace(/\*$/, ''); return (k) => k.startsWith(pre); }
    throw new Error('bad filter ' + filter);
  };
  const fetchImpl = async (url, opts) => {
    calls++;
    assert.equal(opts.headers.apikey, 'sb_secret_test');
    assert.equal(opts.headers.Authorization, undefined, 'a secret key never goes in Authorization');
    if (status) return { ok: false, status, text: async () => '{}' };
    const u = new URL(url);
    assert.equal(u.pathname, '/rest/v1/daico_store');
    const keyFilter = u.searchParams.get('key');
    let result = null;
    if (opts.method === 'GET') {
      const m = match(keyFilter);
      const cols = u.searchParams.get('select').split(',');
      result = [...rows].filter(([k]) => m(k)).map(([k, v]) => Object.fromEntries(cols.map((c) => [c, c === 'key' ? k : v.value])));
    } else if (opts.method === 'POST') {
      assert.equal(u.searchParams.get('on_conflict'), 'key');
      assert.match(opts.headers.Prefer, /resolution=merge-duplicates/);
      for (const r of JSON.parse(opts.body)) rows.set(r.key, { value: r.value, updated_at: r.updated_at });
    } else if (opts.method === 'DELETE') {
      const m = match(keyFilter);
      for (const k of [...rows.keys()]) if (m(k)) rows.delete(k);
    }
    return { ok: true, status: 200, text: async () => (result ? JSON.stringify(result) : '') };
  };
  return { fetchImpl, rows, calls: () => calls };
}


test('store: off without settings, saves state and history encrypted under its own prefix', async () => {
  assert.equal(createKv({}), null);
  assert.throws(() => createKv({ SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test', STORE_SECRET: 'short' }));
  const up = fakeSupabase();
  const env = { SUPABASE_URL: 'https://abcd.supabase.co', SUPABASE_SECRET_KEY: 'sb_secret_test', STORE_SECRET: 'x'.repeat(40) };
  const kv = createKv(env, { fetchImpl: up.fetchImpl, log: () => {} });
  kv.saveSoon('state', { enabled: true, paused: { 'tg:1': 5 } });
  kv.saveSoon('state', { enabled: false, paused: {} }); // the newest value wins
  kv.saveSoon('inbox', { messages: { 'tg:1': [{ id: '1:1', text: 'سرّي' }] } });
  await kv.flush();
  assert.deepEqual([...up.rows.keys()].sort(), ['daicotg:inbox', 'daicotg:state']);
  for (const { value } of up.rows.values()) assert.doesNotMatch(value, /سرّي|enabled/); // sealed, not plain
  assert.deepEqual(await kv.load('state'), { enabled: false, paused: {} });
  assert.equal((await kv.load('inbox')).messages['tg:1'][0].text, 'سرّي');
  assert.equal(await kv.load('missing'), null);
  // Another bot's rows in the same table are never touched.
  const other = createKv({ ...env, STORE_PREFIX: 'daico' }, { fetchImpl: up.fetchImpl });
  other.saveSoon('inbox', { messages: {} });
  await other.flush();
  assert.equal((await kv.load('inbox')).messages['tg:1'][0].text, 'سرّي');
});
