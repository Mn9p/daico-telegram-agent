// Phone-number sign-in for the staff dashboard, with one-time codes from Authentica
// (https://authentica.sa). Only numbers on the allowlist can sign in; everything else
// still works with the API token (MCP clients, scripts, the "use a token" link).
import { randomBytes, createHash } from 'node:crypto';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

// ---------- pure helpers (unit-tested) ----------

// Any way a Saudi or international number gets typed -> digits with country code.
// "0551234567", "551234567", "+966 55 123 4567", "00966551234567" -> "966551234567".
export function normalizePhone(input, defaultCountry = '966') {
  let d = String(input || '').replace(/[^0-9]/g, '');
  if (!d) return '';
  if (d.startsWith('00')) d = d.slice(2);
  if (defaultCountry === '966') {
    if (/^05\d{8}$/.test(d)) d = '966' + d.slice(1);
    else if (/^5\d{8}$/.test(d)) d = '966' + d;
  }
  if (d.length < 8 || d.length > 15) return '';
  return d;
}

// "966551234567, +966 50 000 0000" -> Set of normalized numbers.
export function parseAllowlist(...lists) {
  const out = new Set();
  for (const list of lists) {
    for (const part of String(list || '').split(/[,;\n]+/)) {
      const p = normalizePhone(part);
      if (p) out.add(p);
    }
  }
  return out;
}

// "+966 55 *** 4567", so the page can say where the code went without echoing the number.
export function maskPhone(digits) {
  const d = String(digits || '');
  if (d.length < 7) return d;
  return `+${d.slice(0, 3)} ${d.slice(3, 5)} *** ${d.slice(-4)}`;
}

// Fixed-window counter: returns { ok, retryInMs } and records the hit when ok.
export function hitLimit(map, key, { max, windowMs, now = Date.now() }) {
  // Expired entries are pruned once the map is large, so a public endpoint cannot
  // grow it without bound from many one-off addresses.
  if (map.size > 5000) {
    for (const [k, v] of map) if (now - v.start >= windowMs) map.delete(k);
  }
  const rec = map.get(key);
  if (!rec || now - rec.start >= windowMs) {
    map.set(key, { start: now, count: 1 });
    return { ok: true, retryInMs: 0 };
  }
  if (rec.count >= max) return { ok: false, retryInMs: windowMs - (now - rec.start) };
  rec.count++;
  return { ok: true, retryInMs: 0 };
}

// Authentica answers send-otp with { success } and verify-otp with { status }.
export function authenticaOk(body) {
  return !!body && (body.status === true || body.success === true);
}

// ---------- Authentica client ----------

export function authenticaClient({ apiKey, baseUrl = 'https://api.authentica.sa/api/v2', method = 'sms', templateId = '' } = {}) {
  const base = String(baseUrl).replace(/\/+$/, '');
  async function call(path, body) {
    const r = await fetch(base + path, {
      method: 'POST',
      headers: { 'X-Authorization': apiKey, Accept: 'application/json', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(15000),
    });
    const j = await r.json().catch(() => ({}));
    return { httpOk: r.ok, status: r.status, body: j };
  }
  return {
    configured: !!apiKey,
    method,
    async sendOtp(phoneDigits) {
      const body = { method, phone: '+' + phoneDigits };
      if (templateId) body.template_id = Number(templateId) || templateId;
      const r = await call('/send-otp', body);
      if (!r.httpOk || !authenticaOk(r.body)) {
        throw new Error(`Authentica send-otp failed (${r.status}): ${String(r.body?.message || r.body?.errors?.[0]?.message || 'no message').slice(0, 160)}`);
      }
      return true;
    },
    async verifyOtp(phoneDigits, otp) {
      const r = await call('/verify-otp', { phone: '+' + phoneDigits, otp: String(otp) });
      if (r.status >= 500) throw new Error(`Authentica verify-otp failed (${r.status})`);
      return r.httpOk && authenticaOk(r.body);
    },
  };
}

// ---------- sessions ----------
// Only a SHA-256 of each session token is kept (in memory and in sessions.json), so the
// file on disk cannot be replayed as a login.

const hash = (t) => createHash('sha256').update(String(t)).digest('hex');

// onSave(sessions) runs after every change, so the caller can keep a copy elsewhere
// (Supabase on hosts whose disk is wiped on restart). Only token hashes are stored.
export function sessionStore(file, ttlMs, { onSave } = {}) {
  let sessions = {};
  try { sessions = JSON.parse(readFileSync(file, 'utf8')) || {}; } catch {}
  const save = () => {
    try {
      const now = Date.now();
      for (const [k, v] of Object.entries(sessions)) if (v.exp <= now) delete sessions[k];
      writeFileSync(file + '.tmp', JSON.stringify(sessions));
      renameSync(file + '.tmp', file);
    } catch (e) {
      console.error('[auth] could not save sessions:', e?.message);
    }
    try { onSave?.({ ...sessions }); } catch {}
  };
  return {
    create(phone) {
      const token = 's_' + randomBytes(24).toString('base64url');
      sessions[hash(token)] = { phone, exp: Date.now() + ttlMs, created: Date.now() };
      save();
      return token;
    },
    get(token) {
      if (!token || !String(token).startsWith('s_')) return null;
      const s = sessions[hash(token)];
      if (!s) return null;
      if (s.exp <= Date.now()) { delete sessions[hash(token)]; return null; }
      return s;
    },
    revoke(token) {
      if (sessions[hash(token)]) { delete sessions[hash(token)]; save(); }
    },
    // Bring back saved sessions (after a restart); expired ones are dropped.
    load(saved) {
      const now = Date.now();
      for (const [k, v] of Object.entries(saved || {})) if (v && Number(v.exp) > now && !sessions[k]) sessions[k] = v;
    },
  };
}
