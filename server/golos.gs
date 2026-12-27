// ---------- голос Daro (Gemini TTS, бесплатный уровень) ----------
// Звук отдаётся прямо в ответе (base64 WAV): файлы на Диске не копятся и ссылок наружу нет.
// Бесплатно 10 ответов в день на каждую модель: кончилась первая — говорит вторая тем же голосом
const TTS_MODELS = ['gemini-3.8-flash-tts', 'gemini-3.8-flash-lite-tts'], TTS_NAME = 'Daro';
function doGet(e) {
  const res = doGetText_(e), p = (e && e.parameter) || {};
  // По умолчанию Daro выключен: лимит бережём для серий. Вернуть для команд iPhone — свойство скрипта DARO_KOMANDY = 1
  if (p.voice !== '1' || P.getProperty('DARO_KOMANDY') !== '1') return res;
  const j = JSON.parse(res.getContent());
  if (j.reply) try { j.audio = say_(j.reply); } catch (x) { console.error('голос: ' + x); }
  return out_(j); // нет audio — команда на iPhone прочитает reply сама
}
// До ~15 секунд речи: чем короче, тем меньше ждать: целые предложения, остальное видно на экране
function short_(text) {
  const t = String(text).replace(/https?:\/\/\S+/g, 'ссылка').replace(/[*_#`•]/g, '').replace(/\s+/g, ' ').trim(), max = 200;
  if (t.length <= max) return t;
  const c = t.slice(0, max), i = Math.max(c.lastIndexOf('. '), c.lastIndexOf('! '), c.lastIndexOf('? '));
  return i > 80 ? c.slice(0, i + 1) : c.slice(0, c.lastIndexOf(' ')) + '.';
}
function ttsFetch_(path, body) {
  const o = {method: body ? 'post' : 'get', headers: {'x-goog-api-key': P.getProperty('GEMINI_KEY')}, muteHttpExceptions: true};
  if (body) { o.contentType = 'application/json'; o.payload = JSON.stringify(body); }
  const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/' + path, o), t = r.getContentText();
  if (r.getResponseCode() !== 200) { const x = new Error(r.getResponseCode() + ' ' + t.slice(0, 600)); x.code = r.getResponseCode(); throw x; }
  return JSON.parse(t);
}
function ttsVoice_() {
  let v = P.getProperty('TTS_VOICE'); if (v) return v;
  const l = ttsFetch_('voices?type=prebuilt&page_size=1000&search=' + TTS_NAME).voices || [];
  const f = l.filter((x) => new RegExp('(^|[^a-z])' + TTS_NAME + '([^a-z]|$)', 'i').test([x.display_name, x.displayName, x.name, x.voice, x.id].join(' ')))[0];
  if (!f) throw new Error('голос не найден, в ответе ' + l.length + ': ' + JSON.stringify(l[0] || {}).slice(0, 300));
  v = String(f.id || f.voice || f.name).replace(/^voices\//, ''); P.setProperty('TTS_VOICE', v); return v;
}
function say_(text, lite) {
  const day = Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd'); // лимит Google обновляется по этому времени
  let last = new Error('дневной лимит голоса кончился');
  for (const m of lite ? TTS_MODELS.slice(1) : TTS_MODELS) {
    if (P.getProperty('TTS_OFF_' + m) === day) continue;
    try {
      const r = ttsFetch_('interactions', {model: m, store: false, input: [{type: 'user_input', content: [{type: 'text', text: short_(text), annotations: [{type: 'speech_metadata', style: 'спокойно, уверенно, по-деловому'}]}]}], response_format: {type: 'audio'}, generation_config: {speech_config: [{voice: ttsVoice_()}]}});
      const a = [].concat.apply([], (r.steps || []).map((s) => s.content || [])).filter((c) => c.type === 'audio' && c.data).pop();
      if (a) return wav_(a.data, a.mime_type || a.mimeType || '');
      last = new Error('пустой ответ голоса');
    } catch (x) { last = x; if (x.code === 429 && /per.?day/i.test(x.message)) P.setProperty('TTS_OFF_' + m, day); }
  }
  throw last;
}
// Если пришёл «голый» звук без заголовка, добавляем заголовок WAV
function wav_(b64, mime) {
  if (b64.slice(0, 5) === 'UklGR' || /mpeg|mp3|ogg|mp4|aac/i.test(mime)) return b64;
  const d = Utilities.base64Decode(b64), rate = +((mime.match(/rate=(\d+)/) || [])[1] || 24000), h = [], s = (x) => { for (const c of x) h.push(c.charCodeAt(0)); }, i = (n, k) => { for (let q = 0; q < k; q++) { const v = (n >> (8 * q)) & 255; h.push(v > 127 ? v - 256 : v); } };
  s('RIFF'); i(36 + d.length, 4); s('WAVEfmt '); i(16, 4); i(1, 2); i(1, 2); i(rate, 4); i(rate * 2, 4); i(2, 2); i(16, 2); s('data'); i(d.length, 4);
  return Utilities.base64Encode(h.concat(d));
}
