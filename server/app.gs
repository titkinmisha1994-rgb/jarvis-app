// ---------- ответы Джарвиса: одна точка входа для Siri, приложения и Telegram ----------
// Порядок: «отмени» → план дня → нейросеть → (лимит кончился) ответ из таблицы или очередь.
function answer_(text) {
  if (undoIntent_(text)) return {reply: undoLast_()};
  const day = planIntent_(text);
  if (day !== null) return {reply: planAnswer_(day)};
  let out;
  try { out = think_(text); }
  catch (e) {
    const facts = isQuestion_(text) ? projectAnswer_(text) : '';
    if (facts) return {reply: facts};
    if (isQuestion_(text)) return {reply: 'Бесплатный лимит нейросети на сейчас кончился. Спроси «что сегодня» или назови проект — отвечу по таблице.'};
    enqueue_(text);
    return {reply: 'Сообщение сохранил. Нейросеть сейчас недоступна, запишу в журнал сам, как только она ответит, и пришлю уведомление.'};
  }
  return {reply: saveLog_(out)};
}

function isQuestion_(text) {
  const t = String(text).toLowerCase().replace(/ё/g, 'е').trim().replace(/^джарвис[, ]*/, '');
  return /\?\s*$/.test(t) || /^(а |ну )?(что|че|как|какой|какая|какие|когда|где|кто|кого|сколько|почему|зачем|есть ли|чего|расскажи|покажи|напомни)( |$)/.test(t);
}

// Записывает сделанное и повторяет вслух, что именно записал
function saveLog_(out) {
  const items = (out.log || []).filter((x) => x && x.what);
  if (!items.length) return out.reply || 'Принял.';
  writeLog_(items);
  return 'Записал: ' + items.map((x) => (x.sub || x.project || 'без проекта') + ' — ' + String(x.what).replace(/[.\s]+$/, '')).join('; ') + '. Если не так, скажи «отмени».';
}

function undoIntent_(text) {
  const t = String(text).toLowerCase().replace(/ё/g, 'е').replace(/[.,!?«»"]/g, ' ').replace(/\s+/g, ' ').trim().replace(/^джарвис /, '');
  return /^(отмени|отмена|отменить|удали|убери)( (это|запись|последнее|последнюю|последнюю запись|последняя запись))?( пожалуйста)?$/.test(t);
}

// Убирает только ту запись, которую сделал сам Джарвис; её текст остаётся в «Джарвис_события»
function undoLast_() {
  const lock = LockService.getUserLock();
  lock.waitLock(20000);
  try {
    const last = JSON.parse(P.getProperty('LAST_LOG') || 'null');
    if (!last || !last.what.length) return 'Отменять нечего: после прошлой отмены новых записей не было.';
    const sh = SpreadsheetApp.openById(SHEET_ID).getSheetByName('Журнал'), gone = [];
    last.what.slice().reverse().forEach((w) => {
      const n = sh.getLastRow(), from = Math.max(2, n - 60), col = sh.getRange(from, 4, n - from + 1, 1).getDisplayValues();
      for (let i = col.length - 1; i >= 0; i--) if (col[i][0] === w) { sh.deleteRow(from + i); gone.push(w.replace(/ \(через Джарвис\)$/, '')); break; }
    });
    P.deleteProperty('LAST_LOG');
    if (last.posted) markPosted_(last.posted, false);
    if (!gone.length) return 'Не нашёл последнюю запись в журнале: похоже, её уже убрали.';
    event_('Отмена', 'Запись убрана из журнала', gone.join('; '));
    return 'Отменил: ' + gone.join('; ') + '.';
  } finally { lock.releaseLock(); }
}

// Ответ по таблице без нейросети: «что с сайтом Макса?»
function projectAnswer_(text) {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  return projectText_(ss.getSheetByName('План').getDataRange().getDisplayValues(), text);
}
function projectText_(rows, text) {
  const stem = (w) => w.toLowerCase().replace(/ё/g, 'е').replace(/(ами|ями|ого|ому|ой|ей|ом|ем|ую|ая|ое|ые|ый|ий|а|я|у|ю|ы|и|е|о|ь)$/, '');
  const words = (s) => (String(s).match(/[a-zа-яё]{3,}/gi) || []).map(stem).filter((w) => w.length > 2 && !/^(что|как|сайт|про|для|там|проект|дел|цен|решени)$/.test(w));
  const q = words(text), s = rows.findIndex((r) => r[0].trim() === 'Проект');
  if (s < 0) return '';
  let best = null, score = 0;
  for (let i = s + 1; i < rows.length && rows[i][0].trim(); i++) {
    const n = words(rows[i][0]).filter((w) => q.some((x) => x === w || (w.length > 3 && x.length > 3 && (x.indexOf(w) === 0 || w.indexOf(x) === 0)))).length;
    if (n > score) { score = n; best = rows[i]; }
  }
  if (!best) return '';
  const col = (re) => rows[s].findIndex((c) => re.test(c)), val = (re) => { const v = String(best[col(re)] || '').trim(); return v === '—' ? '' : v; };
  return best[0] + '. ' + [['Сделано: ', /сделано/i], ['Сейчас дело за: ', /мяч/i], ['Ждём: ', /ждём|нужно/i], ['Дальше: ', /следующий/i]]
    .map(([a, re]) => val(re) && a + val(re).replace(/[.\s]+$/, '') + '.').filter(Boolean).join(' ');
}

// ---------- очередь: сообщения при исчерпанном лимите ----------
function enqueue_(text) {
  const q = JSON.parse(P.getProperty('QUEUE') || '[]');
  q.push({t: String(text).slice(0, 600), at: Date.now()});
  // Свойство вмещает 9 КБ: самое старое из очереди уходит в события, а не пропадает
  while (Utilities.newBlob(JSON.stringify(q)).getBytes().length > 8000) event_('Не разобрано', 'Сообщение ждёт ручной записи', q.shift().t);
  P.setProperty('QUEUE', JSON.stringify(q));
}
function drainQueue_() {
  const q = JSON.parse(P.getProperty('QUEUE') || '[]');
  if (!q.length) return;
  P.setProperty('QUEUE_TRY', String(Date.now()));
  let out;
  try { out = think_(q[0].t); } catch (e) { return; }
  const rest = JSON.parse(P.getProperty('QUEUE') || '[]').filter((x) => x.at !== q[0].at);
  if (rest.length) P.setProperty('QUEUE', JSON.stringify(rest)); else P.deleteProperty('QUEUE');
  P.deleteProperty('QUEUE_TRY');
  const reply = saveLog_(out);
  remember_('Джарвис', reply);
  event_('Джарвис', 'Разобрал отложенное: ' + q[0].t.slice(0, 60), reply, true);
}

// Каждую минуту из poll(): только свойства, без чтения таблицы, чтобы не тратить дневной лимит времени
function tick_() {
  const all = P.getProperties(), now = Date.now(), day = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd'), hm = Utilities.formatDate(new Date(), TZ, 'HH:mm');
  if (all.PUSH_SUBS && hm >= '09:00' && hm < '10:00' && all.MORNING !== day) {
    P.setProperty('MORNING', day);
    const p = appPlan_(planRows_(), day);
    event_('План', 'План на сегодня', p.mine.length ? p.mine.join('; ') : 'На сегодня для тебя ничего не записано', true);
  }
  const due = JSON.parse(all.REMIND || '[]').filter((r) => r.day === day && r.time <= hm);
  if (due.length) {
    P.setProperty('REMIND', JSON.stringify(JSON.parse(all.REMIND).filter((r) => r.day > day || (r.day === day && r.time > hm))));
    const posted = JSON.parse(all.POSTED || '{}'), sent = due.filter((r) => !posted[r.id] && hm.slice(0, 2) - r.time.slice(0, 2) <= 3);
    if (sent.length) event_('Выложить', 'Пора выкладывать', sent.map((r) => r.name).join('; '), true);
  }
  if (all.QUEUE && now - Number(all.QUEUE_TRY || 0) > 30 * 60000) drainQueue_();
}

// ---------- события и лента ----------
function eventSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sh = ss.getSheetByName('Джарвис_события');
  if (!sh) { sh = ss.insertSheet('Джарвис_события', ss.getNumSheets()); sh.appendRow(['Время', 'Тип', 'Заголовок', 'Текст', 'Уведомление']); }
  return sh;
}
function event_(type, title, text, push) {
  const plain = (s) => String(s || '').slice(0, 1000).replace(/^[=+\-@]/, "'$&");
  eventSheet_().appendRow([Date.now(), plain(type), plain(title), plain(text), push ? 1 : '']);
  if (push) try { pushAll_(); } catch (e) { console.error('push: ' + e); }
}
function events_(n) {
  const sh = eventSheet_(), last = sh.getLastRow();
  if (last < 2) return [];
  const from = Math.max(2, last - n + 1);
  return sh.getRange(from, 1, last - from + 1, 5).getValues().map((r) => ({id: Number(r[0]), type: String(r[1]), title: String(r[2]), text: String(r[3]), push: !!r[4]}));
}

// ---------- данные для приложения ----------
function planRows_() { return SpreadsheetApp.openById(SHEET_ID).getSheetByName('План').getDataRange().getDisplayValues(); }
function appPlan_(rows, iso) {
  const [y, m, d] = iso.split('-').map(Number), dm = ('0' + d).slice(-2) + '\\.' + ('0' + m).slice(-2);
  const h = rows.findIndex((r) => r[0].trim() === 'День'), cols = h >= 0 ? rows[h].map((c) => c.trim()) : [];
  const row = h >= 0 ? rows.slice(h + 1).find((r) => new RegExp('(^|\\D)' + dm + '(\\D|$)').test(r[0])) : null;
  const list = (name) => row ? String(row[cols.indexOf(name)] || '').split(/;\s*/).map((x) => x.trim()).filter((x) => x && x !== '—').map((x) => x.charAt(0).toUpperCase() + x.slice(1)) : [];
  return {day: iso, name: PLAN_DAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()] + ', ' + d + ' ' + PLAN_MONTHS[m - 1], has: !!row, mine: list('Михаил'), claude: list('Claude')};
}
function appWait_(rows) {
  const s = rows.findIndex((r) => r[0].trim() === 'Проект'), out = [];
  if (s < 0) return out;
  const col = (re) => rows[s].findIndex((c) => re.test(c)), who = col(/мяч/i), need = col(/ждём|нужно/i), since = col(/с какого/i);
  for (let i = s + 1; i < rows.length && rows[i][0].trim(); i++) {
    const r = rows[i], n = String(r[need] || '').trim();
    if (!n || n === '—' || /^claude( code)?$/i.test(String(r[who]).trim())) continue;
    out.push({project: r[0], who: r[who], need: n, since: r[since] === '—' ? '' : r[since], me: /Михаил/.test(r[who])});
  }
  return out;
}
function appPortfolio_(rows) {
  const s = rows.findIndex((r) => r[0].trim() === 'Проект'), h = s >= 0 ? rows[s] : [], out = [];
  const total = h.indexOf('Итог проекта'), dev = h.indexOf('Развитие к цели');
  const pct = (v) => /\d/.test(String(v)) ? Math.round(Number(String(v).replace('%', '').replace(',', '.').trim())) : null;
  for (let i = s + 1; s >= 0 && i < rows.length && rows[i][0].trim(); i++) {
    const r = rows[i];
    out.push({name: r[0], status: r[1], total: pct(r[total]), dev: pct(r[dev]), parts: h.slice(2, total).map((n, k) => ({name: n, v: pct(r[k + 2])})).filter((p) => p.v !== null)});
  }
  const red = rows.find((r) => /Красная зона/.test(r[0]));
  return {red: red ? pct(red[1]) : 70, week: rows[1] ? [rows[1][1], rows[1][3]].join(' – ') : '', items: out};
}
function appSubs_(rows) {
  const h = rows[0].map((c) => c.trim()), at = (n) => h.indexOf(n);
  return rows.slice(1).filter((r) => r[0].trim()).map((r) => ({name: r[0], what: r[at('Что это')], status: r[at('Статус')], now: r[at('Сейчас')], total: /\d/.test(r[at('Итог')]) ? parseInt(r[at('Итог')], 10) : null}));
}
function appData_() {
  const ss = SpreadsheetApp.openById(SHEET_ID), val = (n) => ss.getSheetByName(n).getDataRange().getDisplayValues();
  const iso = (k) => Utilities.formatDate(new Date(Date.now() + k * 86400000), TZ, 'yyyy-MM-dd'), plan = val('План');
  const js = ss.getSheetByName('Журнал'), jl = js.getLastRow(), jf = Math.max(2, jl - 39);
  const log = jl < 2 ? [] : js.getRange(jf, 1, jl - jf + 1, 7).getDisplayValues().filter((r) => r[3]).map((r) => ({date: r[0], project: r[6] || r[1], what: r[3]}));
  const ms = memSheet_(), ml = ms.getLastRow(), mf = Math.max(1, ml - 15);
  return {
    at: Date.now(), today: appPlan_(plan, iso(0)), tomorrow: appPlan_(plan, iso(1)), wait: appWait_(plan),
    portfolio: appPortfolio_(val('Портфель')), subs: appSubs_(val('Подпроекты')), log: log, events: events_(40),
    chat: ml ? ms.getRange(mf, 2, ml - mf + 1, 2).getDisplayValues() : [], posted: JSON.parse(P.getProperty('POSTED') || '{}'),
    queue: JSON.parse(P.getProperty('QUEUE') || '[]').length, push: vapid_().pub, devices: JSON.parse(P.getProperty('PUSH_SUBS') || '[]').length,
  };
}

// «Выложено» → строка в «Журнале»
function markPosted_(id, on) {
  const m = JSON.parse(P.getProperty('POSTED') || '{}');
  Object.keys(m).forEach((k) => { if (Date.now() - m[k] > 30 * 86400000) delete m[k]; });
  if (on) m[id] = Date.now(); else delete m[id];
  P.setProperty('POSTED', JSON.stringify(m));
}
function posted_(b) {
  const lock = LockService.getUserLock(); lock.waitLock(20000);
  try {
    const id = String(b.id).slice(0, 40);
    if (JSON.parse(P.getProperty('POSTED') || '{}')[id]) return {reply: 'Уже отмечено.'};
    const clinic = /Клиника/.test(b.project), name = String(b.name || '').slice(0, 200);
    writeLog_([{project: clinic ? 'Проекты для других' : b.project, sub: clinic ? 'Клиника' : '', direction: 'Маркетинг', what: 'Выложено: ' + name + (b.where ? ' → ' + String(b.where).slice(0, 120) : ''), count: 1, weight: 1}], id);
    markPosted_(id, true);
    return {reply: 'Записал в журнал: выложено «' + name + '».'};
  } finally { lock.releaseLock(); }
}

// ---------- вход для приложения: POST, ключ в теле запроса ----------
function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (x) { return out_({error: 'Непонятный запрос'}); }
  if (b.k !== WEB_KEY) return out_({error: 'Нет доступа', auth: false});
  try {
    if (b.a === 'data') return out_(appData_());
    if (b.a === 'ask' || b.a === 'voice') {
      const text = (b.a === 'ask' ? String(b.q || '') : hear_(b)).trim().slice(0, 2000);
      if (!text) return out_({error: 'Не расслышал. Повтори или напиши текстом.'});
      const r = answer_(text);
      remember_('Михаил (приложение)', text); remember_('Джарвис', r.reply);
      return out_({text: text, reply: r.reply});
    }
    if (b.a === 'say') return out_(b.daro === 1 ? {audio: say_(String(b.t || ''))} : {error: 'Голос Daro выключен'}); // только по переключателю в приложении
    if (b.a === 'posted') return out_(posted_(b));
    if (b.a === 'undo') return out_({reply: undoLast_()});
    if (b.a === 'subscribe') return out_(subscribe_(b));
    if (b.a === 'test') { event_('Проверка', 'Уведомления работают', 'Так будут приходить план, выкладка и поломки сайтов.', true); return out_({ok: true, sent: P.getProperty('PUSH_LAST')}); }
    if (b.a === 'inbox') return out_({items: events_(12).filter((x) => x.push && Date.now() - x.id < 12 * 3600000)});
    if (b.a === 'event') { event_(b.type, b.title, b.text, !!b.push); return out_({ok: true}); }
    if (b.a === 'remind') { P.setProperty('REMIND', JSON.stringify((b.items || []).slice(0, 30).map((r) => ({id: String(r.id), day: String(r.day), time: String(r.time), name: String(r.name).slice(0, 80)})))); return out_({ok: true}); }
    return out_({error: 'Неизвестная команда'});
  } catch (err) { return out_({error: 'Ошибка: ' + String(err).slice(0, 200)}); }
}
function hear_(b) {
  try {
    return gemini_([{text: 'Дословно расшифруй голосовое сообщение на русском. Верни только текст. Если речи нет, верни пустую строку.'}, {inline_data: {mime_type: 'audio/wav', data: String(b.data)}}], false);
  } catch (e) { throw new Error('распознавание сейчас недоступно (кончился бесплатный лимит). Нажми микрофон на клавиатуре и продиктуй текстом'); }
}

// ---------- веб-уведомления (Web Push) без сторонних сервисов ----------
// Пуш идёт пустым: приложение само забирает текст из inbox, поэтому содержимое не проходит через Apple и Google.
const EC_P = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
const EC_N = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
const EC_G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
// Редактор Google не понимает запись 0n, поэтому числа заведены отдельно
const B0 = BigInt(0), B1 = BigInt(1), B2 = BigInt(2), B3 = BigInt(3), B4 = BigInt(4), B8 = BigInt(8);
const mod_ = (a, m) => { const r = a % m; return r < B0 ? r + m : r; };
function inv_(a, m) { let [x, y, u, v] = [mod_(a, m), m, B1, B0]; while (x > B1) { const q = y / x; [x, y, u, v] = [y - q * x, x, v - q * u, u]; } return mod_(u, m); }
function ecMul_(k) { // якобиевы координаты: одно деление на всё умножение
  const p = EC_P; let R = null;
  const dbl = ([X, Y, Z]) => { const d = mod_(Z * Z, p), g = mod_(Y * Y, p), b = mod_(X * g, p), a = mod_(B3 * (X - d) * (X + d), p), x = mod_(a * a - B8 * b, p); return [x, mod_(a * (B4 * b - x) - B8 * g * g, p), mod_((Y + Z) * (Y + Z) - g - d, p)]; };
  const add = ([X, Y, Z]) => { const z2 = mod_(Z * Z, p), h = mod_(EC_G[0] * z2 - X, p), r = mod_(EC_G[1] * z2 * Z - Y, p), h2 = mod_(h * h, p), h3 = mod_(h2 * h, p), v = mod_(X * h2, p), x = mod_(r * r - h3 - B2 * v, p); return [x, mod_(r * (v - x) - Y * h3, p), mod_(Z * h, p)]; };
  for (const bit of k.toString(2)) { if (R) R = dbl(R); if (bit === '1') R = R ? add(R) : [EC_G[0], EC_G[1], B1]; }
  const zi = inv_(R[2], p), z2 = mod_(zi * zi, p); return [mod_(R[0] * z2, p), mod_(R[1] * z2 * zi, p)];
}
const big_ = (bytes) => BigInt('0x' + bytes.map((b) => ('0' + (b & 255).toString(16)).slice(-2)).join(''));
const bytes_ = (n) => n.toString(16).padStart(64, '0').match(/../g).map((h) => { const v = parseInt(h, 16); return v > 127 ? v - 256 : v; });
const b64u_ = (x) => Utilities.base64EncodeWebSafe(x).replace(/=+$/, '');
const sha_ = (s) => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8);
const rnd_ = () => mod_(big_(sha_([1, 2, 3, 4].map(() => Utilities.getUuid()).join('') + Date.now())), EC_N - B1) + B1;
function vapid_() {
  const saved = P.getProperty('VAPID');
  if (saved) return JSON.parse(saved);
  const lock = LockService.getUserLock(); lock.waitLock(20000);
  try {
    if (P.getProperty('VAPID')) return JSON.parse(P.getProperty('VAPID'));
    const d = rnd_(), q = ecMul_(d), v = {d: d.toString(16), pub: b64u_([4].concat(bytes_(q[0]), bytes_(q[1])))};
    P.setProperty('VAPID', JSON.stringify(v)); return v;
  } finally { lock.releaseLock(); }
}
function sign_(text, dHex) {
  const z = big_(sha_(text)), d = BigInt('0x' + dHex);
  for (;;) { const k = rnd_(), r = mod_(ecMul_(k)[0], EC_N), s = mod_(inv_(k, EC_N) * (z + r * d), EC_N); if (r && s) return b64u_(bytes_(r).concat(bytes_(s))); }
}
function subscribe_(b) {
  const url = String(b.endpoint || '');
  if (!/^https:\/\/([a-z0-9-]+\.)*(push\.apple\.com|googleapis\.com|push\.services\.mozilla\.com|notify\.windows\.com)\//.test(url)) return {error: 'Этот браузер не подходит для уведомлений'};
  const all = JSON.parse(P.getProperty('PUSH_SUBS') || '[]').filter((s) => s.u !== url && s.u !== b.old);
  if (!b.off) all.push({u: url, n: String(b.name || '').slice(0, 30)});
  P.setProperty('PUSH_SUBS', JSON.stringify(all.slice(-8)));
  return {ok: true, devices: all.length};
}
function pushAll_() {
  const subs = JSON.parse(P.getProperty('PUSH_SUBS') || '[]');
  if (!subs.length) return;
  const v = vapid_(), jwt = {}, dead = [], codes = [];
  subs.forEach((s) => {
    const aud = s.u.match(/^https:\/\/[^/]+/)[0];
    if (!jwt[aud]) { const t = b64u_(JSON.stringify({typ: 'JWT', alg: 'ES256'})) + '.' + b64u_(JSON.stringify({aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://titkinmisha1994-rgb.github.io/jarvis-app/'})); jwt[aud] = t + '.' + sign_(t, v.d); }
    const code = UrlFetchApp.fetch(s.u, {method: 'post', headers: {TTL: '43200', Urgency: 'high', Authorization: 'vapid t=' + jwt[aud] + ', k=' + v.pub}, muteHttpExceptions: true}).getResponseCode();
    codes.push(s.n + ' ' + code);
    if (code === 404 || code === 410) dead.push(s.u);
  });
  P.setProperty('PUSH_LAST', codes.join(', '));
  if (dead.length) P.setProperty('PUSH_SUBS', JSON.stringify(JSON.parse(P.getProperty('PUSH_SUBS') || '[]').filter((s) => dead.indexOf(s.u) < 0)));
}
