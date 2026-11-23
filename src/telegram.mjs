// Telegram Bot API client and the pure helpers the server needs.
// Official API, so there is no ban risk to manage: the bot can only message people who
// started it, and Telegram's own limits (about 30 messages a second overall, 1 a second
// per chat) are far above what a support bot sends.

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function telegramClient({ token, fetchImpl = globalThis.fetch, apiBase = 'https://api.telegram.org', log = console.error } = {}) {
  if (!token) return null;
  const base = `${apiBase}/bot${token}`;

  async function call(method, body = {}, { timeoutMs = 15_000, retries = 2 } = {}) {
    for (let attempt = 0; ; attempt++) {
      let res;
      try {
        res = await fetchImpl(`${base}/${method}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (e) {
        if (attempt < retries) { await sleep(500 * 2 ** attempt); continue; }
        throw new Error(`Telegram ${method}: ${e?.message || e}`);
      }
      let j = null;
      try { j = await res.json(); } catch {}
      if (j?.ok) return j.result;
      // 429: Telegram says how long to wait. 5xx: back off and try again.
      const wait = Number(j?.parameters?.retry_after) * 1000;
      if (attempt < retries && (res.status === 429 || res.status >= 500)) {
        await sleep(Number.isFinite(wait) && wait > 0 ? Math.min(wait, 30_000) : 1000 * 2 ** attempt);
        continue;
      }
      const err = new Error(`Telegram ${method} failed (${res.status}): ${j?.description || 'no description'}`);
      err.status = res.status;
      err.description = j?.description || '';
      throw err;
    }
  }

  return {
    call,
    getMe: () => call('getMe'),
    setWebhook: (url, secret) => call('setWebhook', {
      url,
      secret_token: secret,
      allowed_updates: ['message', 'edited_message'],
      drop_pending_updates: false,
      max_connections: 20,
    }),
    getWebhookInfo: () => call('getWebhookInfo'),
    setMyCommands: (commands, languageCode) => call('setMyCommands', languageCode ? { commands, language_code: languageCode } : { commands }),
    setMyDescription: (description, languageCode) => call('setMyDescription', languageCode ? { description, language_code: languageCode } : { description }),
    setMyShortDescription: (short_description, languageCode) => call('setMyShortDescription', languageCode ? { short_description, language_code: languageCode } : { short_description }),
    // Plain WhatsApp-style text in, Telegram HTML out. If Telegram rejects the markup,
    // the same words go out as plain text rather than not at all.
    async sendText(chatId, text) {
      try {
        return await call('sendMessage', { chat_id: chatId, text: toTelegramHtml(text), parse_mode: 'HTML', link_preview_options: { is_disabled: true } });
      } catch (e) {
        if (e.status === 400 && /parse|entit|tag/i.test(e.description || '')) {
          log('[telegram] HTML rejected, sending plain text:', e.description);
          return call('sendMessage', { chat_id: chatId, text: stripMarks(text), link_preview_options: { is_disabled: true } });
        }
        throw e;
      }
    },
    sendLocation: (chatId, { latitude, longitude }) => call('sendLocation', { chat_id: chatId, latitude, longitude }),
    typing: (chatId) => call('sendChatAction', { chat_id: chatId, action: 'typing' }, { retries: 0, timeoutMs: 5000 }).catch(() => {}),
    // Voice notes: ask for the file path, then download the bytes (up to 20 MB on the Bot API).
    async downloadFile(fileId) {
      const f = await call('getFile', { file_id: fileId });
      if (!f?.file_path) throw new Error('Telegram getFile returned no file_path');
      const r = await fetchImpl(`${apiBase}/file/bot${token}/${f.file_path}`, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) throw new Error(`Telegram file download failed (${r.status})`);
      return Buffer.from(await r.arrayBuffer());
    },
  };
}

// ---------- formatting ----------
const escapeHtml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The reply pipeline writes WhatsApp-style text: *bold*, _italic_, ~strike~. Telegram's
// HTML mode is the safest way to show the same thing: escape everything, then turn the
// marks back into tags. URLs are left alone so an underscore in a link stays a link.
export function toTelegramHtml(text) {
  const urls = [];
  let s = String(text || '').replace(/https?:\/\/\S+/g, (u) => { urls.push(u); return `\u0000${urls.length - 1}\u0000`; });
  s = escapeHtml(s);
  s = s.replace(/(^|[\s(«"'؀-ۿ])\*([^*\n]+?)\*(?=$|[\s).,!?؟،:;»"'؀-ۿ])/g, '$1<b>$2</b>');
  s = s.replace(/(^|[\s(«"'])_([^_\n]+?)_(?=$|[\s).,!?؟،:;»"'])/g, '$1<i>$2</i>');
  s = s.replace(/(^|[\s(«"'])~([^~\n]+?)~(?=$|[\s).,!?؟،:;»"'])/g, '$1<s>$2</s>');
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => escapeHtml(urls[Number(i)]));
}

export function stripMarks(text) {
  return String(text || '').replace(/(^|\s)[*_~]([^*_~\n]+)[*_~](?=\s|$|[.,!?؟،])/g, '$1$2');
}

// ---------- incoming updates ----------
// One Telegram update -> the same "entry" shape the WhatsApp bot stored, so the reply
// pipeline, dashboard and analytics work unchanged. Chats are keyed "tg:<chat id>".
export function entryFromUpdate(update) {
  const m = update?.message || update?.edited_message;
  if (!m || !m.chat) return null;
  const chatType = m.chat.type;
  const from = m.from || {};
  const name = [from.first_name, from.last_name].filter(Boolean).join(' ') || from.username || '';
  const base = {
    id: `${m.chat.id}:${m.message_id}${update.edited_message ? ':e' : ''}`,
    jid: `tg:${m.chat.id}`,
    chatId: m.chat.id,
    chatType,
    fromMe: false,
    isBot: !!from.is_bot,
    sender: name,
    username: from.username || '',
    langCode: from.language_code || '',
    timestamp: Number(m.edit_date || m.date) || Math.floor(Date.now() / 1000),
    edited: !!update.edited_message,
  };
  if (typeof m.text === 'string') {
    const cmd = /^\/(start|help)(?:@\w+)?(?:\s|$)/i.exec(m.text.trim());
    if (cmd) return { ...base, kind: 'text', text: m.text.trim(), command: cmd[1].toLowerCase() };
    return { ...base, kind: 'text', text: m.text };
  }
  if (m.voice || m.audio) return { ...base, kind: 'audio', text: m.caption || '', fileId: (m.voice || m.audio).file_id };
  if (m.photo) return { ...base, kind: 'image', text: m.caption || '' };
  if (m.video || m.video_note || m.animation) return { ...base, kind: 'video', text: m.caption || '' };
  if (m.sticker) return { ...base, kind: 'sticker', text: '' };
  if (m.document) return { ...base, kind: 'document', text: m.caption || '' };
  if (m.location || m.venue) return { ...base, kind: 'location', text: '' };
  if (m.contact) return { ...base, kind: 'contact', text: '' };
  return { ...base, kind: 'other', text: '' };
}

// What a /start or /help command means to the reply pipeline: a plain greeting in the
// person's language, so the model answers it like any first "hello".
export function commandText(entry) {
  const ar = /^ar/i.test(entry?.langCode || '') || !entry?.langCode;
  return ar ? 'السلام عليكم' : 'hi';
}

// Stable webhook secret from the bot token (letters, digits, _ and - only, as Telegram
// requires), so it survives restarts without another setting.
export function webhookSecretFrom(token, createHash) {
  return createHash('sha256').update('daico-webhook:' + String(token)).digest('base64url').slice(0, 48);
}
