import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { normalizePhone, parseAllowlist, maskPhone, hitLimit, authenticaOk, sessionStore } from '../src/auth.mjs';

test('normalizePhone accepts the usual Saudi spellings', () => {
  for (const v of ['0551234567', '551234567', '+966 55 123 4567', '00966551234567', '966-55-123-4567']) {
    assert.equal(normalizePhone(v), '966551234567', v);
  }
});

test('normalizePhone keeps other country codes and rejects junk', () => {
  assert.equal(normalizePhone('+1 825 859 9887'), '18258599887');
  assert.equal(normalizePhone(''), '');
  assert.equal(normalizePhone('12345'), '');
  assert.equal(normalizePhone('abc'), '');
});

test('parseAllowlist merges and normalizes lists', () => {
  const s = parseAllowlist('0551234567, +966 50 000 0000', '');
  assert.deepEqual([...s].sort(), ['966500000000', '966551234567']);
  assert.equal(parseAllowlist('').size, 0);
});

test('maskPhone hides the middle digits', () => {
  assert.equal(maskPhone('966551234567'), '+966 55 *** 4567');
});

test('hitLimit allows max hits per window, then reopens', () => {
  const m = new Map();
  const o = { max: 2, windowMs: 1000 };
  assert.equal(hitLimit(m, 'a', { ...o, now: 0 }).ok, true);
  assert.equal(hitLimit(m, 'a', { ...o, now: 10 }).ok, true);
  const third = hitLimit(m, 'a', { ...o, now: 20 });
  assert.equal(third.ok, false);
  assert.equal(third.retryInMs, 980);
  assert.equal(hitLimit(m, 'a', { ...o, now: 1000 }).ok, true);
});

test('authenticaOk reads both response shapes', () => {
  assert.equal(authenticaOk({ success: true }), true);
  assert.equal(authenticaOk({ status: true }), true);
  assert.equal(authenticaOk({ status: false }), false);
  assert.equal(authenticaOk(null), false);
});

test('sessionStore issues, finds, expires and revokes tokens; disk holds only hashes', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'daico-auth-'));
  const file = path.join(dir, 'sessions.json');
  const store = sessionStore(file, 60_000);
  const t = store.create('966551234567');
  assert.match(t, /^s_/);
  assert.equal(store.get(t).phone, '966551234567');
  assert.equal(store.get('s_wrong'), null);
  assert.equal(store.get('not-a-session'), null);
  assert.ok(!readFileSync(file, 'utf8').includes(t), 'raw token must not be written to disk');
  assert.equal(sessionStore(file, 60_000).get(t).phone, '966551234567', 'survives a restart');
  store.revoke(t);
  assert.equal(store.get(t), null);
  const short = sessionStore(path.join(dir, 's2.json'), -1);
  assert.equal(short.get(short.create('966551234567')), null, 'expired tokens are refused');
});

test('sessions: copied out on every change and restored after a restart', async () => {
  const { sessionStore } = await import('../src/auth.mjs');
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const dir = mkdtempSync(tmpdir() + '/sess-');
  let copy = null;
  const a = sessionStore(dir + '/a.json', 60_000, { onSave: (all) => { copy = all; } });
  const token = a.create('966500000001');
  assert.ok(copy && Object.keys(copy).length === 1);
  assert.ok(!JSON.stringify(copy).includes(token), 'only the hash of the token is kept');
  // A fresh process with an empty disk gets the saved copy back.
  const b = sessionStore(dir + '/b.json', 60_000);
  assert.equal(b.get(token), null);
  b.load(copy);
  assert.equal(b.get(token).phone, '966500000001');
  b.load({ old: { phone: 'x', exp: Date.now() - 1 } });
  assert.equal(Object.keys(copy).length, 1);
});
