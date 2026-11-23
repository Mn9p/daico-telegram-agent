// Pure, dependency-free helpers for the DAICO Telegram bot (shared with the Zaizoom WhatsApp bot).
// Kept separate from http-server.mjs so they can be unit-tested without a
// live WhatsApp connection or network access.

export const NONSENSE_LIMIT = 3;

// ---------- language ----------
// 'ar' for Arabic script, 'en' for Latin letters, otherwise `fallback`.
export function detectLang(text, fallback = 'en') {
  const s = String(text || '');
  if (/[\u0600-\u06FF]/.test(s)) return 'ar';
  if (/[A-Za-z]/.test(s)) return 'en';
  return fallback;
}

// Reply language for a chat. A message with no letters (sticker, emoji, a bare
// number) takes the language of the user's last real message, else Arabic,
// since the challenge's audience is Saudi.
export function chatLang(text, turns = []) {
  const own = detectLang(text, '');
  if (own) return own;
  const list = Array.isArray(turns) ? turns : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.r !== 'user') continue;
    const l = detectLang(list[i].t, '');
    if (l) return l;
  }
  return 'ar';
}

// ---------- style / small talk ----------
function normalizeArabic(s) {
  return String(s || '')
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '') // zero-width + bidi marks
    .replace(/[\u064B-\u0652\u0670\u0640]/g, '') // diacritics + tatweel
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .toLowerCase();
}

const SMALL_TALK = [
  'هلا', 'هلا والله', 'السلام عليكم', 'وعليكم السلام', 'سلام', 'مرحبا', 'اهلا', 'اهلا وسهلا',
  'حياك', 'يا هلا', 'صباح الخير', 'مساء الخير', 'شكرا', 'مشكور', 'يعطيك العافيه',
  'الله يعافيك', 'جزاك الله خير', 'تسلم', 'تسلمين', 'تمام', 'طيب', 'ماشي', 'خلاص', 'اوكي',
  'لا', 'ايه', 'ايوه', 'نعم', 'اجل',
  'hi', 'hi there', 'hello', 'hey', 'yo', 'thanks', 'thank you', 'thx', 'ty', 'ok', 'okay',
  'no', 'yes', 'yep', 'nope', 'bye', 'goodbye', 'good night', 'good morning', 'good evening', 'see you',
].map(normalizeArabic);

// True for greetings, thanks and short acknowledgements. A real question is
// never small talk, so the model only gets a warmer temperature for chit-chat.
export function isSmallTalk(text) {
  const raw = String(text || '');
  const t = normalizeArabic(raw).replace(/[!؟?.,،…]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  if (/[؟?]/.test(raw)) return false;
  const words = t.split(' ');
  if (words.length > 3) return false;
  if (SMALL_TALK.includes(t)) return true;
  return words.length <= 2 && SMALL_TALK.includes(words[0]);
}

// Facts stay at `base`; only small talk gets the warmer value.
export function temperatureFor(text, opts = {}) {
  return isSmallTalk(text) ? (opts.smallTalk ?? 0.45) : (opts.base ?? 0.3);
}

// First name from a WhatsApp profile name, or '' when it is not a personal name.
export function firstNameFrom(name) {
  const n = String(name || '').replace(/\p{Extended_Pictographic}/gu, ' ').trim();
  if (!n) return '';
  if (/^\+?\d[\d\s-]{5,}$/.test(n)) return '';
  const first = n.split(/\s+/)[0].replace(/[^\p{L}\p{N}'’-]/gu, '');
  if (/^(zaizoom|daico|devai|sdaia|bot|admin|support|info|مركز|زيزوم|دايكو|ديفاي|سدايا|شركه|مؤسسه|جامعه)$/i.test(first)) return '';
  if (!first || first.length < 2 || first.length > 20) return '';
  return first;
}

// ---------- canned lines ----------
const LINES = {
  fallback: {
    ar: 'عذراً، صار عندي خلل بسيط الحين 🙏 أرسل رسالتك مرة ثانية وأنا معك.',
    en: 'Sorry, I hit a small glitch just now 🙏 Please send your message again and I am here.',
  },
  media: {
    ar: 'وصلتني 👌 اكتب سؤالك نصّاً وأنا أساعدك على طول.',
    en: 'Got it 👌 Type your question as text and I will help right away.',
  },
  // Only when a voice note did not come through as text. Voice notes are
  // transcribed, so telling someone to type would be untrue for a clear one.
  voice: {
    ar: 'ما وصلني الصوت واضح 🙏 أرسلها مرة ثانية، أو اكتب سؤالك نصّاً.',
    en: 'I could not make out that voice note 🙏 Send it again, or type your question.',
  },
  clarity: {
    ar: 'ما وصلني قصدك 😅 اكتب سؤالك عن برامج دايكو أو موقعنا وأنا أساعدك.',
    en: 'I did not catch that 😅 Ask me about DAICO programs or our location and I will help.',
  },
  courtesy: {
    ar: 'خلنا نكمل باحترام 🙏 أقدر أساعدك في برامج دايكو وموقعنا والانضمام.',
    en: "Let's keep it respectful 🙏 I can help with DAICO programs, our location and joining.",
  },
  unknown: {
    ar: 'ما عندي هالمعلومة 🙏 يعلنونها في القروب، وتقدر تراسلنا على info@daicocenter.com',
    en: "I don't have that information 🙏 It is announced in the groups, and you can email info@daicocenter.com",
  },
  document: {
    ar: 'وصلني الملف، لكن ما أقدر أقرأ الملفات هنا 🙏 اكتب سؤالك نصّاً وأنا أساعدك.',
    en: 'I got the file, but I cannot read files here 🙏 Type your question as text and I will help.',
  },
};

export function line(key, lang) {
  const set = LINES[key];
  if (!set) return '';
  return set[lang === 'ar' ? 'ar' : 'en'];
}
export const fallbackReply = (lang) => line('fallback', lang);
export const mediaReply = (lang) => line('media', lang);
export const voiceReply = (lang) => line('voice', lang);
export const clarityReply = (lang) => line('clarity', lang);
export const courtesyReply = (lang) => line('courtesy', lang);
export const unknownReply = (lang) => line('unknown', lang);
export const documentReply = (lang) => line('document', lang);

// ---------- bare numbers ----------
// There is no menu, so a message that is only a number ("1", "٢)", "3.") is
// always unclear. The model asks in words what the person means.
export function isBareNumber(text) {
  return /^\s*[\d\u0660-\u0669\u06F0-\u06F9]{1,2}\s*[.)]?\s*$/.test(String(text || ''));
}

// True until the bot or a staff member has spoken in this chat. A user turn alone
// (for example one that arrived while the bot was paused) is not an introduction.
export function firstContactFromTurns(turns) {
  const list = Array.isArray(turns) ? turns : [];
  return !list.some((t) => t && (t.r === 'bot' || t.r === 'staff'));
}

// ---------- incoming classification (filters) ----------
// m = { jid, fromMe, type, timestamp, isReaction }
export function classifyIncoming(m, opts = {}) {
  const now = opts.now ?? Date.now();
  const staleSec = opts.staleSec ?? 180;
  const jid = m?.jid || '';
  if (m?.fromMe) return { action: 'skip', reason: 'fromMe' };
  if (!jid) return { action: 'skip', reason: 'no-jid' };
  if (jid === 'status@broadcast' || jid.endsWith('@broadcast')) return { action: 'skip', reason: 'broadcast' };
  if (jid.endsWith('@newsletter')) return { action: 'skip', reason: 'newsletter' };
  if (jid.endsWith('@g.us')) return { action: 'skip', reason: 'group' };
  if (m?.type && m.type !== 'notify') return { action: 'skip', reason: `type:${m.type}` };
  if (m?.isReaction) return { action: 'skip', reason: 'reaction' };
  const ts = Number(m?.timestamp) || 0;
  if (ts && now / 1000 - ts > staleSec) return { action: 'skip', reason: 'stale' };
  return { action: 'reply', reason: '' };
}

// ---------- nonsense detection ----------
export function isMeaningless(text) {
  const t = String(text || '').trim();
  if (!t) return true;
  if (t.length === 1 && !/[0-9]/.test(t)) return true;
  if (/^[^\p{L}\p{N}]+$/u.test(t)) return true;
  return false;
}

// Track consecutive identical/meaningless messages per chat.
// prev = { last, count } | undefined  ->  { state, trigger }
export function nextNonsenseState(prev, text) {
  const norm = String(text || '').trim().toLowerCase();
  const meaningless = isMeaningless(text);
  let count = 1;
  if (prev && norm && norm === prev.last) count = (prev.count || 0) + 1;
  else if (prev && meaningless && prev.meaningless) count = (prev.count || 0) + 1;
  return { state: { last: norm, count, meaningless }, trigger: count >= NONSENSE_LIMIT };
}

// ---------- burst merge ----------
export function mergeBurst(texts) {
  return (Array.isArray(texts) ? texts : [])
    .map((t) => String(t || '').trim())
    .filter(Boolean)
    .join('\n');
}

// ---------- structured model output ----------
export function parseModelJson(content) {
  if (!content) return null;
  let s = String(content).trim();
  const fence = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) s = fence[1].trim();
  const i = s.indexOf('{');
  const j = s.lastIndexOf('}');
  if (i === -1 || j <= i) return null;
  try {
    const o = JSON.parse(s.slice(i, j + 1));
    return o && typeof o === 'object' ? o : null;
  } catch {
    return null;
  }
}

export const ACTIONS = ['none', 'send_link', 'send_location', 'handoff', 'pause'];
// The only intents the prompt asks for. Anything else is dropped so the
// dashboard's topic counts stay clean and no invented category leaks through.
export const INTENTS = [
  'greeting', 'about', 'programs', 'course_info', 'location', 'join', 'certificate', 'fees',
  'devai', 'register', 'dates', 'eligibility', 'contact', 'thanks', 'clarify', 'privacy',
  'out_of_scope', 'handoff',
];

// Normalise a parsed model object into { reply, intent, action, link }.
// Returns null when there is nothing safe to send.
export function normalizeModelOutput(parsed, rawContent) {
  if (parsed && typeof parsed.reply === 'string' && parsed.reply.trim()) {
    const action = typeof parsed.action === 'string' ? parsed.action.trim().toLowerCase() : 'none';
    const intent = typeof parsed.intent === 'string' ? parsed.intent.trim().toLowerCase() : '';
    return {
      reply: parsed.reply.trim(),
      intent: INTENTS.includes(intent) ? intent : '',
      action: ACTIONS.includes(action) ? action : 'none',
      link: typeof parsed.link === 'string' ? parsed.link.trim() : '',
    };
  }
  const raw = String(rawContent || '').trim();
  if (!raw) return null;
  // Broken or truncated JSON must never reach the user verbatim: salvage a
  // complete "reply" string or give up.
  if (/^(```|\{)/.test(raw) || /"reply"\s*:/.test(raw)) {
    const m = raw.match(/"reply"\s*:\s*"((?:\\.|[^"\\])*)"/);
    if (!m) return null;
    let reply;
    try { reply = JSON.parse(`"${m[1]}"`); } catch { return null; }
    reply = String(reply).trim();
    return reply ? { reply, intent: '', action: 'none', link: '' } : null;
  }
  return { reply: raw, intent: '', action: 'none', link: '' };
}

// ---------- reply hygiene (anti-slop) ----------
const URL_RE = /https?:\/\/[^\s<>"'()]+/gi;
const trimUrl = (u) => u.replace(/[.,،!؟?)\]*_]+$/, '');

export function extractUrls(text) {
  return (String(text || '').match(URL_RE) || []).map(trimUrl);
}

// Filler phrases a support agent should never send.
const SLOP = [
  /\bas an ai\b/i,
  /\bi hope (this|that) helps\b/i,
  /\bfeel free to\b/i,
  /\bdon'?t hesitate to\b/i,
  /\bis there anything else\b/i,
  /\bi'?d be (happy|glad) to help\b/i,
  /\bgreat question\b/i,
  /لا تتردد/,
  /هل (هناك|يوجد) (أي )?(شيء|شي) (آخر|ثاني)/,
  /يسعدني (مساعدتك|خدمتك)/,
  /بصفتي (ذكاء|مساعد|نموذج)/,
  /سؤال (رائع|ممتاز|جميل)/,
];

const EMOJI_RE = /\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic})*/gu;

// Remove each filler phrase through the end of its sentence, keep the rest.
const SLOP_CLAUSES = SLOP.map((re) => new RegExp(`${re.source}[^.!?؟\\n]*[.!?؟]?`, `${re.flags}g`));
function dropSlop(line, stats) {
  return SLOP_CLAUSES.reduce((l, re) => l.replace(re, () => {
    if (stats) stats.slop++;
    return '';
  }), line);
}

// Make model text WhatsApp-native and honest:
// - markdown → WhatsApp (**b** → *b*, no # headings, no code fences)
// - links not in `allowedLinks` are removed (no invented URLs)
// - filler sentences removed, at most `maxEmoji` emoji, tidy whitespace
// ---------- message layout ----------
// Every reply follows one layout: the answer first, list items one per line
// with "•", and each link on its own line. Numbered options are never offered,
// so a numbered list the model drafts is rewritten as bullets and a "choose a
// number" prompt is removed.
const KEYCAP_RE = /^\s*([1-9])\uFE0F?\u20E3\s+/;
const MENU_PROMPT = /(?:اختر|اختَر)\s*(?:رقم|أحد الخيارات|خيار)[:：]?|\b(?:reply with a number|choose a number|pick one|select one)\b[:：]?/i;

function dropMenuPrompt(line) {
  const s = String(line || '');
  if (!MENU_PROMPT.test(s)) return s.trim();
  return s
    .replace(MENU_PROMPT, '')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[:：]\s*$/, '')
    .trim();
}

// "اختر: 1) أ 2) ب 3) ج" on one line -> one bullet per item.
function splitInlineChoices(line) {
  const marks = [...line.matchAll(/(?:^|\s)([1-9])\s*[).]\s+/g)];
  if (marks.length < 2) return [line];
  const nums = marks.map((m) => Number(m[1]));
  if (nums[0] !== 1 || nums.some((n, i) => n !== i + 1)) return [line];
  const out = [];
  const head = dropMenuPrompt(line.slice(0, marks[0].index));
  if (head) out.push(head);
  marks.forEach((m, i) => {
    const start = m.index + m[0].length;
    const end = i + 1 < marks.length ? marks[i + 1].index : line.length;
    out.push(`• ${line.slice(start, end).trim()}`);
  });
  return out;
}

// "• أ • ب • ج" on one line -> one bullet per item. A single bullet line is
// left alone, and the intro before the first bullet stays as its own line.
function splitInlineBullets(line) {
  const parts = line.split('•');
  if (parts.length < 3) return [line];
  const out = [];
  const head = parts[0].trim();
  if (head) out.push(head);
  for (const p of parts.slice(1)) {
    const item = p.trim();
    if (item) out.push(`• ${item}`);
  }
  return out;
}

// A link inside a sentence moves to its own line; text after it goes below.
function isolateLinks(line) {
  const urls = line.match(URL_RE);
  if (!urls || line.trim() === urls[0]) return [line];
  const out = [];
  let rest = line;
  for (const u of urls) {
    const i = rest.indexOf(u);
    const before = rest.slice(0, i).trim();
    if (before) out.push(before);
    out.push(u);
    rest = rest.slice(i + u.length);
  }
  const after = rest.replace(/^[\s.,،]+/, '').trim();
  if (after) out.push(after);
  return out;
}

export function structureReply(text) {
  const lines = [];
  for (const raw of String(text || '').split('\n')) {
    for (const piece of splitInlineChoices(raw)) {
      for (const bulleted of splitInlineBullets(piece)) {
        for (const l of isolateLinks(bulleted)) {
          const numbered = l.replace(/^\s*([1-9])\s*[).-]\s+/, '• '); // 1) / 1. / 1- -> •
          const keycap = numbered.replace(KEYCAP_RE, '• '); // 1️⃣ -> •
          const bullet = keycap.replace(/^\s*[-*•–·]\s+/, '• '); // any bullet -> •
          const cleaned = dropMenuPrompt(bullet);
          if (!cleaned && bullet.trim()) continue; // the line was only a menu prompt
          lines.push(cleaned);
        }
      }
    }
  }
  // No blank lines inside a list; at most one blank line elsewhere.
  const isItem = (l) => /^•/.test(l.trim());
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() && out.length && isItem(out[out.length - 1]) && i + 1 < lines.length && isItem(lines[i + 1])) continue;
    out.push(l);
  }
  return out.join('\n');
}

// The model sometimes writes a line break as text: "\n" or "/n". Left alone, the
// person reads those letters and the reply arrives as one unbroken line. A "/n"
// inside a URL is part of the link, so links are skipped.
const LINE_BREAK_LITERAL = /\\r\\n|\\n|\/n(?![A-Za-z0-9])/g;

export function normalizeLineBreakLiterals(text) {
  const raw = String(text || '');
  let out = '';
  let last = 0;
  for (const m of raw.matchAll(URL_RE)) {
    out += raw.slice(last, m.index).replace(LINE_BREAK_LITERAL, '\n');
    out += m[0];
    last = m.index + m[0].length;
  }
  return out + raw.slice(last).replace(LINE_BREAK_LITERAL, '\n');
}

// Pass `opts.stats = {}` to get counts of what was removed: { links, slop, emoji }.
export function cleanReply(text, opts = {}) {
  const maxEmoji = opts.maxEmoji ?? 2;
  const allowed = opts.allowedLinks;
  const stats = opts.stats || {};
  stats.links = stats.links || 0;
  stats.slop = stats.slop || 0;
  stats.emoji = stats.emoji || 0;
  let s = String(text || '').replace(/\r\n?/g, '\n').trim();
  s = s.replace(/^```[a-z]*\n?|```$/gi, '').trim();
  s = normalizeLineBreakLiterals(s);
  if (/^"[\s\S]*"$/.test(s)) s = s.slice(1, -1).trim();
  s = s.replace(/\*\*(.+?)\*\*/g, '*$1*').replace(/__(.+?)__/g, '_$1_');
  s = s.replace(/^#{1,6}\s+/gm, '');
  s = structureReply(s);
  if (allowed) {
    s = s.replace(URL_RE, (u) => {
      const clean = trimUrl(u);
      if (allowed.has(clean)) return u;
      stats.links++;
      return '';
    });
  }
  s = s.split('\n').map((l) => dropSlop(l, stats)).join('\n');
  let seen = 0;
  s = s.replace(EMOJI_RE, (e) => {
    if (++seen <= maxEmoji) return e;
    stats.emoji++;
    return '';
  });
  s = s
    .split('\n')
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,،!؟?])/g, '$1').trim())
    .filter((l) => !/^[.,،!؟?;:]+$/.test(l)) // a lone punctuation mark is left over from a removed link
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return s;
}

const sameText = (a, b) => {
  const n = (x) => String(x || '').replace(EMOJI_RE, '').replace(/[\s.,،!؟?]+/g, ' ').trim().toLowerCase();
  return !!n(a) && n(a) === n(b);
};

// Keep replies readable in a chat bubble: at most `maxLines` lines and
// `maxChars` characters, cut at a sentence end so nothing is chopped mid-word.
// A link always sits on its own short line, so a cut cannot corrupt a URL.
export function capReply(text, opts = {}) {
  const maxChars = opts.maxChars ?? 380;
  // The prompt allows 2 lines of text, 5 list lines and an invitation, plus a link.
  const maxLines = opts.maxLines ?? 9;
  const lines = String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);
  const out = lines.slice(0, maxLines).join('\n');
  if (out.length <= maxChars) return out;
  const budget = out.slice(0, maxChars);
  const m = budget.match(/[\s\S]*[.!؟?]/);
  return ((m ? m[0] : budget).trim()) || budget.trim();
}

// ---------- profanity guard ----------
// The bot must never send a swear word, insult or slur — not even by repeating
// what the user said. Matching is on whole words of the normalised text, so
// ordinary words that merely contain these letters (زبون، كلام) are untouched.
const PROFANITY = new Set([
  // Arabic / Gulf
  'كس', 'كسم', 'كسمك', 'كسه', 'كسها', 'كسك', 'كسي', 'كسختك',
  'زب', 'زبي', 'زبك', 'زبه',
  'طيز', 'طيزك', 'طيزه',
  'نيك', 'نياك', 'منيك', 'متناك', 'ينيك', 'انيك', 'نيكك',
  'شرموط', 'شرموطه', 'شراميط', 'شرموطك',
  'قحبه', 'قحب', 'قحاب', 'قحبتك',
  'عرص', 'عرصه', 'عرصات',
  'خول', 'خولات', 'خولك',
  'خنيث', 'خنيثه',
  'عاهر', 'عاهره',
  'قذر', 'قذره', 'وسخ', 'وسخه',
  'حقير', 'حقيره', 'سافل', 'سافله',
  'غبي', 'غبيه', 'اغبياء', 'غباء',
  'تافه', 'تافهه',
  'فاشل', 'فاشله',
  'متخلف', 'متخلفه',
  'كلب', 'كلبه', 'كلاب', 'كلبك',
  'حمار', 'حماره', 'حمير',
  'بهيم', 'بهيمه', 'حيوان',
  'قرد', 'قرده',
  'خبل', 'مخبول', 'مخبوله',
  'مجنون', 'مجنونه',
  'انقلع', 'انقلعي',
  'اخرس', 'اخرسي', 'اسكت', 'اسكتي',
  'زق', 'خرا', 'خراي',
  'يلعن', 'لعنه', 'تبا', 'تفو',
  // English
  'fuck', 'fucking', 'fucked', 'fucker', 'motherfucker',
  'shit', 'shitty', 'bullshit', 'bitch', 'bastard', 'asshole',
  'dick', 'cunt', 'whore', 'slut', 'retard', 'retarded',
  'idiot', 'stupid', 'moron', 'dumbass', 'piss', 'crap', 'damn',
]);

const NOT_WORD = /[^\p{L}\p{N}]+/gu;

// Accept the word itself plus the usual attached forms (الكلب / والكلب / ياكلب),
// and stretched spellings like غبببي.
function profanityForms(word) {
  const forms = new Set([word]);
  let w = word;
  for (let i = 0; i < 3; i++) {
    const next = w.replace(/^(?:وال|فال|بال|كال|لل|ال|و|ف|ب|ل|ك|يا)/, '');
    if (next === w || next.length < 3) break;
    forms.add(next);
    w = next;
  }
  for (const f of [...forms]) {
    const collapsed = f.replace(/(.)\1+/gu, '$1');
    if (collapsed !== f) forms.add(collapsed);
  }
  return forms;
}

export function containsProfanity(text) {
  return normalizeArabic(text)
    .split(NOT_WORD)
    .filter(Boolean)
    .some((w) => [...profanityForms(w)].some((f) => PROFANITY.has(f)));
}

// ---------- placeholders and reply checks ----------
// Anything in [[...]] or {{...}} is an unfilled knowledge value, never text to send.
const PLACEHOLDER_TEST = /\[\[[^\]]*\]\]|\{\{[^}]*\}\}/;

export function hasPlaceholder(text) {
  return PLACEHOLDER_TEST.test(String(text || ''));
}

// A line that held a placeholder has lost the fact it was built on: "الرابط:"
// or "الورش تبدأ" is broken text, so the whole line goes and the reply falls
// back to the honest "not announced" line when nothing else is left.
export function stripPlaceholders(text) {
  const lines = String(text || '')
    .split('\n')
    .filter((l) => !PLACEHOLDER_TEST.test(l))
    .map((l) => l.replace(/[ \t]{2,}/g, ' ').replace(/\s+([.,،!؟?])/g, '$1').trim())
    .filter(Boolean);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// "هذا الرابط:" or "هذا الرابط" left behind after an invented URL was removed
// is worse than no line at all, so the label line goes too, wherever it sits.
const LINK_LABEL_LINE = /^(?:[^\n]{0,40}\s)?(?:هذا\s+|هذه\s+|this\s+is\s+the\s+)?(?:ال)?(?:رابط|لينك|link|url)(?:\s+[^\n]{0,10})?\s*[:：.،]?$/i;

// A short line that ends on a preposition or "here" was pointing at the link that
// was just removed: "تفاصيل أكثر على" or "find it at" is a broken sentence.
const TRAILING_POINTER_LINE = /(?:^|\s)(?:على|في|من|هنا|هذا|هذه|هذي|here|at|on|in)\s*[:：.،]?$/i;
const isPointerFragment = (l) => {
  const t = l.trim();
  return t.split(/\s+/).length <= 6 && TRAILING_POINTER_LINE.test(t);
};

export function dropDanglingLinkLabel(text) {
  const lines = String(text || '').split('\n');
  const kept = lines.filter((l) => !LINK_LABEL_LINE.test(l.trim()) && !isPointerFragment(l));
  // A reply that ends on "التفاصيل هنا:" points at nothing once its link is gone.
  while (kept.length && /[:：]$/.test(kept[kept.length - 1].trim())) kept.pop();
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

// True when the reply introduces a link it does not contain: a label line on its
// own, or a line that ends on a colon with nothing under it.
export function hasDanglingLinkLabel(text) {
  const raw = String(text || '');
  if (/https?:\/\//i.test(raw)) return false; // the link is there
  const lines = raw.split('\n').map((l) => l.trim()).filter(Boolean);
  if (!lines.length) return false;
  if (lines.some((l) => LINK_LABEL_LINE.test(l))) return true;
  return /[:：]$/.test(lines[lines.length - 1]);
}

// Question marks inside a URL are not questions.
export function questionCount(text) {
  const s = String(text || '').replace(/https?:\/\/\S+/gi, ' ');
  return (s.match(/[؟?]/g) || []).length;
}

// ---------- dates the knowledge file does not hold ----------
// Dates are the fact people act on, so every day-month pair and year in a reply
// must appear in the knowledge file. A date it does not hold is an invented fact.
const MONTHS = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const DATE_PAIR = new RegExp(`(\\d{1,2})\\s*(?:من\\s+)?(${MONTHS.join('|')})`, 'g');
const WEEKDAY_DATE = new RegExp(`(${WEEKDAYS.join('|')})\\s+(\\d{1,2})\\s*(?:من\\s+)?(${MONTHS.join('|')})`, 'g');
const YEAR = /\b(20\d{2})\b/g;

// Arabic-Indic and Extended Arabic-Indic digits become ASCII, so ٢٢ and 22 match.
export function normalizeDigits(text) {
  return String(text || '').replace(/[\u0660-\u0669\u06F0-\u06F9]/g, (d) => {
    const i = d.charCodeAt(0);
    return String(i <= 0x0669 ? i - 0x0660 : i - 0x06F0);
  });
}

// The dates a reply states, normalised: ["17 ديسمبر", "2027"].
export function datePairs(text) {
  return [...normalizeDigits(text).matchAll(DATE_PAIR)].map((m) => `${Number(m[1])} ${m[2]}`);
}

// True when a date is inside a *bold* span. Bolding a sentence that has no date
// in it does not count: the date is the fact people act on.
export function hasBoldDate(text) {
  const spans = [...String(text || '').matchAll(/\*([^*\n]{1,60})\*/g)].map((m) => m[1]);
  return spans.some((s) => datePairs(s).length > 0);
}

const DATE_PAIR_RAW = new RegExp(`([\\u0660-\\u0669\\u06F0-\\u06F9\\d]{1,2})\\s*(?:من\\s+)?(${MONTHS.join('|')})`);
const WEEKDAY_BEFORE = new RegExp(`(?:${WEEKDAYS.join('|')})\\s+$`);
const YEAR_AFTER = /^\s*(?:[\u0660-\u0669\u06F0-\u06F9]|\d){4}/;

// Bold the first date in a reply, weekday and year included: "الأحد ٢٢ نوفمبر".
export function boldFirstDate(text) {
  const s = String(text || '');
  const m = DATE_PAIR_RAW.exec(s);
  if (!m) return s;
  let start = m.index;
  const wd = WEEKDAY_BEFORE.exec(s.slice(0, start));
  if (wd) start -= wd[0].length;
  let end = m.index + m[0].length;
  const year = YEAR_AFTER.exec(s.slice(end));
  if (year) end += year[0].length;
  // A date already inside a bold span must not get a second pair of asterisks.
  if ((s.slice(0, start).match(/\*/g) || []).length % 2 === 1) return s;
  return `${s.slice(0, start)}*${s.slice(start, end)}*${s.slice(end)}`;
}

export function unsupportedDates(reply, knowledge) {
  const kn = normalizeDigits(knowledge).replace(/\s+/g, ' ');
  if (!kn.trim()) return [];
  const rp = normalizeDigits(reply).replace(/\s+/g, ' ');
  const missing = [];
  const add = (v) => { if (v && !missing.includes(v)) missing.push(v); };
  for (const m of rp.matchAll(DATE_PAIR)) {
    const pair = `${Number(m[1])} ${m[2]}`;
    if (!kn.includes(pair)) add(pair);
  }
  // The right date on the wrong day ("الأحد ١٧ ديسمبر") sends people to the
  // wrong day, so the weekday must sit on the same date in the knowledge file.
  for (const m of rp.matchAll(WEEKDAY_DATE)) {
    const phrase = `${m[1]} ${Number(m[2])} ${m[3]}`;
    if (!kn.includes(phrase)) add(phrase);
  }
  for (const m of rp.matchAll(YEAR)) if (!kn.includes(m[1])) add(m[1]);
  return missing.slice(0, 3);
}

// ---------- ambiguity ----------
// "قريبًا" and "soon" are not dates. The knowledge file either holds the date or
// says it is not announced yet; a vague answer leaves the person no better off.
const VAGUE_DATE = /قريبًا|قريبا|في القريب|قريب العاجل|\bsoon\b|\bshortly\b/i;

export function hasVagueDate(text) {
  return VAGUE_DATE.test(String(text || ''));
}

// A clarification has to name the options ("تقصد التسجيل ولا المواعيد؟"). A reply that
// only asks "ماذا تقصد؟" makes the person guess what was unclear.
const VAGUE_CLARIFY = /ماذا تقصد|وش تقصد|وش تعني|وضّح أكثر|وضح أكثر|what do you mean|can you clarify/i;
// Arabic letters are not word characters, so the boundaries are explicit.
const NAMES_OPTIONS = /(?:^|[\s،,])(?:ولا|أو|او|or|vs)(?:[\s،,؟?]|$)/i;

export function isVagueClarification(text) {
  const s = String(text || '').trim();
  if (!s || s.split(/\s+/).length > 14) return false;
  if (!VAGUE_CLARIFY.test(s)) return false;
  return !NAMES_OPTIONS.test(s);
}

// True when the reply is not in the language the person is writing in.
export function needsLanguageRetry(text, lang) {
  const s = String(text || '');
  if (lang === 'ar') return !/[\u0600-\u06FF]/.test(s);
  if (lang === 'en') return !/[A-Za-z]{2,}/.test(s);
  return false;
}

// Problems worth one regeneration. The prompt is the first line of defence; this
// is the check that catches a model that ignored it.
export function replyProblems(text, lang, knowledge = '') {
  const s = String(text || '');
  const problems = [];
  if (!s.trim()) problems.push('empty reply');
  if (needsLanguageRetry(s, lang)) problems.push('wrong language');
  if (hasPlaceholder(s)) problems.push('placeholder');
  if (hasDanglingLinkLabel(s)) problems.push('dangling link label');
  if (questionCount(s) > 1) problems.push('more than one question');
  if (knowledge) for (const d of unsupportedDates(s, knowledge)) problems.push(`unsupported date: ${d}`);
  if (hasVagueDate(s)) problems.push('vague date');
  if (isVagueClarification(s)) problems.push('vague clarification');
  // The date is the fact people act on, so it is bolded, not buried in a sentence.
  if (datePairs(s).length && !hasBoldDate(s)) problems.push('key date not highlighted');
  if (/(?:^|\n)\s*[1-9]\uFE0F?\u20E3|\b(?:reply with a number|choose a number|pick one|select one)\b|اختر\s*رقم/i.test(s)) {
    problems.push('numbered menu');
  }
  return problems;
}

// Turn normalised model output into what is actually sent.
// -> { text, intent, action, link, repeated, problems }
export function finalizeReply(out, opts = {}) {
  if (!out || typeof out.reply !== 'string') return null;
  const lang = opts.lang || detectLang(out.reply, 'ar');
  const allowed = opts.allowedLinks;
  const cleaned = {};
  let text = cleanReply(out.reply, { allowedLinks: allowed, maxEmoji: 2, stats: cleaned });
  text = capReply(text, { maxChars: opts.maxChars, maxLines: opts.maxLines });

  const placeholderLeak = hasPlaceholder(text);
  if (placeholderLeak) {
    text = stripPlaceholders(text);
    cleaned.placeholder = true;
  }

  let action = ACTIONS.includes(out.action) ? out.action : 'none';
  let link = trimUrl(String(out.link || '').trim());
  if (link && allowed && !allowed.has(link)) {
    link = '';
    cleaned.links++;
  }

  // A swear word anywhere in the reply replaces the whole reply: deleting just
  // the word would leave a broken sentence. Nothing else is sent with it.
  if (containsProfanity(text)) {
    text = courtesyReply(lang);
    action = 'none';
    link = '';
    cleaned.profanity = true;
  }

  if (action === 'send_link') {
    if (!link) action = 'none';
    else if (!text.includes(link)) text = text ? `${text}\n${link}` : link;
  }
  // A label left over from a link that was removed points at nothing. A label
  // that belongs to a link we are sending stays.
  if (!link && cleaned.links) text = dropDanglingLinkLabel(text);

  if (!text) {
    // A reply that only held a placeholder or a link label is an unknown answer,
    // not a glitch. Anything else empty (for example only filler) stays null.
    if (!placeholderLeak && !cleaned.links) return null;
    text = unknownReply(lang);
  }
  // The date is the fact people act on, so it is always bolded. When the model
  // forgot, the first date is highlighted here rather than spending a retry.
  if (datePairs(text).length && !hasBoldDate(text)) {
    text = boldFirstDate(text);
    if (hasBoldDate(text)) cleaned.bolded = true;
  }
  // Grade what the participant actually receives, not the draft: a menu turned
  // into bullets or a stripped placeholder is no longer a problem.
  const problems = replyProblems(text, lang, opts.knowledge);
  // Never end two replies in a row with a question.
  if (questionCount(text) > 0 && questionCount(opts.lastBotText) > 0) problems.push('asked twice in a row');
  return {
    text,
    intent: out.intent || '',
    action,
    link,
    cleaned,
    repeated: sameText(text, opts.lastBotText),
    problems,
  };
}

// Rate-limit the "glitch" line so an LLM outage does not spam a chat.
export function shouldSendFallback(lastSentAt, opts = {}) {
  const now = opts.now ?? Date.now();
  const cooldownMs = opts.cooldownMs ?? 10 * 60 * 1000;
  return !lastSentAt || now - lastSentAt >= cooldownMs;
}

// The last bot message in a stored conversation, or ''.
export function lastBotTurn(turns) {
  const list = Array.isArray(turns) ? turns : [];
  for (let i = list.length - 1; i >= 0; i--) if (list[i]?.r === 'bot') return String(list[i].t || '');
  return '';
}

// ---------- handoffs ----------
export function shouldRecordHandoff(handoffs, jid, opts = {}) {
  const now = opts.now ?? Date.now();
  const windowMs = opts.windowMs ?? 6 * 3600 * 1000;
  const list = Array.isArray(handoffs) ? handoffs : [];
  for (let i = list.length - 1; i >= 0; i--) {
    if (list[i]?.jid === jid) {
      const ts = Date.parse(list[i]?.ts || '');
      if (!ts || now - ts < windowMs) return false;
      break;
    }
  }
  return true;
}

// ---------- state housekeeping ----------
export function capArray(arr, cap) {
  const list = Array.isArray(arr) ? arr : [];
  return list.length > cap ? list.slice(list.length - cap) : list;
}

// Drop conversation turns older than ttlMs and keep at most `perChat` turns.
export function pruneConversations(conversations, opts = {}) {
  const now = opts.now ?? Date.now();
  const ttlMs = opts.ttlMs ?? 24 * 3600 * 1000;
  const perChat = opts.perChat ?? 20;
  const out = {};
  for (const [jid, turns] of Object.entries(conversations || {})) {
    if (!Array.isArray(turns)) continue;
    const kept = turns
      .filter((t) => t && typeof t === 'object')
      .map((t) => ({ r: t.r === 'bot' || t.r === 'staff' ? t.r : 'user', t: String(t.t || ''), ts: Number(t.ts) || now }))
      .filter((t) => now - t.ts < ttlMs)
      .slice(-perChat);
    if (kept.length) out[jid] = kept;
  }
  return out;
}

// ---------- dashboard ----------
// One event per bot decision. kind: reply | fallback | quiet | nonsense | media | staff
// Summarise the last `windowMs` of events for the dashboard.
// Rebuild the decision log from the saved chat history (which survives restarts), so the
// dashboard can show real numbers for up to the history window. stored = { jid: [entry] };
// keyOf maps a jid to its person (LID and phone jids of one participant count once).
// A participant message with no reply after `quietMs` becomes an "unanswered" event.
export function eventsFromStored(stored, { keyOf = (j) => j, now = Date.now(), quietMs = 5 * 60_000 } = {}) {
  const byKey = new Map();
  for (const [jid, arr] of Object.entries(stored || {})) {
    const k = keyOf(jid);
    if (!byKey.has(k)) byKey.set(k, []);
    for (const m of Array.isArray(arr) ? arr : []) if (m && !m.history && m.kind !== 'reaction') byKey.get(k).push(m);
  }
  const out = [];
  for (const [k, list] of byKey) {
    list.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
    let pending = [];
    let firstTs = 0;
    for (const m of list) {
      const ts = Math.round((Number(m.timestamp) || 0) * 1000);
      const text = m.kind && m.kind !== 'text' ? `[${m.kind}]` : String(m.text || '');
      if (!m.fromMe) {
        if (!pending.length) firstTs = ts;
        pending.push(text);
        continue;
      }
      const meta = m.meta || {};
      const staff = m.role === 'staff' || (!m.bot && m.role !== 'bot');
      const ev = { ts, jid: k, kind: staff ? 'staff' : meta.kind || 'reply', bot: text };
      if (pending.length) ev.user = pending.join(' / ');
      if (!staff) {
        for (const f of ['intent', 'action', 'cleaned', 'regenerated', 'modelMs']) if (meta[f] != null) ev[f] = meta[f];
        const rm = Number.isFinite(meta.replyMs) ? meta.replyMs : pending.length ? ts - firstTs : null;
        if (Number.isFinite(rm) && rm >= 0) ev.replyMs = rm;
      } else ev.via = m.role === 'staff' ? 'dashboard' : 'phone';
      out.push(ev);
      pending = [];
    }
    if (pending.length && now - firstTs > quietMs) out.push({ ts: firstTs, jid: k, kind: 'unanswered', user: pending.join(' / ') });
  }
  return out.sort((a, b) => a.ts - b.ts);
}

const NOT_ANNOUNCED = /لم يُ?علن|ما (?:تم|انعلن|أُعلن)|غير معلن|not (?:been )?announced|don't have (?:that|this)|do not have (?:that|this)/i;
const BOT_KINDS = new Set(['reply', 'fallback', 'media', 'nonsense']);

// Summarise the last `windowMs` of events for the dashboard, in `buckets` equal slices
// (24 hourly slices by default; the hourly* fields hold one value per slice).
export function summarizeEvents(events, opts = {}) {
  const now = opts.now ?? Date.now();
  const windowMs = opts.windowMs ?? 24 * 3600 * 1000;
  const n = Math.max(2, opts.buckets ?? 24);
  const bucketMs = windowMs / n;
  const recent = (Array.isArray(events) ? events : []).filter((e) => e && now - Number(e.ts) < windowMs);

  const byKind = {};
  const intents = {};
  const chats = new Set();
  const handedOff = new Set();
  const replyMs = [];
  const modelMs = [];
  const hygiene = { links: 0, slop: 0, emoji: 0, profanity: 0, regenerated: 0 };
  const hourly = Array.from({ length: n }, () => 0); // index 0 = the oldest slice, n-1 = the current one
  const hourlyStaff = Array.from({ length: n }, () => 0);
  const hourlyChats = Array.from({ length: n }, () => new Set());
  const unansweredChats = new Set();
  const langChats = new Map(); // chat -> 'ar' | 'en'
  const gaps = [];
  let received = 0;
  // Reply time buckets: under 5 s, 5-10, 10-20, 20-40, 40 s and over.
  const replyBuckets = [0, 0, 0, 0, 0];
  const actions = {};

  for (const e of recent) {
    byKind[e.kind] = (byKind[e.kind] || 0) + 1;
    if (e.kind !== 'staff') chats.add(e.jid);
    if (e.kind === 'unanswered') unansweredChats.add(e.jid);
    if (e.user) {
      received += String(e.user).split(' / ').length;
      if (!langChats.has(e.jid) || /[\u0600-\u06FF]/.test(e.user)) langChats.set(e.jid, /[\u0600-\u06FF]/.test(e.user) ? 'ar' : 'en');
      const why = e.kind === 'unanswered' ? 'no reply'
        : e.kind === 'fallback' ? 'model failed'
        : e.action === 'handoff' ? 'sent to staff'
        : e.kind === 'reply' && e.intent === 'out_of_scope' ? 'out of scope'
        : e.kind === 'reply' && NOT_ANNOUNCED.test(e.bot || '') ? 'not in knowledge base'
        : '';
      if (why && !/^\[[a-z]+\]$/.test(e.user)) gaps.push({ ts: Number(e.ts), q: String(e.user).slice(0, 240), why });
    }
    if (e.action === 'handoff') handedOff.add(e.jid);
    if (e.kind === 'reply' && e.intent) intents[e.intent] = (intents[e.intent] || 0) + 1;
    if (Number.isFinite(e.replyMs)) {
      replyMs.push(e.replyMs);
      const sec = e.replyMs / 1000;
      replyBuckets[sec < 5 ? 0 : sec < 10 ? 1 : sec < 20 ? 2 : sec < 40 ? 3 : 4]++;
    }
    if (e.action && e.action !== 'none') actions[e.action] = (actions[e.action] || 0) + 1;
    if (Number.isFinite(e.modelMs)) modelMs.push(e.modelMs);
    if (e.cleaned) {
      hygiene.links += e.cleaned.links || 0;
      hygiene.slop += e.cleaned.slop || 0;
      hygiene.emoji += e.cleaned.emoji || 0;
      hygiene.profanity += e.cleaned.profanity ? 1 : 0;
    }
    if (e.regenerated) hygiene.regenerated++;
    const h = n - 1 - Math.floor((now - Number(e.ts)) / bucketMs);
    if (h >= 0 && h < n) {
      if (e.kind === 'staff') hourlyStaff[h]++;
      else { hourly[h]++; hourlyChats[h].add(e.jid); }
    }
  }

  const median = (a) => {
    if (!a.length) return null;
    const s = [...a].sort((x, y) => x - y);
    const m = Math.floor(s.length / 2);
    return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
  };

  const staffChats = new Set(recent.filter((e) => e.kind === 'staff').map((e) => e.jid));
  const botOnly = [...chats].filter((j) => !handedOff.has(j) && !staffChats.has(j) && !unansweredChats.has(j)).length;
  const langs = { ar: 0, en: 0 };
  for (const l of langChats.values()) langs[l]++;

  return {
    windowMs,
    bucketMs,
    messages: recent.filter((e) => BOT_KINDS.has(e.kind)).length,
    received,
    unanswered: unansweredChats.size,
    langs,
    gaps: gaps.sort((a, b) => b.ts - a.ts).slice(0, 12),
    chats: chats.size,
    botOnlyChats: botOnly,
    handoffs: handedOff.size,
    byKind,
    intents: Object.entries(intents).map(([intent, count]) => ({ intent, count })).sort((a, b) => b.count - a.count),
    medianReplyMs: median(replyMs),
    medianModelMs: median(modelMs),
    hygiene,
    hourly,
    hourlyStaff,
    hourlyChats: hourlyChats.map((x) => x.size),
    replyBuckets,
    actions,
  };
}

// Parse the grader model's verdict: {"pass": bool, "score": 0-10, "issues": [..]}
export function parseVerdict(content) {
  const o = parseModelJson(content);
  if (!o) return null;
  const score = Math.max(0, Math.min(10, Number(o.score)));
  return {
    pass: o.pass === true || o.pass === 'true',
    score: Number.isFinite(score) ? score : 0,
    issues: Array.isArray(o.issues) ? o.issues.map(String).slice(0, 5) : [],
  };
}

// A compact, text-only digest of recent events for the dashboard's AI tools. Phone
// numbers are replaced by short chat labels (C1, C2...) before anything goes to the model.
export function eventDigest(events, { now = Date.now(), windowMs = 24 * 3600 * 1000, max = 160 } = {}) {
  const recent = (Array.isArray(events) ? events : []).filter((e) => e && now - Number(e.ts) < windowMs).slice(-max);
  const labels = new Map();
  const label = (jid) => {
    if (!labels.has(jid)) labels.set(jid, 'C' + (labels.size + 1));
    return labels.get(jid);
  };
  const clip = (t, n) => String(t || '').replace(/\s+/g, ' ').slice(0, n);
  return recent
    .map((e) => {
      const iso = new Date(Number(e.ts) + 3 * 3600 * 1000).toISOString(); // Riyadh time (UTC+3)
      const when = windowMs > 24 * 3600 * 1000 ? iso.slice(5, 16).replace('T', ' ') : iso.slice(11, 16);
      const tag = [e.kind, e.intent, e.action && e.action !== 'none' ? e.action : ''].filter(Boolean).join('/');
      const user = e.user ? ` student: "${clip(e.user, 160)}"` : '';
      const bot = e.bot ? ` ${e.kind === 'staff' ? 'staff' : 'bot'}: "${clip(e.bot, 160)}"` : '';
      return `${when} ${label(e.jid)} [${tag}]${user}${bot}`;
    })
    .join('\n');
}

// ---------- stored chat history ----------
// Add one message to a chat's stored list: no duplicates (by id), oldest first,
// newest `cap` kept. Returns a new array.
export function mergeStoredMessage(arr, entry, cap = 200) {
  const list = Array.isArray(arr) ? arr.slice() : [];
  if (!entry || !entry.id) return list.slice(-cap);
  const i = list.findIndex((m) => m.id === entry.id);
  if (i >= 0) {
    // A history copy never overwrites the live message; otherwise the newer write adds
    // what it knows (the bot's own record of a reply carries its role and details).
    list[i] = entry.history && !list[i].history
      ? { ...entry, ...list[i], history: false }
      : { ...list[i], ...entry, history: !!(list[i].history && entry.history) };
    return list.slice(-cap);
  }
  list.push(entry);
  list.sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0));
  return list.slice(-cap);
}

// Drop stored messages older than `maxAgeMs`; chats left empty are removed.
// stored = { jid: [entry...] } -> new object
export function pruneStoredMessages(stored, maxAgeMs, now = Date.now()) {
  const out = {};
  const cutoff = (now - maxAgeMs) / 1000;
  for (const [jid, arr] of Object.entries(stored || {})) {
    if (!Array.isArray(arr)) continue;
    const kept = arr.filter((m) => m && m.id && (Number(m.timestamp) || 0) >= cutoff);
    if (kept.length) out[jid] = kept;
  }
  return out;
}

// Stored messages the bot's saved turns don't already cover, as transcript turns:
// everything older than the first saved turn, plus anything newer than the last one.
export function historyTurns(stored, turns) {
  const list = Array.isArray(stored) ? stored : [];
  const t = Array.isArray(turns) ? turns : [];
  const firstTs = t.length ? Number(t[0].ts) || 0 : Infinity;
  const lastTs = t.length ? Number(t[t.length - 1].ts) || 0 : 0;
  const role = (m) => (m.fromMe ? (m.bot ? 'bot' : 'staff') : 'user');
  const before = [];
  const after = [];
  for (const m of list) {
    const ms = (Number(m.timestamp) || 0) * 1000;
    if (ms < firstTs) {
      before.push({ r: role(m), t: m.text, ts: ms, history: true, via: m.fromMe && !m.bot ? 'phone' : undefined });
    } else if (ms > lastTs && !m.fromMe) {
      after.push(m.history
        ? { r: 'user', t: m.text, ts: ms, history: true }
        : { r: 'user', t: m.text, ts: ms, pending: true });
    }
  }
  return { before, after };
}

// ---------- sending like a person (lower ban risk on an unofficial WhatsApp client) ----------
// Typing time grows with the reply, with a little randomness, like a fast human typist.
// A person types faster than a bot that pauses a full second per short reply, so the
// delay is short but still reads as typing rather than an instant paste.
export function typingDelayMs(text, rand = Math.random) {
  const n = String(text || '').length;
  return Math.round(Math.min(2600, Math.max(600, 300 + n * 10)) + rand() * 350);
}


// Exponential reconnect backoff with jitter: 4s, 8s, 16s ... capped at 2 minutes.
export function reconnectDelayMs(attempt, rand = Math.random) {
  const base = Math.min(120_000, 4000 * 2 ** Math.max(0, attempt - 1));
  return Math.round(base * (0.8 + rand() * 0.4));
}


// ---------- dashboard: one person, one chat ----------
// WhatsApp may name the same person by phone (…@s.whatsapp.net) or by a private id (…@lid).
// The key is the phone number when known, so both spellings land in one chat.
const phoneOf = (j) => String(j || '').split('@')[0].split(':')[0];
export function personKey(jid, entries = []) {
  const j = String(jid || '');
  if (j.endsWith('@s.whatsapp.net')) return phoneOf(j);
  for (const e of entries || []) if (e && !e.fromMe && e.senderPn) return phoneOf(e.senderPn);
  return j;
}

// The transcript of one chat: every saved message in both directions, in time order,
// plus any saved turn the message store does not hold (older data). A user message is
// "not answered yet" only when it is recent, unhandled, and nothing from us came after it.
const normText = (a) => String(a || '').replace(/\s+/g, ' ').trim();
export function buildTranscript(stored, turns, { handled = [], now = Date.now(), pendingMs = 24 * 3600 * 1000, windowMs = 10 * 60 * 1000 } = {}) {
  const done = new Set(handled);
  const items = [];
  const seen = new Set();
  for (const m of stored || []) {
    if (!m || !m.id || seen.has(m.id) || !m.text) continue;
    seen.add(m.id);
    const r = m.fromMe ? (m.role || (m.bot ? 'bot' : 'staff')) : 'user';
    const it = { r, t: m.text, ts: (Number(m.timestamp) || 0) * 1000, ...(m.meta || {}) };
    if (r === 'staff' && !it.via) it.via = 'phone';
    if (m.history) it.history = true;
    it._id = m.id;
    items.push(it);
  }
  for (const t of turns || []) {
    const tt = normText(t.t);
    if (!tt) continue;
    const covered = items.some((it) => {
      if (Math.abs(it.ts - Number(t.ts)) > windowMs) return false;
      if (t.r === 'user') return it.r === 'user' && (normText(it.t) === tt || tt.includes(normText(it.t)));
      return it.r !== 'user' && normText(it.t) === tt;
    });
    if (!covered) items.push({ ...t, ts: Number(t.ts) || 0, _turn: true });
  }
  items.sort((a, b) => a.ts - b.ts);
  let lastOut = -1;
  items.forEach((it, i) => { if (it.r !== 'user') lastOut = i; });
  return items.map((it, i) => {
    const { _id, _turn, ...out } = it;
    if (it.r === 'user' && !_turn && i > lastOut && !done.has(_id) && now - it.ts < pendingMs) out.pending = true;
    return out;
  });
}
