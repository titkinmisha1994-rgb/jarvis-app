// Правки к «Код.gs»: (исходник, новый код) → исправленный исходник. Ключи не трогает и не выводит.
function patchKod(src, wl, app) {
  const once = (a, b) => { const n = src.split(a).length - 1; if (n !== 1) throw new Error('место найдено ' + n + ' раз: ' + a.slice(0, 50)); src = src.replace(a, () => b); };
  const cut = (from, to, b) => { const i = src.indexOf(from), j = src.indexOf(to, i); if (i < 0 || j < 0) throw new Error('нет блока ' + from); src = src.slice(0, i) + b + src.slice(j); };
  if (src.includes('function answer_(')) throw new Error('уже установлено');
  cut('function writeLog_(items) {', 'function memSheet_()', wl + '\n');
  // нейросеть: при ошибке бросает исключение, дальше решает answer_
  cut("  try { return JSON.parse(gemini_([{text: prompt}], true)); }", 'function writeLog_', '  return JSON.parse(gemini_([{text: prompt}], true));\n}\n\n');
  once('{"project": "точное имя проекта из эквалайзера", ', '{"project": "точное имя проекта из эквалайзера", "sub": "имя подпроекта, если это «Проекты для других», иначе пусто", ');
  once("вопросы и планы не записывай. ", "вопросы, планы и просьбы не записывай. На вопрос о проекте отвечай по разделу ПЛАН И ОЖИДАНИЯ: что сделано, у кого мяч, чего ждём и с какого числа. Чего нет в данных, так и скажи. ");
  once("  const today = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy, EEEE');", "  const plan = ss.getSheetByName('План').getDataRange().getDisplayValues().map(r => r.filter(String).join(' | ')).filter(String).join('\\n').slice(0, 9000);\n  const subs = ss.getSheetByName('Подпроекты').getDataRange().getDisplayValues().map(r => r.filter(String).join(' | ')).filter(String).join('\\n').slice(0, 3000);\n  const today = Utilities.formatDate(new Date(), TZ, 'dd.MM.yyyy, EEEE');");
  once("+ port + ", "+ port + '\\n\\nПОДПРОЕКТЫ:\\n' + subs + '\\n\\nПЛАН И ОЖИДАНИЯ:\\n' + plan + ");
  // Telegram и Siri отвечают через answer_
  const th = /const planDay = planIntent_\(text\);\s*const out = planDay === null \? think_\(text\) : \{reply: planAnswer_\(planDay\), log: \[\]\};\s*if \(out\.log && out\.log\.length\) writeLog_\(out\.log\);/g;
  if ((src.match(th) || []).length !== 2) throw new Error('вызовы think_: ' + (src.match(th) || []).length);
  src = src.replace(th, 'const out = answer_(text);');
  once("if (p.mode === 'alarm') return out_(alarm_());", "if (p.mode === 'alarm') return out_(alarm_());\n    if (p.mode === 'utro') return out_({reply: 'Доброе утро! ' + planAnswer_(0)});");
  once("  if (!lock.tryLock(1000)) return;\n  try {", "  if (!lock.tryLock(1000)) return;\n  try { tick_(); } catch (e) { console.error('tick: ' + e); }\n  try {");
  return src.trimEnd() + '\n\n' + app;
}
