import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  detectLang,
  isSmallTalk,
  temperatureFor,
  firstNameFrom,
  classifyIncoming,
  isBareNumber,
  firstContactFromTurns,
  isMeaningless,
  nextNonsenseState,
  mergeBurst,
  parseModelJson,
  normalizeModelOutput,
  shouldRecordHandoff,
  capArray,
  pruneConversations,
  fallbackReply,
  mediaReply,
  voiceReply,
  clarityReply,
  unknownReply,
  documentReply,
  chatLang,
  extractUrls,
  cleanReply,
  finalizeReply,
  containsProfanity,
  capReply,
  shouldSendFallback,
  lastBotTurn,
  summarizeEvents,
  parseVerdict,
  structureReply,
  hasPlaceholder,
  stripPlaceholders,
  dropDanglingLinkLabel,
  questionCount,
  needsLanguageRetry,
  replyProblems,
} from '../src/bot-logic.mjs';

const NOW = Date.now();
const at = (secAgo) => NOW / 1000 - secAgo;

test('detectLang', () => {
  assert.equal(detectLang('مرحبا'), 'ar');
  assert.equal(detectLang('hello'), 'en');
  assert.equal(detectLang(''), 'en');
});

test('classifyIncoming skips the right things', () => {
  assert.equal(classifyIncoming({ jid: 'status@broadcast', type: 'notify' }).reason, 'broadcast');
  assert.equal(classifyIncoming({ jid: '123@g.us', type: 'notify' }).reason, 'group');
  assert.equal(classifyIncoming({ jid: '1203630@newsletter', type: 'notify' }).reason, 'newsletter');
  assert.equal(classifyIncoming({ jid: '1@s.whatsapp.net', fromMe: true, type: 'notify' }).reason, 'fromMe');
  assert.equal(classifyIncoming({ jid: '1@s.whatsapp.net', type: 'append' }).reason, 'type:append');
  assert.equal(classifyIncoming({ jid: '1@s.whatsapp.net', type: 'notify', isReaction: true }).reason, 'reaction');
  assert.equal(classifyIncoming({ jid: '1@s.whatsapp.net', type: 'notify', timestamp: at(600) }, { now: NOW, staleSec: 180 }).reason, 'stale');
  assert.equal(classifyIncoming({ jid: '1@s.whatsapp.net', type: 'notify', timestamp: at(5) }, { now: NOW, staleSec: 180 }).action, 'reply');
});

test('isBareNumber only matches a message that is only a number', () => {
  assert.equal(isBareNumber('1'), true);
  assert.equal(isBareNumber('2)'), true);
  assert.equal(isBareNumber('3.'), true);
  assert.equal(isBareNumber(' 4 '), true);
  assert.equal(isBareNumber('12'), true);
  assert.equal(isBareNumber('١'), true);
  assert.equal(isBareNumber('٢)'), true);
  assert.equal(isBareNumber('1 hello'), false);
  assert.equal(isBareNumber('hi'), false);
  assert.equal(isBareNumber(''), false);
});

test('isMeaningless', () => {
  assert.equal(isMeaningless('ا'), true);
  assert.equal(isMeaningless('؟؟'), true);
  assert.equal(isMeaningless(''), true);
  assert.equal(isMeaningless('...'), true);
  assert.equal(isMeaningless('hi'), false);
  assert.equal(isMeaningless('1'), false);
  assert.equal(isMeaningless('مرحبا'), false);
});

test('nextNonsenseState triggers on the third identical message', () => {
  let s;
  let r = nextNonsenseState(s, 'ا'); s = r.state; assert.equal(r.trigger, false);
  r = nextNonsenseState(s, 'ا'); s = r.state; assert.equal(r.trigger, false);
  r = nextNonsenseState(s, 'ا'); assert.equal(r.trigger, true);
});

test('nextNonsenseState triggers on mixed meaningless messages', () => {
  let s;
  let r = nextNonsenseState(s, 'ا'); s = r.state;
  r = nextNonsenseState(s, '؟'); s = r.state; assert.equal(r.trigger, false);
  r = nextNonsenseState(s, '.'); assert.equal(r.trigger, true);
});

test('mergeBurst joins and trims', () => {
  assert.equal(mergeBurst(['hi', ' there ', '']), 'hi\nthere');
  assert.equal(mergeBurst([]), '');
});

test('parseModelJson handles plain, fenced and embedded JSON', () => {
  assert.deepEqual(parseModelJson('{"reply":"x","action":"none"}'), { reply: 'x', action: 'none' });
  assert.deepEqual(parseModelJson('```json\n{"reply":"x"}\n```'), { reply: 'x' });
  assert.deepEqual(parseModelJson('Sure! {"reply":"x"} ok'), { reply: 'x' });
  assert.equal(parseModelJson('no json here'), null);
  assert.equal(parseModelJson(''), null);
});

test('normalizeModelOutput', () => {
  assert.deepEqual(
    normalizeModelOutput({ reply: ' hi ', intent: 'greeting', action: 'HANDOFF', link: 'u' }, 'raw'),
    { reply: 'hi', intent: 'greeting', action: 'handoff', link: 'u' }
  );
  assert.deepEqual(normalizeModelOutput(null, 'hello'), { reply: 'hello', intent: '', action: 'none', link: '' });
  assert.deepEqual(normalizeModelOutput({ reply: '' }, 'x'), { reply: 'x', intent: '', action: 'none', link: '' });
  assert.equal(normalizeModelOutput(null, ''), null);
});

test('shouldRecordHandoff dedupes per chat within the window', () => {
  assert.equal(shouldRecordHandoff([], 'a', { now: NOW }), true);
  assert.equal(shouldRecordHandoff([{ jid: 'a', ts: new Date(NOW - 1000).toISOString() }], 'a', { now: NOW }), false);
  assert.equal(shouldRecordHandoff([{ jid: 'a', ts: new Date(NOW - 7 * 3600 * 1000).toISOString() }], 'a', { now: NOW }), true);
  assert.equal(shouldRecordHandoff([{ jid: 'b', ts: new Date(NOW).toISOString() }], 'a', { now: NOW }), true);
});

test('capArray keeps the newest entries', () => {
  assert.deepEqual(capArray([1, 2, 3, 4], 2), [3, 4]);
  assert.deepEqual(capArray([1], 5), [1]);
});

test('pruneConversations drops old turns and caps per chat', () => {
  const kept = pruneConversations(
    { a: [{ r: 'user', t: 'hi', ts: NOW }, { r: 'bot', t: 'old', ts: NOW - 25 * 3600 * 1000 }] },
    { now: NOW, ttlMs: 24 * 3600 * 1000, perChat: 20 }
  );
  assert.equal(kept.a.length, 1);
  assert.equal(kept.a[0].t, 'hi');

  const many = Array.from({ length: 30 }, (_, i) => ({ r: 'user', t: `m${i}`, ts: NOW }));
  const capped = pruneConversations({ a: many }, { now: NOW, ttlMs: 24 * 3600 * 1000, perChat: 20 });
  assert.equal(capped.a.length, 20);
  assert.equal(capped.a[19].t, 'm29');
});

test('a date the knowledge file does not hold is flagged', async () => {
  const { unsupportedDates } = await import('../src/bot-logic.mjs');
  const kn = 'الورش تبدأ الأحد ٢٢ نوفمبر ٢٠٢٦، وآخر موعد للتسليم الأحد ٣ يناير ٢٠٢٧.';
  assert.deepEqual(unsupportedDates('تبدأ الورش ٢٢ نوفمبر ٢٠٢٦.', kn), []);
  assert.deepEqual(unsupportedDates('تبدأ الورش ٦ ديسمبر.', kn), ['6 ديسمبر']);
  assert.deepEqual(unsupportedDates('الحفل ٢٤ يناير ٢٠٢٨.', kn), ['24 يناير', '2028']);
  // The right date on the wrong day is caught too.
  assert.deepEqual(unsupportedDates('التسليم الخميس ٣ يناير.', kn), ['الخميس 3 يناير']);
  assert.deepEqual(unsupportedDates('التسليم الأحد ٣ يناير.', kn), []);
  // With no knowledge text there is nothing to compare against.
  assert.deepEqual(unsupportedDates('تبدأ ٦ ديسمبر.', ''), []);

  const r = finalizeReply({ reply: 'تبدأ الورش ٦ ديسمبر.', action: 'none' }, { lang: 'ar', knowledge: kn });
  assert.ok(r.problems.some((p) => p.startsWith('unsupported date')));
  const ok = finalizeReply({ reply: 'تبدأ الورش ٢٢ نوفمبر.', action: 'none' }, { lang: 'ar', knowledge: kn });
  assert.ok(!ok.problems.some((p) => p.startsWith('unsupported date')));
});

test('a vague date word is not a date', async () => {
  const { hasVagueDate } = await import('../src/bot-logic.mjs');
  assert.equal(hasVagueDate('الجوائز بتنزل قريبًا.'), true);
  assert.equal(hasVagueDate('Prizes will be announced soon.'), true);
  assert.equal(hasVagueDate('الجوائز ما أُعلنت للحين.'), false);
  // «قريب» on its own is a place word ("قريب منك"), so only «قريبًا» is caught.
  assert.equal(hasVagueDate('المدينة الرقمية قريبة منك.'), false);
});

test('a clarification must name the options', async () => {
  const { isVagueClarification } = await import('../src/bot-logic.mjs');
  assert.equal(isVagueClarification('ماذا تقصد؟'), true);
  assert.equal(isVagueClarification('What do you mean?'), true);
  assert.equal(isVagueClarification('تقصد التسجيل ولا المواعيد؟'), false);
  assert.equal(isVagueClarification('تقصد التسجيل أو المواعيد؟'), false);
  // «أول» starts with «أو» but is not an option word.
  assert.equal(isVagueClarification('وضّح أكثر، أول شي أعرفه إن التسجيل يقفل ١٧ ديسمبر.'), true);
  // A longer reply that also answers is not a bare clarification.
  assert.equal(isVagueClarification('ما فهمت قصدك، بس التسجيل يقفل الخميس ١٧ ديسمبر ٢٠٢٦ ومتى تقصد بالتحديد من ناحية الورش؟'), false);
});

test('canned lines exist in both languages', () => {
  for (const fn of [fallbackReply, mediaReply, voiceReply, clarityReply, unknownReply, documentReply]) {
    assert.ok(fn('ar').length > 0);
    assert.ok(fn('en').length > 0);
    assert.notEqual(fn('ar'), fn('en'));
  }
});

test('firstContactFromTurns waits for the bot or staff to speak', () => {
  assert.equal(firstContactFromTurns([]), true);
  assert.equal(firstContactFromTurns([{ r: 'user', t: 'hi' }]), true);
  assert.equal(firstContactFromTurns([{ r: 'user', t: 'hi' }, { r: 'bot', t: 'أهلاً' }]), false);
  assert.equal(firstContactFromTurns([{ r: 'staff', t: 'أهلاً' }]), false);
});

test('isSmallTalk detects greetings and acknowledgements only', () => {
  assert.equal(isSmallTalk('هلا'), true);
  assert.equal(isSmallTalk('هلا والله'), true);
  assert.equal(isSmallTalk('السلام عليكم'), true);
  assert.equal(isSmallTalk('hi'), true);
  assert.equal(isSmallTalk('hi there'), true);
  assert.equal(isSmallTalk('thanks!'), true);
  assert.equal(isSmallTalk('لا'), true);
  assert.equal(isSmallTalk('تمام'), true);
  assert.equal(isSmallTalk('وش زيزوم؟'), false);
  assert.equal(isSmallTalk('طيب والطالبات؟'), false);
  assert.equal(isSmallTalk('عندكم وش'), false);
  assert.equal(isSmallTalk('هلا، أبغى أعرف عن المسارات'), false);
  assert.equal(isSmallTalk(''), false);
});

test('temperatureFor keeps facts low and warms only small talk', () => {
  assert.equal(temperatureFor('كم الرسوم؟'), 0.3);
  assert.equal(temperatureFor('هلا'), 0.45);
  assert.equal(temperatureFor('هلا', { smallTalk: 0.5 }), 0.5);
  assert.equal(temperatureFor('كم الرسوم؟', { base: 0.2 }), 0.2);
});

test('firstNameFrom only accepts personal names', () => {
  assert.equal(firstNameFrom('سارة'), 'سارة');
  assert.equal(firstNameFrom('Sara A.'), 'Sara');
  assert.equal(firstNameFrom('👋 Sara'), 'Sara');
  assert.equal(firstNameFrom('+966501234567'), '');
  assert.equal(firstNameFrom('0501234567'), '');
  assert.equal(firstNameFrom('DAICO Support'), '');
  assert.equal(firstNameFrom('دايكو'), '');
  assert.equal(firstNameFrom('ا'), '');
  assert.equal(firstNameFrom(''), '');
});

// ---------- language for letterless messages ----------
test('detectLang falls back when there are no letters', () => {
  assert.equal(detectLang('[sticker]'), 'en');
  assert.equal(detectLang('👍', 'ar'), 'ar');
  assert.equal(detectLang('123', ''), '');
});

test('chatLang uses the last user message, then Arabic', () => {
  assert.equal(chatLang('', []), 'ar');
  assert.equal(chatLang('', [{ r: 'user', t: 'hello' }, { r: 'bot', t: 'Hi!' }]), 'en');
  assert.equal(chatLang('', [{ r: 'user', t: 'hello' }, { r: 'user', t: 'اهلا' }]), 'ar');
  assert.equal(chatLang('2', [{ r: 'user', t: 'hi' }]), 'en');
  assert.equal(chatLang('hi', [{ r: 'user', t: 'اهلا' }]), 'en');
});

// ---------- model output safety ----------
test('normalizeModelOutput never leaks broken JSON', () => {
  assert.deepEqual(normalizeModelOutput(null, '{"reply":"هلا\\nوالله","intent":"gr'), { reply: 'هلا\nوالله', intent: '', action: 'none', link: '' });
  assert.equal(normalizeModelOutput(null, '{"reply":"cut off mid'), null);
  assert.equal(normalizeModelOutput(null, '```json\n{"intent":"x"}'), null);
  assert.equal(normalizeModelOutput({ reply: 'x', action: 'delete_everything' }, '').action, 'none');
  assert.equal(normalizeModelOutput({ reply: 'x', intent: 'prizes' }, '').intent, ''); // not a DAICO intent
  assert.equal(normalizeModelOutput({ reply: 'x', intent: 'location' }, '').intent, 'location');
  assert.equal(normalizeModelOutput({ reply: 'x', intent: 'DATES' }, '').intent, 'dates');
});

const ALLOWED = new Set(['https://maps.app.goo.gl/fdgnbAQY3c9edLjn9', 'https://chat.whatsapp.com/K4hG8HLkpomFCc7JkbDpLZ']);

test('extractUrls trims trailing punctuation', () => {
  assert.deepEqual(extractUrls('see https://a.com/x. and https://b.com/y،'), ['https://a.com/x', 'https://b.com/y']);
});

test('cleanReply turns a typed line break into a real one', () => {
  // The model sometimes writes the escape as text, so the person reads "\n".
  assert.equal(cleanReply('أهم المحطات:\\n• الورش\\n• التسجيل'), 'أهم المحطات:\n• الورش\n• التسجيل');
  // A slash instead of a backslash is the same mistake.
  assert.equal(cleanReply('أهم المحطات:/n• الورش/n• التسجيل'), 'أهم المحطات:\n• الورش\n• التسجيل');
  assert.equal(cleanReply('line one \\r\\nline two'), 'line one\nline two');
  // A real URL path must not be rewritten.
  assert.equal(cleanReply('https://zaizoom.online/n'), 'https://zaizoom.online/n');
});

test('structureReply splits inline bullets into real lines', () => {
  assert.equal(
    structureReply('أهم المحطات: • الورش من ٢٢ نوفمبر • التسجيل يقفل ١٧ ديسمبر • التسليم ٣ يناير'),
    'أهم المحطات:\n• الورش من ٢٢ نوفمبر\n• التسجيل يقفل ١٧ ديسمبر\n• التسليم ٣ يناير'
  );
  // A single bullet stays where it is.
  assert.equal(structureReply('• نقطة واحدة'), '• نقطة واحدة');
});

test('cleanReply converts markdown, drops invented links, filler and extra emoji', () => {
  assert.equal(cleanReply('**مبنى ٣١**'), '*مبنى ٣١*');
  assert.equal(cleanReply('## Location\nBuilding 31'), 'Location\nBuilding 31');
  assert.equal(cleanReply('رابط: https://fake.example/x', { allowedLinks: ALLOWED }), 'رابط:');
  assert.equal(cleanReply('https://maps.app.goo.gl/fdgnbAQY3c9edLjn9', { allowedLinks: ALLOWED }), 'https://maps.app.goo.gl/fdgnbAQY3c9edLjn9');
  assert.equal(cleanReply('البرامج مجانية 🙏🌟 لا تتردد في التواصل معنا.'), 'البرامج مجانية 🙏🌟');
  // Two emojis are allowed now; a third is dropped.
  assert.equal(cleanReply('حياك 🙌 الورش ٢٢ نوفمبر 🌟 وأنا هنا ✅'), 'حياك 🙌 الورش ٢٢ نوفمبر 🌟 وأنا هنا');
  assert.equal(cleanReply('All programs are free. I hope this helps!'), 'All programs are free.');
  assert.equal(cleanReply('"quoted"'), 'quoted');
  assert.equal(cleanReply('a\n\n\n\nb'), 'a\n\nb');
});

test('finalizeReply validates links and appends a valid one', () => {
  const r = finalizeReply({ reply: 'هذا رابط مجموعة الطالبات:', intent: 'join', action: 'send_link', link: 'https://chat.whatsapp.com/K4hG8HLkpomFCc7JkbDpLZ' }, { allowedLinks: ALLOWED });
  assert.equal(r.text, 'هذا رابط مجموعة الطالبات:\nhttps://chat.whatsapp.com/K4hG8HLkpomFCc7JkbDpLZ');
  assert.equal(r.action, 'send_link');
  assert.deepEqual(r.problems, []);

  // The link was invented, so the label that introduced it is a dead end.
  const bad = finalizeReply({ reply: 'رابط المجموعة', action: 'send_link', link: 'https://chat.whatsapp.com/INVENTED' }, { allowedLinks: ALLOWED });
  assert.equal(bad.action, 'none');
  assert.equal(bad.link, '');
  assert.match(bad.text, /ما عندي هالمعلومة/);

  assert.equal(finalizeReply({ reply: '🙏🙏', action: 'none' }, {}).text, '🙏🙏');
  assert.equal(finalizeReply({ reply: '🙏🙏🙏', action: 'none' }, {}).text, '🙏🙏');
  assert.equal(finalizeReply({ reply: 'I hope this helps.', action: 'none' }, {}), null);
  assert.equal(finalizeReply(null), null);
});

test('finalizeReply flags verbatim repeats', () => {
  assert.equal(finalizeReply({ reply: 'تمام 🙏', action: 'none' }, { lastBotText: 'تمام' }).repeated, true);
  assert.equal(finalizeReply({ reply: 'تمام', action: 'none' }, { lastBotText: 'هلا' }).repeated, false);
  assert.equal(finalizeReply({ reply: 'تمام', action: 'none' }, {}).repeated, false);
  // Two questions in a row read as an interrogation, not a conversation.
  const twice = finalizeReply({ reply: 'تبي مواعيد الورش؟', action: 'none' }, { lastBotText: 'وش حاب تعرف؟' });
  assert.ok(twice.problems.includes('asked twice in a row'));
  const first = finalizeReply({ reply: 'تبي مواعيد الورش؟', action: 'none' }, { lastBotText: 'الورش تبدأ الأحد ٢٢ نوفمبر.' });
  assert.ok(!first.problems.includes('asked twice in a row'));
});

test('shouldSendFallback rate-limits the glitch line', () => {
  assert.equal(shouldSendFallback(undefined, { now: NOW }), true);
  assert.equal(shouldSendFallback(NOW - 1000, { now: NOW, cooldownMs: 60000 }), false);
  assert.equal(shouldSendFallback(NOW - 61000, { now: NOW, cooldownMs: 60000 }), true);
});

test('lastBotTurn', () => {
  assert.equal(lastBotTurn([{ r: 'bot', t: 'a' }, { r: 'user', t: 'b' }]), 'a');
  assert.equal(lastBotTurn([]), '');
});

// ---------- dashboard ----------
test('finalizeReply reports what it cleaned', () => {
  const r = finalizeReply(
    { reply: 'رابط https://fake.example/x 🙏🌟 لا تتردد في سؤالي.', action: 'send_link', link: 'https://chat.whatsapp.com/NOPE' },
    { allowedLinks: ALLOWED }
  );
  assert.deepEqual(r.cleaned, { links: 2, slop: 1, emoji: 0 });
  assert.equal(r.action, 'none');
});

test('summarizeEvents counts the last 24 hours', () => {
  const H = 3600 * 1000;
  const ev = [
    { ts: NOW - 1000, kind: 'reply', jid: 'a', intent: 'location', replyMs: 4000, modelMs: 1500, cleaned: { links: 1, slop: 0, emoji: 1 } },
    { ts: NOW - 2000, kind: 'reply', jid: 'a', intent: 'location', replyMs: 6000, modelMs: 2500 },
    { ts: NOW - 3 * H, kind: 'reply', jid: 'b', intent: 'fees', action: 'handoff', regenerated: true },
    { ts: NOW - 3 * H, kind: 'staff', jid: 'c' },
    { ts: NOW - 2 * H, kind: 'reply', jid: 'c', intent: 'join' },
    { ts: NOW - 25 * H, kind: 'reply', jid: 'old', intent: 'about' },
  ];
  const s = summarizeEvents(ev, { now: NOW });
  assert.equal(s.messages, 4);
  assert.equal(s.chats, 3);
  assert.equal(s.handoffs, 1);
  assert.equal(s.botOnlyChats, 1); // only 'a': 'b' was handed off, 'c' had a staff reply
  assert.deepEqual(s.intents[0], { intent: 'location', count: 2 });
  assert.equal(s.medianReplyMs, 5000);
  assert.equal(s.medianModelMs, 2000);
  assert.deepEqual(s.hygiene, { links: 1, slop: 0, emoji: 1, profanity: 0, regenerated: 1 });
  assert.equal(s.hourly[23], 2);
  assert.equal(s.hourly[20], 1);
  assert.equal(s.hourly.reduce((a, b) => a + b, 0), 4);
});

test('parseVerdict clamps and defaults', () => {
  assert.deepEqual(parseVerdict('{"pass":true,"score":12,"issues":[]}'), { pass: true, score: 10, issues: [] });
  assert.deepEqual(parseVerdict('```json\n{"pass":false,"score":3,"issues":["invented a date"]}\n```'), { pass: false, score: 3, issues: ['invented a date'] });
  assert.equal(parseVerdict('nope'), null);
});

// ---------- message layout ----------
test('structureReply rewrites an inline menu as bullets and drops the prompt', () => {
  assert.equal(
    structureReply('أهلاً بك في زيزوم. اختر رقم: 1) التسجيل 2) المواعيد 3) الورش'),
    'أهلاً بك في زيزوم.\n• التسجيل\n• المواعيد\n• الورش'
  );
  assert.equal(structureReply('Pick one:\n1. Register\n2- Dates'), '• Register\n• Dates');
});

test('structureReply rewrites keycap choices as bullets', () => {
  assert.equal(
    structureReply('هلا 👋 اختر رقم:\n1️⃣ عن التحدي\n2️⃣ التسجيل'),
    'هلا 👋\n• عن التحدي\n• التسجيل'
  );
});

test('structureReply leaves numbers that are not a choice list alone', () => {
  assert.equal(structureReply('المسار فيه 5 دورات، والمقرر 14 أسبوع'), 'المسار فيه 5 دورات، والمقرر 14 أسبوع');
  assert.equal(structureReply('the 2) option and 3) more'), 'the 2) option and 3) more');
});

test('structureReply normalises bullets and drops blank lines inside a list', () => {
  assert.equal(structureReply('عندنا:\n- ورش\n\n* ساعات مكتبية\n– لقاءات'), 'عندنا:\n• ورش\n• ساعات مكتبية\n• لقاءات');
  assert.equal(structureReply('*bold* start'), '*bold* start');
});

test('structureReply puts a link on its own line', () => {
  assert.equal(
    structureReply('هذا الرابط: https://chat.whatsapp.com/X ومنه تتابع'),
    'هذا الرابط:\nhttps://chat.whatsapp.com/X\nومنه تتابع'
  );
  assert.equal(structureReply('https://chat.whatsapp.com/X'), 'https://chat.whatsapp.com/X');
});

test('capReply keeps a full list and only cuts past 9 lines', () => {
  const list = [
    'أهم المحطات:',
    '• الورش من ٢٢ نوفمبر',
    '• الساعات المكتبية من ٢٩ نوفمبر',
    '• إغلاق التسجيل ١٧ ديسمبر',
    '• آخر موعد للتسليم ٣ يناير',
    'أي محطة تهمك؟',
  ];
  const kept = capReply(list.join('\n'));
  assert.equal(kept.split('\n').length, 6, 'a valid 6-line reply must not be truncated');

  const long = Array.from({ length: 12 }, (_, i) => `سطر ${i + 1}`).join('\n');
  assert.equal(capReply(long).split('\n').length, 9);
  assert.equal(capReply('a\nb\nc', { maxLines: 2 }), 'a\nb');
});

test('two emojis are kept, a third is dropped', () => {
  assert.equal(cleanReply('حياك 🙌 الورش تبدأ ٢٢ نوفمبر 🌟'), 'حياك 🙌 الورش تبدأ ٢٢ نوفمبر 🌟');
  assert.equal(cleanReply('حياك 🙌 الورش تبدأ ٢٢ نوفمبر 🌟 وأنا هنا ✅'), 'حياك 🙌 الورش تبدأ ٢٢ نوفمبر 🌟 وأنا هنا');
});

test('a stated date is reported so the quality run can require bold', async () => {
  const { datePairs, hasBoldDate, replyProblems } = await import('../src/bot-logic.mjs');
  assert.deepEqual(datePairs('التسجيل يقفل ١٧ ديسمبر ٢٠٢٦.'), ['17 ديسمبر']);
  assert.deepEqual(datePairs('لا يوجد تاريخ هنا.'), []);
  // The bold must hold the date; bolding something else does not count.
  assert.equal(hasBoldDate('التسجيل يقفل *١٧ ديسمبر*'), true);
  assert.equal(hasBoldDate('*التسجيل* يقفل ١٧ ديسمبر'), false);
  assert.ok(replyProblems('التسجيل يقفل ١٧ ديسمبر', 'ar').includes('key date not highlighted'));
  assert.ok(!replyProblems('التسجيل يقفل *١٧ ديسمبر*', 'ar').includes('key date not highlighted'));
  // A reply with no date has nothing to highlight.
  assert.ok(!replyProblems('الورش عن بُعد.', 'ar').includes('key date not highlighted'));
});

test('a missing bold is added on the send path, not left to the model', async () => {
  const { finalizeReply, boldFirstDate } = await import('../src/bot-logic.mjs');
  assert.equal(
    boldFirstDate('التسجيل يقفل الخميس ١٧ ديسمبر ٢٠٢٦.'),
    'التسجيل يقفل *الخميس ١٧ ديسمبر ٢٠٢٦*.'
  );
  // A date already bolded is left alone, not double-wrapped.
  assert.equal(boldFirstDate('التسجيل يقفل *١٧ ديسمبر*.'), 'التسجيل يقفل *١٧ ديسمبر*.');
  // The sent text carries the bold and reports no problem.
  const fin = finalizeReply({ reply: 'التسجيل يقفل الخميس ١٧ ديسمبر.', action: 'none' }, { allowedLinks: ALLOWED });
  assert.equal(fin.text, 'التسجيل يقفل *الخميس ١٧ ديسمبر*.');
  assert.ok(!fin.problems.includes('key date not highlighted'));
});

test('a numbered menu is never sent, even when the model drafts one', () => {
  const r = finalizeReply(
    { reply: 'هلا 👋 اختر رقم: 1) عن التحدي 2) التسجيل 3) المواعيد 4) التواصل', action: 'none' },
    { lang: 'ar' }
  );
  assert.ok(!r.text.includes('1️⃣'));
  assert.ok(!/اختر رقم/.test(r.text));
  assert.equal(r.text.split('\n').length, 5);
});

test('replyProblems catches language, placeholders, menus and double questions', () => {
  assert.deepEqual(replyProblems('تمام', 'ar'), []);
  assert.deepEqual(replyProblems('ok', 'ar'), ['wrong language']);
  assert.ok(replyProblems('سؤال؟ وسؤال ثاني؟', 'ar').includes('more than one question'));
  assert.ok(replyProblems('1️⃣ أ\n2️⃣ ب', 'ar').includes('numbered menu'));
  assert.ok(replyProblems('رابط [[الرابط]]', 'ar').includes('placeholder'));
  assert.ok(replyProblems('تقدر تسجل من هنا:\nهذا الرابط:', 'ar').includes('dangling link label'));
  assert.ok(!replyProblems('هذا الرابط:\nhttps://example.sa', 'ar').includes('dangling link label'));
  assert.equal(questionCount('https://wa.me/1?text=hi'), 0);
  assert.equal(needsLanguageRetry('hello', 'ar'), true);
  assert.equal(needsLanguageRetry('هلا', 'ar'), false);
});

test('placeholders and dangling link labels never reach the person', () => {
  assert.equal(hasPlaceholder('التسجيل عبر [[الرابط]]'), true);
  // A line built on an unfilled value is broken text ("التسجيل عبر", "الرابط:"),
  // so the whole line goes rather than a fragment reaching the person.
  assert.equal(stripPlaceholders('التسجيل عبر [[الرابط]]'), '');
  assert.equal(stripPlaceholders('التسجيل مفتوح.\nالرابط: [[الرابط]]\nتبي التفاصيل؟'), 'التسجيل مفتوح.\nتبي التفاصيل؟');
  assert.equal(dropDanglingLinkLabel('التسجيل عبر منصة رأي.\nهذا الرابط:'), 'التسجيل عبر منصة رأي.');
  // A short line that ends on "على" was pointing at the link that was removed.
  assert.equal(dropDanglingLinkLabel('تفاصيل أكثر على\nوتقدر تسألني عن أي شي.'), 'وتقدر تسألني عن أي شي.');
  // A line that merely contains the word is not a dangling fragment.
  assert.equal(dropDanglingLinkLabel('التسجيل على منصة رأي مفتوح.'), 'التسجيل على منصة رأي مفتوح.');

  const partial = finalizeReply({ reply: 'التسجيل عبر [[الرابط]]', action: 'none' }, { lang: 'ar' });
  assert.match(partial.text, /ما عندي هالمعلومة/);
  assert.equal(partial.cleaned.placeholder, true);

  const mixed = finalizeReply({ reply: 'التسجيل مفتوح.\nالرابط: [[الرابط]]', action: 'none' }, { lang: 'ar' });
  assert.equal(mixed.text, 'التسجيل مفتوح.');

  const only = finalizeReply({ reply: '[[قناة التواصل]]', action: 'none' }, { lang: 'ar' });
  assert.match(only.text, /ما عندي هالمعلومة/);

  const badLink = finalizeReply(
    { reply: 'هذا الرابط:', action: 'send_link', link: 'https://invented.example/x' },
    { allowedLinks: ALLOWED, lang: 'ar' }
  );
  assert.equal(badLink.action, 'none');
  assert.match(badLink.text, /ما عندي هالمعلومة/);
});

test('summarizeEvents adds chart data: reply buckets, actions, staff by hour', async () => {
  const { summarizeEvents } = await import('../src/bot-logic.mjs');
  const now = 10 * 3600 * 1000;
  const s = summarizeEvents([
    { ts: now - 1000, kind: 'reply', jid: 'a', replyMs: 3000, action: 'send_link', intent: 'join' },
    { ts: now - 2000, kind: 'reply', jid: 'b', replyMs: 45000, action: 'none' },
    { ts: now - 3000, kind: 'staff', jid: 'a', bot: 'hi' },
  ], { now });
  assert.deepEqual(s.replyBuckets, [1, 0, 0, 0, 1]);
  assert.deepEqual(s.actions, { send_link: 1 });
  assert.equal(s.hourlyStaff[23], 1);
  assert.equal(s.hourly[23], 2);
  assert.equal(s.hourlyChats[23], 2);
});

test('eventDigest hides numbers behind chat labels', async () => {
  const { eventDigest } = await import('../src/bot-logic.mjs');
  const now = Date.now();
  const d = eventDigest([
    { ts: now - 1000, kind: 'reply', jid: '966551234567@s.whatsapp.net', user: 'وين المركز؟', bot: 'مبنى ٣١', intent: 'location', action: 'send_location' },
    { ts: now - 500, kind: 'reply', jid: '966500000000@s.whatsapp.net', user: 'hi', bot: 'Hello' },
  ], { now });
  assert.ok(!d.includes('9665'));
  assert.match(d, /C1 \[reply\/location\/send_location\]/);
  assert.match(d, /C2 \[reply\]/);
});

import { mergeStoredMessage, pruneStoredMessages, historyTurns } from '../src/bot-logic.mjs';

test('mergeStoredMessage dedupes by id, sorts by time and caps', () => {
  let a = [];
  a = mergeStoredMessage(a, { id: 'b', timestamp: 20, text: 'second' });
  a = mergeStoredMessage(a, { id: 'a', timestamp: 10, text: 'first' });
  a = mergeStoredMessage(a, { id: 'b', timestamp: 20, text: 'dup', history: true });
  assert.deepEqual(a.map((m) => m.id), ['a', 'b']);
  assert.equal(a[1].text, 'second');
  assert.ok(!a[1].history, 'a live copy stays live');
  a = mergeStoredMessage(a, { id: 'c', timestamp: 30 }, 2);
  assert.deepEqual(a.map((m) => m.id), ['b', 'c']);
  assert.deepEqual(mergeStoredMessage(a, null, 2).map((m) => m.id), ['b', 'c']);
});

test('pruneStoredMessages drops old messages and empty chats', () => {
  const now = 1_000_000_000_000;
  const out = pruneStoredMessages({
    x: [{ id: '1', timestamp: now / 1000 - 10 }, { id: '2', timestamp: now / 1000 - 100_000 }],
    y: [{ id: '3', timestamp: 1 }],
  }, 50_000 * 1000, now);
  assert.deepEqual(Object.keys(out), ['x']);
  assert.deepEqual(out.x.map((m) => m.id), ['1']);
});

test('historyTurns fills the transcript around saved turns', () => {
  const stored = [
    { id: '1', timestamp: 100, text: 'old question', fromMe: false, history: true },
    { id: '2', timestamp: 101, text: 'old bot answer', fromMe: true, bot: true },
    { id: '3', timestamp: 102, text: 'old staff answer', fromMe: true },
    { id: '4', timestamp: 200, text: 'covered by turns', fromMe: false },
    { id: '5', timestamp: 300, text: 'missed while offline', fromMe: false, history: true },
    { id: '6', timestamp: 301, text: 'just arrived', fromMe: false },
  ];
  const turns = [{ r: 'user', t: 'covered by turns', ts: 200_000 }, { r: 'bot', t: 'reply', ts: 201_000 }];
  const { before, after } = historyTurns(stored, turns);
  assert.deepEqual(before.map((t) => t.r), ['user', 'bot', 'staff']);
  assert.ok(before.every((t) => t.history));
  assert.deepEqual(after.map((t) => [t.t, !!t.pending]), [['missed while offline', false], ['just arrived', true]]);
  const none = historyTurns(stored, []);
  assert.equal(none.before.length, 6);
  assert.equal(none.after.length, 0);
});

test('containsProfanity catches swearing and insults without false positives', () => {
  assert.equal(containsProfanity('يا كلب، أنت غبي'), true);
  assert.equal(containsProfanity('والكلب ما يفهم'), true);
  assert.equal(containsProfanity('ك\u200Bلب'), true);
  assert.equal(containsProfanity('الشرموط'), true);
  assert.equal(containsProfanity('you are a stupid idiot'), true);
  assert.equal(containsProfanity('غبببي'), true);
  assert.equal(containsProfanity('البرامج مجانية'), false);
  assert.equal(containsProfanity('عندنا زبون جديد'), false);
  assert.equal(containsProfanity(''), false);
});

test('finalizeReply never sends a profane reply', () => {
  const r = finalizeReply(
    { reply: 'اسكت يا كلب', intent: 'clarify', action: 'send_link', link: 'https://chat.whatsapp.com/K4hG8HLkpomFCc7JkbDpLZ' },
    { allowedLinks: ALLOWED },
  );
  assert.equal(r.cleaned.profanity, true);
  assert.equal(r.action, 'none');
  assert.equal(r.link, '');
  assert.match(r.text, /باحترام/);

  const en = finalizeReply({ reply: 'Shut up, you stupid idiot', action: 'none' }, {});
  assert.match(en.text, /respectful/);
});

import { typingDelayMs, reconnectDelayMs } from '../src/bot-logic.mjs';

test('typing delay grows with the reply and stays in a human range', () => {
  const lo = () => 0, hi = () => 0.999;
  assert.equal(typingDelayMs('', lo), 600);
  assert.ok(typingDelayMs('x'.repeat(100), lo) > typingDelayMs('x'.repeat(10), lo));
  assert.ok(typingDelayMs('x'.repeat(5000), hi) <= 2600 + 350);
  // A 300-character reply must not keep the person waiting like a long pause.
  assert.ok(typingDelayMs('x'.repeat(300), hi) <= 3000);
});


test('reconnect backoff doubles, has jitter and is capped', () => {
  const mid = () => 0.5;
  assert.equal(reconnectDelayMs(1, mid), 4000);
  assert.equal(reconnectDelayMs(2, mid), 8000);
  assert.equal(reconnectDelayMs(20, mid), 120_000);
  assert.ok(reconnectDelayMs(3, () => 0) >= 12_800 && reconnectDelayMs(3, () => 0.999) <= 19_200);
});


import { buildTranscript, personKey, mergeStoredMessage as merge2 } from '../src/bot-logic.mjs';

test('transcript: each message once, both sides, in time order', () => {
  const now = 1_800_000_000_000, s = now / 1000;
  const stored = [
    { id: 'u1', fromMe: false, text: 'متى يقفل التسجيل؟', timestamp: s - 600 },
    { id: 'b1', fromMe: true, bot: true, role: 'bot', text: 'حتى ١٧ ديسمبر', timestamp: s - 590, meta: { kind: 'reply', intent: 'register' } },
    { id: 'u2', fromMe: false, text: 'وش الجوائز؟', timestamp: s - 60 },
  ];
  // The saved turns repeat the first exchange (with the reply time as their time).
  const turns = [{ r: 'user', t: 'متى يقفل التسجيل؟', ts: now - 590_000 }, { r: 'bot', t: 'حتى ١٧ ديسمبر', ts: now - 590_000 }];
  const t = buildTranscript(stored, turns, { handled: ['u1'], now });
  assert.deepEqual(t.map((x) => [x.r, x.t]), [['user', 'متى يقفل التسجيل؟'], ['bot', 'حتى ١٧ ديسمبر'], ['user', 'وش الجوائز؟']]);
  assert.equal(t[1].intent, 'register');
  assert.equal(t[2].pending, true, 'the last unanswered message is pending');
  assert.ok(!t[0].pending);
});

test('transcript: a merged burst turn does not duplicate its messages; old turns still show', () => {
  const now = 1_800_000_000_000, s = now / 1000;
  const stored = [
    { id: 'a', fromMe: false, text: 'هلا', timestamp: s - 100 },
    { id: 'b', fromMe: false, text: 'متى الورش؟', timestamp: s - 98 },
  ];
  const turns = [
    { r: 'user', t: 'قديمة جدًا', ts: now - 3 * 86400_000 },
    { r: 'user', t: 'هلا\nمتى الورش؟', ts: now - 90_000 },
    { r: 'bot', t: 'من ٢٢ نوفمبر', ts: now - 90_000 },
  ];
  const t = buildTranscript(stored, turns, { handled: ['a', 'b'], now });
  assert.deepEqual(t.map((x) => x.t), ['قديمة جدًا', 'هلا', 'متى الورش؟', 'من ٢٢ نوفمبر']);
  assert.ok(t.every((x) => !x.pending));
});

test('transcript: staff from the phone and the dashboard, old unanswered history is not pending', () => {
  const now = 1_800_000_000_000, s = now / 1000;
  const t = buildTranscript([
    { id: 'h', fromMe: false, text: 'old', timestamp: s - 5 * 86400, history: true },
    { id: 'p', fromMe: true, text: 'from phone', timestamp: s - 50 },
    { id: 'd', fromMe: true, role: 'staff', text: 'from console', timestamp: s - 40, meta: { via: 'dashboard' } },
  ], [], { now });
  assert.deepEqual(t.map((x) => [x.r, x.via || '']), [['user', ''], ['staff', 'phone'], ['staff', 'dashboard']]);
  assert.ok(!t[0].pending && t[0].history);
});

test('personKey joins a phone jid and its private id', () => {
  assert.equal(personKey('966500000001@s.whatsapp.net'), '966500000001');
  assert.equal(personKey('123456789@lid', [{ fromMe: false, senderPn: '966500000001@s.whatsapp.net' }]), '966500000001');
  assert.equal(personKey('123456789@lid', [{ fromMe: true, senderPn: '18258599887@s.whatsapp.net' }]), '123456789@lid');
});

test('our own record of a reply adds its role and details; a history copy never overwrites', () => {
  let a = merge2([], { id: 'x', fromMe: true, text: 'hi', timestamp: 1 });
  a = merge2(a, { id: 'x', fromMe: true, bot: true, role: 'bot', text: 'hi', timestamp: 1, meta: { intent: 'greeting' } });
  assert.equal(a[0].role, 'bot');
  a = merge2(a, { id: 'x', fromMe: true, text: 'hi', timestamp: 1, history: true });
  assert.equal(a[0].role, 'bot');
  assert.equal(a[0].history, false);
});

test('eventsFromStored rebuilds the log from saved chats, one person per LID/phone pair', async () => {
  const { eventsFromStored, summarizeEvents } = await import('../src/bot-logic.mjs');
  const T = 1_800_000_000; // seconds
  const now = (T + 3600) * 1000;
  const stored = {
    'p1@s.whatsapp.net': [
      { id: 'a', fromMe: false, kind: 'text', text: 'متى التسجيل؟', timestamp: T },
      { id: 'b', fromMe: true, bot: true, role: 'bot', kind: 'text', text: 'لم يُعلن بعد', timestamp: T + 6, meta: { kind: 'reply', intent: 'register', replyMs: 6000 } },
    ],
    'x1@lid': [
      { id: 'c', fromMe: false, kind: 'text', text: 'thanks', timestamp: T + 60 },
      { id: 'd', fromMe: true, role: 'staff', kind: 'text', text: 'welcome', timestamp: T + 90 },
    ],
    'p2@s.whatsapp.net': [
      { id: 'e', fromMe: false, kind: 'text', text: 'hello?', timestamp: T + 100 },
      { id: 'old', fromMe: false, kind: 'text', text: 'synced', timestamp: T, history: true },
    ],
  };
  const keyOf = (j) => (j === 'x1@lid' ? 'p1@s.whatsapp.net' : j);
  const ev = eventsFromStored(stored, { keyOf, now });
  assert.deepEqual(ev.map((e) => e.kind), ['reply', 'staff', 'unanswered']);
  assert.equal(ev[0].replyMs, 6000);
  assert.equal(ev[1].jid, 'p1@s.whatsapp.net');
  const s = summarizeEvents(ev, { now, windowMs: 7 * 24 * 3600 * 1000, buckets: 7 });
  assert.equal(s.hourly.length, 7);
  assert.equal(s.chats, 2);
  assert.equal(s.unanswered, 1);
  assert.equal(s.received, 3);
  assert.equal(s.messages, 1);
  assert.equal(s.botOnlyChats, 0);
  assert.deepEqual(s.langs, { ar: 1, en: 1 });
  assert.deepEqual(s.gaps.map((g) => g.why), ['no reply', 'not in knowledge base']);
});
