// Saved state in Supabase (free plan), reached over its REST API (PostgREST) with plain
// fetch, so no extra package is needed.
//
// What is saved, in one table (scripts/supabase-setup.sql creates it):
//   - the WhatsApp login (creds + signal keys), so a restart or deploy reconnects without a QR
//   - the chat history (daico_inbox.json), so the dashboard keeps previous chats
//
// The WhatsApp login is full control of the bot's account, so every value is encrypted
// with AES-256-GCM using WHATSAPP_STORE_SECRET before it leaves the server. Without that
// secret the rows are useless, even to someone who can read the database.
//
// Turned on when SUPABASE_URL, SUPABASE_SECRET_KEY and WHATSAPP_STORE_SECRET are all set;
// otherwise the bot keeps using files as before.
import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'node:crypto';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- encryption ----------
export function makeCipher(secret) {
  const key = createHash('sha256').update(String(secret)).digest();
  return {
    seal(text) {
      const iv = randomBytes(12);
      const c = createCipheriv('aes-256-gcm', key, iv);
      const body = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
      return 'v1:' + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
    },
    open(sealed) {
      if (typeof sealed !== 'string' || !sealed.startsWith('v1:')) throw new Error('not a sealed value');
      const raw = Buffer.from(sealed.slice(3), 'base64');
      const d = createDecipheriv('aes-256-gcm', key, raw.subarray(0, 12));
      d.setAuthTag(raw.subarray(12, 28));
      return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
    },
  };
}

// ---------- Supabase REST (PostgREST) key-value table ----------
// A value inside in.(...) is double-quoted, with " and \ escaped, so ids that contain
// commas, dots or colons are matched exactly.
const quote = (v) => '"' + String(v).replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
const chunks = (arr, n) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));

export function supabaseTable({ url, key, table = 'daico_store', fetchImpl = globalThis.fetch, timeoutMs = 10_000, retries = 2 }) {
  const base = `${String(url || '').replace(/\/+$/, '')}/rest/v1/${table}`;
  // New secret keys (sb_secret_...) are not JWTs: they go in the apikey header only.
  // A legacy service_role JWT is also accepted on Authorization.
  const headers = { apikey: key, 'Content-Type': 'application/json', Accept: 'application/json' };
  if (String(key).startsWith('eyJ')) headers.Authorization = `Bearer ${key}`;

  async function request(method, params, { body, prefer } = {}) {
    const qs = new URLSearchParams(params).toString();
    let lastErr;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const r = await fetchImpl(`${base}${qs ? '?' + qs : ''}`, {
          method,
          headers: prefer ? { ...headers, Prefer: prefer } : headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const text = await r.text();
        let data = null;
        try { data = text ? JSON.parse(text) : null; } catch {}
        if (r.status === 401 || r.status === 403) {
          const why = data?.message || data?.msg || data?.error || data?.hint || "";
          throw Object.assign(new Error(`Supabase rejected the key (${r.status}${why ? `: ${why}` : ""}). Check SUPABASE_SECRET_KEY (sb_secret_...) and that SUPABASE_URL is the same project.`), { fatal: true });
        }
        if (r.status === 404 || data?.code === '42P01' || data?.code === 'PGRST205') {
          throw Object.assign(new Error(`Supabase table "${table}" not found. Run scripts/supabase-setup.sql in the SQL Editor.`), { fatal: true });
        }
        if (!r.ok) throw new Error(`Supabase HTTP ${r.status}${data?.message ? `: ${data.message}` : ''}`);
        return data;
      } catch (e) {
        lastErr = e;
        if (e.fatal || attempt === retries) break;
        await sleep(400 * (attempt + 1));
      }
    }
    throw lastErr;
  }

  return {
    // -> Map(key -> value) for the keys that exist
    async getMany(keys) {
      const found = new Map();
      for (const part of chunks(keys, 40)) {
        const rows = await request('GET', { select: 'key,value', key: `in.(${part.map(quote).join(',')})` });
        for (const row of rows || []) found.set(row.key, row.value);
      }
      return found;
    },
    async get(k) {
      const rows = await request('GET', { select: 'value', key: `eq.${k}` });
      return rows?.[0]?.value ?? null;
    },
    async putMany(entries) {
      if (!entries.length) return;
      const now = new Date().toISOString();
      for (const part of chunks(entries, 200)) {
        await request('POST', { on_conflict: 'key' }, {
          body: part.map(([k, value]) => ({ key: k, value, updated_at: now })),
          prefer: 'resolution=merge-duplicates,return=minimal',
        });
      }
    },
    async delMany(keys) {
      for (const part of chunks(keys, 40)) {
        await request('DELETE', { key: `in.(${part.map(quote).join(',')})` }, { prefer: 'return=minimal' });
      }
    },
    async delPrefix(prefix) {
      await request('DELETE', { key: `like.${prefix}*` }, { prefer: 'return=minimal' });
    },
  };
}

// Keep the saved chat history to a sensible size for one row: fewer messages per chat
// first, then fewer chats (the quietest go first).
export function fitInbox(data, maxBytes) {
  const size = (d) => Buffer.byteLength(JSON.stringify(d));
  if (size(data) <= maxBytes) return data;
  const msgs = { ...(data.messages || {}) };
  for (const perChat of [100, 50, 20, 10]) {
    for (const jid of Object.keys(msgs)) msgs[jid] = msgs[jid].slice(-perChat);
    const d = { ...data, messages: msgs };
    if (size(d) <= maxBytes) return d;
  }
  const byRecent = Object.keys(msgs).sort((a, b) => {
    const ta = Number(msgs[a][msgs[a].length - 1]?.timestamp) || 0;
    const tb = Number(msgs[b][msgs[b].length - 1]?.timestamp) || 0;
    return tb - ta;
  });
  let keep = byRecent.length;
  while (keep > 0) {
    keep = Math.floor(keep * 0.7);
    const kept = Object.fromEntries(byRecent.slice(0, keep).map((j) => [j, msgs[j]]));
    const d = { ...data, messages: kept, chats: (data.chats || []).filter((c) => kept[c.id]) };
    if (size(d) <= maxBytes) return d;
  }
  return { ...data, messages: {}, chats: [] };
}

// ---------- the store ----------
// A small encrypted key-value store on Supabase for the bot state and the chat history.
// Render's free plan wipes the disk whenever the service sleeps or restarts, so anything
// that must survive lives here. Each value is AES-256-GCM sealed with STORE_SECRET.
//
// Env: SUPABASE_URL, SUPABASE_SECRET_KEY, STORE_SECRET (32+ random characters), and
// optionally STORE_TABLE (default daico_store) and STORE_PREFIX (default daicotg), so this
// bot can share a Supabase project with another bot without touching its rows.
export function createKv(env = process.env, { fetchImpl, log = console.error } = {}) {
  const url = String(env.SUPABASE_URL || '').trim();
  const key = String(env.SUPABASE_SECRET_KEY || '').trim();
  const secret = String(env.STORE_SECRET || '').trim();
  if (!url || !key || !secret) return null;
  if (secret.length < 32) throw new Error('STORE_SECRET must be at least 32 characters.');
  const prefix = String(env.STORE_PREFIX || 'daicotg').replace(/[^a-z0-9_-]/gi, '') || 'daicotg';
  const db = supabaseTable({ url, key, table: env.STORE_TABLE || 'daico_store', fetchImpl });
  const cipher = makeCipher(secret);
  const MAX_BYTES = Number(env.STORE_MAX_BYTES || 4_000_000);
  const pending = new Map(); // name -> latest value waiting to be written
  const timers = new Map();

  async function load(name) {
    const v = await db.get(`${prefix}:${name}`);
    return v ? JSON.parse(cipher.open(v)) : null;
  }
  async function writeNow(name) {
    if (!pending.has(name)) return;
    let data = pending.get(name);
    pending.delete(name);
    if (name === 'inbox') data = fitInbox(data, MAX_BYTES);
    try {
      await db.putMany([[`${prefix}:${name}`, cipher.seal(JSON.stringify(data))]]);
    } catch (e) {
      log(`[store] could not save ${name}:`, e?.message);
      if (!pending.has(name)) pending.set(name, data); // try again with the next save
    }
  }
  // Coalesce bursts of changes into one write per name every `delayMs`.
  function saveSoon(name, data, delayMs = 1500) {
    pending.set(name, data);
    if (timers.has(name)) return;
    const t = setTimeout(() => { timers.delete(name); writeNow(name); }, delayMs);
    t.unref?.();
    timers.set(name, t);
  }
  async function flush() {
    for (const t of timers.values()) clearTimeout(t);
    timers.clear();
    await Promise.all([...pending.keys()].map(writeNow));
  }
  return { load, saveSoon, flush, describe: () => `Supabase (${new URL(url).host}, prefix ${prefix})` };
}
