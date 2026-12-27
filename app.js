// Экран приложения. Данные берёт из api.js
import { kv, call, parseAccess, accessText, publishPlan, openFile, subscribe, toWav, toBase64, splitCaption } from "./api.js";
const $ = (s, r = document) => r.querySelector(s), esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const main = $("#main"), nav = $("#nav"), stateEl = $("#state");
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const installed = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const IC = { day: "M5 5h14v15H5zM5 9h14M9 3v4M15 3v4", post: "M12 16V4M7 9l5-5 5 5M5 20h14", eq: "M6 20V10M12 20V4M18 20v-7", ask: "M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM6 12a6 6 0 0 0 12 0M12 18v3", feed: "M5 6h14M5 12h14M5 18h9" };
const TABS = [["day", "Сегодня"], ["post", "Выложить"], ["ask", "Джарвис"], ["eq", "Проекты"], ["feed", "Лента"]];
const svg = (d) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${d}"/></svg>`;
let access, data, pub, tab = new URLSearchParams(location.search).get("tab") || "day", busy = false, chat = [], pubError = "";
if (!TABS.some((t) => t[0] === tab)) tab = "day";
const files = new Map(); // расшифрованные файлы до закрытия приложения

function toast(t) { const e = $("#toast"); e.textContent = t; e.classList.add("on"); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove("on"), 4200); }
const ago = (ms) => { const m = Math.round((Date.now() - ms) / 60000); return m < 1 ? "только что" : m < 60 ? `${m} мин назад` : m < 1440 ? `${Math.round(m / 60)} ч назад` : new Date(ms).toLocaleDateString("ru", { day: "numeric", month: "long" }); };
const isoDay = (k = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yerevan" }).format(Date.now() + k * 864e5);
const low = (s) => s.toLowerCase().replace("youtube", "YouTube").replace("reels", "Reels");

// ---- запуск ----
(async () => {
  const fromLink = parseAccess(decodeURIComponent(location.hash.slice(1)));
  try { access = fromLink || (await kv.get("access")); if (fromLink) await kv.set("access", fromLink); } catch { access = fromLink; }
  if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { type: "module" }).catch(() => {});
  navigator.serviceWorker?.addEventListener("message", (e) => { if (e.data?.tab) { go(e.data.tab); refresh(); } });
  nav.innerHTML = TABS.map(([id, n]) => `<button data-tab="${id}">${svg(IC[id])}<span>${n}</span></button>`).join("");
  if (!access) return login();
  if (ios && !installed) return install();
  start();
})();

async function start() {
  nav.hidden = false;
  try { data = await kv.get("data"); pub = await kv.get("pub"); } catch {}
  go(tab); refresh();
}
async function refresh() {
  if (busy || !access) return; busy = true; document.body.classList.add("loading");
  const [a, b] = await Promise.allSettled([call(access, { a: "data" }), publishPlan(access)]);
  busy = false; document.body.classList.remove("loading");
  if (b.status === "fulfilled") { pub = b.value; pubError = ""; kv.set("pub", pub).catch(() => {}); } else pubError = "Список не обновился: " + (b.reason.name === "OperationError" ? "ключ не подошёл к файлам." : b.reason.message);
  if (a.status === "fulfilled") { data = a.value; kv.set("data", data).catch(() => {}); stateEl.textContent = ""; }
  else if (a.reason.auth) return login("Ключ не подошёл. Вставь ссылку ещё раз.");
  else { stateEl.textContent = data ? `Данные: ${ago(data.at)}` : ""; toast(a.reason.message); }
  if (!document.activeElement?.matches("textarea")) draw();
}
$("#reload").onclick = refresh;
document.addEventListener("visibilitychange", () => { if (!document.hidden && (!data || Date.now() - data.at > 60000)) refresh(); });
nav.onclick = (e) => { const b = e.target.closest("[data-tab]"); if (b) { scrollTo(0, 0); go(b.dataset.tab); } };
function go(t) { tab = t; nav.querySelectorAll("button").forEach((b) => (b.dataset.tab === t ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"))); draw(); }
function draw() {
  if (nav.hidden) return;
  if (!data && tab !== "ask") { main.innerHTML = `<section class="empty"><div class="scan"><i></i><i></i><i></i><i></i><i></i></div><p>${busy ? "Загружаю таблицу" : "Данных пока нет. Нажми «Обновить» справа вверху."}</p></section>`; return; }
  main.dataset.tab = tab; main.innerHTML = VIEW[tab](); if (tab === "ask") scrollChat(); if (tab === "post") loadThumbs();
}

// ---- разделы ----
const head = (h, sub = "") => `<div class="head"><h1>${esc(h)}</h1>${sub ? `<p>${esc(sub)}</p>` : ""}</div>`;
const rows = (a) => `<ul class="tasks">${a.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>`;
const VIEW = {
  day() {
    const t = data.today, m = data.tomorrow, due = (pub?.days?.[isoDay()] || []).filter((x) => !data.posted[x.id]), me = data.wait.filter((w) => w.me), they = data.wait.filter((w) => !w.me);
    const w = (x) => `<li><div><b>${esc(x.project)}</b>${x.since ? `<time>с ${esc(x.since)}</time>` : ""}</div><p>${esc(x.need)}</p>${x.me ? "" : `<small>Ждём: ${esc(x.who)}</small>`}</li>`;
    return head(t.name[0].toUpperCase() + t.name.slice(1)) + pushCard() +
      (due.length ? `<button class="call" data-go="post"><span><b>Выложить сегодня: ${due.length}</b>${esc(due.map((x) => x.name).join(", "))}</span>${svg("M9 5l7 7-7 7")}</button>` : "") +
      `<div class="cols"><section class="card"><h2>Мои дела</h2>${t.mine.length ? rows(t.mine) : `<p class="mut">${t.has ? "На сегодня для тебя ничего не записано." : "В плане недели этого дня нет."}</p>`}</section>
      <section class="card"><h2>Делает Claude</h2>${t.claude.length ? rows(t.claude) : `<p class="mut">Ничего не записано.</p>`}</section>
      ${m.has ? `<section class="card dim"><h2>Завтра, ${esc(m.name.split(", ")[1])}</h2>${m.mine.length ? rows(m.mine) : `<p class="mut">Для тебя ничего.</p>`}</section>` : ""}</div>
      <div class="cols two"><section class="card"><h2>Ждут от меня <em>${me.length}</em></h2><ul class="wait">${me.map(w).join("") || "<li>Никто не ждёт.</li>"}</ul></section>
      <section class="card"><h2>Ждём от других <em>${they.length}</em></h2><ul class="wait">${they.map(w).join("") || "<li>Ничего не ждём.</li>"}</ul></section></div>`;
  },
  post() {
    const days = Object.keys(pub?.days || {}).filter((d) => d >= isoDay()).sort();
    const it = (x) => { const done = data.posted[x.id], f = files.get(x.video?.file);
      return `<article class="card post${done ? " done" : ""}" data-id="${x.id}"><div class="pv" data-thumb="${x.thumb || ""}">${svg(IC.post)}</div>
      <div class="pi"><h3>${esc(x.name)}</h3>${x.title ? `<p class="t">${esc(x.title)}</p>` : ""}<p class="mut">${esc(x.when || "Время не указано")}</p><p class="mut">${esc(x.where || "Куда — не указано")}</p>${x.miss.length ? `<p class="warn">${esc(x.miss.join("; "))}</p>` : ""}</div>
      <div class="acts">${x.video ? `<button class="btn main" data-file="video">${f ? "Сохранить видео" : `Скачать видео, ${Math.max(1, Math.round(x.video.size / 1e6))} МБ`}</button>` : ""}${x.cover ? `<button class="btn" data-file="cover">${files.get(x.cover.file) ? "Сохранить обложку" : "Скачать обложку"}</button>` : ""}
      ${splitCaption(x.caption).map((c, i) => `<button class="btn" data-copy="${i}">Скопировать: ${esc(low(c.name))}</button>`).join("")}</div>
      ${x.caption ? `<details><summary>Показать текст</summary><pre>${esc(x.caption)}</pre></details>` : ""}
      ${x.day === isoDay() ? (done ? `<p class="ok">Выложено, записано в журнал</p>` : `<button class="btn go" data-posted>Выложено</button>`) : ""}</article>`; };
    return head("Выложить", pub?.at ? `Собрано на Mac ${ago(pub.at)}` : "") + (pubError ? `<p class="warn card">${esc(pubError)}</p>` : "") +
      (days.includes(isoDay()) ? "" : `<section class="card"><p class="mut">На сегодня в файлах с подписями ничего не запланировано.</p></section>`) +
      days.map((d) => `<h2 class="dayh">${d === isoDay() ? "Сегодня" : d === isoDay(1) ? "Завтра" : new Date(d + "T12:00").toLocaleDateString("ru", { weekday: "long", day: "numeric", month: "long" })}</h2><div class="posts">${pub.days[d].map((x) => it({ ...x, day: d })).join("")}</div>`).join("") + `<p class="mut foot">Карусели выходят сами, их здесь нет.</p>`;
  },
  eq() {
    const p = data.portfolio, tone = (v) => (v === null ? "off" : v < p.red ? "r" : v < 90 ? "y" : "g");
    const bar = (x) => { const n = x.total === null ? 0 : Math.max(x.total > 0 ? 1 : 0, Math.min(10, Math.round(x.total / 10)));
      return `<div class="ch ${tone(x.total)}" role="img" aria-label="${esc(x.name)}: ${x.total === null ? "нет данных за неделю" : x.total + "%"}"><div class="leds">${Array.from({ length: 10 }, (_, i) => `<i class="${10 - i <= n ? "on" : ""}" style="--d:${10 - i}"></i>`).join("")}</div><b>${x.total === null ? "—" : x.total + "%"}</b><span>${esc(x.name)}</span></div>`; };
    const small = (x) => `<div class="mini ${tone(x.v)}"><span>${esc(x.name)}</span><i style="--w:${Math.min(100, x.v)}%"></i><b>${x.v}%</b></div>`;
    const on = p.items.filter((x) => x.total !== null), off = p.items.filter((x) => x.total === null);
    return head("Проекты", p.week ? `Неделя ${p.week}. Доля недельной нормы` : "") + `<section class="rack">${on.map(bar).join("")}</section>
      <div class="cols two"><section class="card"><h2>Проекты для других</h2><ul class="subs">${data.subs.map((s) => `<li class="${tone(s.total)}"><i class="lamp"></i><div><b>${esc(s.name)}</b><small>${esc(s.status)}</small><p>${esc(s.now)}</p></div><em>${s.total === null ? "—" : s.total + "%"}</em></li>`).join("")}</ul></section>
      <section class="card"><h2>По направлениям</h2>${on.map((x) => `<div class="dir"><h3>${esc(x.name)}${x.dev !== null ? `<small>к цели ${x.dev}%</small>` : ""}</h3>${x.parts.map(small).join("") || `<p class="mut">Подробности в списке подпроектов.</p>`}</div>`).join("")}
      ${off.length ? `<div class="dir"><h3>Не считаются на этой неделе</h3>${off.map((x) => `<p class="mut"><b>${esc(x.name)}.</b> ${esc(x.status)}</p>`).join("")}</div>` : ""}</section></div>`;
  },
  ask() {
    const h = [...(data?.chat || []).map(([w, t]) => ({ me: /^Михаил/.test(w), t })), ...chat];
    return `<div class="chat">${h.map((m) => `<p class="${m.me ? "me" : "he"}${m.wait ? " wait" : ""}">${esc(m.t)}</p>`).join("") || `<p class="he">Спроси «что сегодня?» или расскажи, что сделал. Я запишу в журнал.</p>`}</div>
      <form class="say"><div class="quick"><button type="button" data-q="Что сегодня?">Что сегодня?</button><button type="button" data-q="Что завтра?">Что завтра?</button><button type="button" data-q="Отмени">Отмени запись</button><button type="button" id="daro" role="switch" aria-checked="${daroOn()}">Голос Daro: ${daroOn() ? "вкл" : "выкл"}</button></div>
      <textarea rows="1" placeholder="Напиши или продиктуй" aria-label="Сообщение Джарвису"></textarea><button type="button" id="mic" aria-label="Говорить">${svg(IC.ask)}</button><button class="send" aria-label="Отправить">${svg("M12 19V5M6 11l6-6 6 6")}</button></form>`;
  },
  feed() {
    const day = (d) => { const [a, b, c] = d.split("."); return `${c}-${b}-${a}`; }, by = {};
    for (const e of data.events) if (!["План", "Выложить", "Проверка"].includes(e.type)) (by[new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Yerevan" }).format(e.id)] ??= []).unshift({ who: e.type, t: e.title, p: e.text, bad: e.type === "Сайт сломался" });
    for (const l of data.log) (by[day(l.date)] ??= []).push({ who: l.project, t: l.what });
    return head("Лента", "Что сделали Claude, Claude Code и ты") + Object.keys(by).sort().reverse().map((d) => `<h2 class="dayh">${d === isoDay() ? "Сегодня" : d === isoDay(-1) ? "Вчера" : new Date(d + "T12:00").toLocaleDateString("ru", { day: "numeric", month: "long" })}</h2><ul class="feed card">${by[d].map((x) => `<li class="${x.bad ? "bad" : ""}"><small>${esc(x.who)}</small><p>${esc(x.t)}</p>${x.p ? `<p class="mut">${esc(x.p)}</p>` : ""}</li>`).join("")}</ul>`).join("");
  },
};

// ---- нажатия ----
main.addEventListener("click", async (e) => {
  const b = e.target.closest("button"); if (!b) return;
  if (b.dataset.go) { go(b.dataset.go); return scrollTo(0, 0); }
  if (b.dataset.q) return ask(b.dataset.q);
  if (b.id === "mic") return mic(b);
  if (b.id === "daro") { const on = !daroOn(); localStorage.daro = on ? "1" : "0"; if (!on) { turn++; player.pause(); } b.setAttribute("aria-checked", on); b.textContent = `Голос Daro: ${on ? "вкл" : "выкл"}`; return toast(on ? "Голос Daro включён. Он тратит лимит, общий с сериями." : "Отвечаю обычным голосом."); }
  if (b.id === "pushon") return pushOn(b);
  if (b.id === "pushtest") { b.disabled = true; try { await call(access, { a: "test" }); toast("Отправил. Придёт через несколько секунд."); } catch (x) { toast(x.message); } b.disabled = false; return; }
  const art = b.closest("[data-id]"); if (!art) return;
  const x = Object.values(pub.days).flat().find((i) => i.id === art.dataset.id); if (!x) return;
  if (b.dataset.copy) { const c = splitCaption(x.caption)[b.dataset.copy]; try { await navigator.clipboard.writeText(c.text); toast(`Скопировано: ${low(c.name)}`); } catch { $("details", art).open = true; toast("Не получилось скопировать. Текст открыт ниже."); } return; }
  if (b.dataset.file) return getFile(b, x[b.dataset.file], b.dataset.file === "video" ? "видео" : "обложку");
  if ("posted" in b.dataset) {
    b.disabled = true; b.textContent = "Записываю";
    try { const r = await call(access, { a: "posted", id: x.id, name: x.name, project: x.project, where: x.where }); data.posted[x.id] = Date.now(); toast(r.reply); draw(); refresh(); } catch (er) { b.disabled = false; b.textContent = "Выложено"; toast(er.message); }
  }
});
const loading = new Set();
async function getFile(b, f, what) {
  let blob = files.get(f.file);
  if (!blob) { // на iPhone сохранять можно только сразу после нажатия, поэтому скачивание и сохранение — два нажатия
    if (loading.has(f.file)) return; loading.add(f.file);
    const id = b.closest("[data-id]").dataset.id, kind = b.dataset.file; // экран мог обновиться: кнопку каждый раз ищем заново
    const label = (t, off) => { const x = main.querySelector(`[data-id="${id}"] [data-file="${kind}"]`); if (x) { x.textContent = t; x.disabled = off; } };
    label("Скачиваю", true);
    try { blob = new Blob([await openFile(access, f.file, (p) => label(`Скачиваю ${Math.round(p * 100)}%`, true))], { type: f.type }); files.set(f.file, blob); } catch (e) { label("Скачать ещё раз", false); return toast(e.message); } finally { loading.delete(f.file); }
    label("Сохранить " + what, false); if (ios) return toast(`Готово. Нажми «Сохранить ${what}».`);
  }
  const file = new File([blob], f.name, { type: f.type });
  if (ios && navigator.canShare?.({ files: [file] })) return navigator.share({ files: [file] }).catch((e) => { if (e.name !== "AbortError") toast("Не получилось открыть меню. Нажми ещё раз."); });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function loadThumbs() { main.querySelectorAll("[data-thumb]").forEach(async (el) => { const n = el.dataset.thumb; if (!n) return; try { if (!files.has(n)) files.set(n, new Blob([await openFile(access, n)], { type: "image/jpeg" })); const u = URL.createObjectURL(files.get(n)); el.innerHTML = `<img alt="" src="${u}">`; $("img", el).onload = () => URL.revokeObjectURL(u); } catch (e) { console.warn("превью", e.message); } }); }

// ---- разговор ----
const scrollChat = () => requestAnimationFrame(() => scrollTo(0, document.documentElement.scrollHeight));
main.addEventListener("submit", (e) => { e.preventDefault(); const t = $("textarea", main), v = t.value.trim(); if (v) { t.value = ""; t.blur(); ask(v); } });
main.addEventListener("keydown", (e) => { if (e.target.matches("textarea") && e.key === "Enter" && !e.shiftKey && !ios) { e.preventDefault(); e.target.form.requestSubmit(); } });
main.addEventListener("input", (e) => { if (e.target.matches("textarea")) { e.target.style.height = "auto"; e.target.style.height = Math.min(140, e.target.scrollHeight) + "px"; } });
function speak(t) { try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(t); u.lang = "ru-RU"; const v = speechSynthesis.getVoices().filter((x) => x.lang.startsWith("ru")); u.voice = v.find((x) => /premium|enhanced|улучш/i.test(x.name)) || v[0] || null; speechSynthesis.speak(u); } catch {} }
// По умолчанию ответ читает сам телефон или браузер. Голос Daro — только если включён переключателем: его бесплатный лимит бережём для серий
const daroOn = () => localStorage.daro === "1";
// Daro приходит из скрипта отдельно от текста; если его нет дольше 40 секунд или кончился лимит, читает сам телефон
const player = new Audio(), SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA="; let turn = 0;
const unlock = () => { turn++; try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(" "); u.volume = 0; speechSynthesis.speak(u); } catch {} player.src = SILENCE; player.play().catch(() => {}); }; // iPhone говорит только после нажатия
async function voiceOut(t) {
  const my = ++turn; if (!daroOn()) return speak(t);
  try { const r = await call(access, { a: "say", t, daro: 1 }, 40000); if (my !== turn) return; player.src = "data:audio/wav;base64," + r.audio; await player.play(); } catch (e) { console.warn("голос", e.message); if (my === turn) speak(t); }
}
async function ask(q, voice) {
  if (ask.on) return toast("Подожди ответа."); ask.on = true; if (!voice) unlock();
  const me = { me: true, t: voice ? "Слушаю запись" : q, wait: !!voice }, he = { t: "Думаю", wait: true }; chat.push(me, he); if (tab === "ask") draw();
  try { const r = await call(access, voice ? { a: "voice", data: voice } : { a: "ask", q }); me.t = r.text; me.wait = false; he.t = r.reply; voiceOut(r.reply); } catch (e) { if (voice) chat.splice(chat.indexOf(me), 1); he.t = e.message; he.err = true; }
  he.wait = false; ask.on = false; if (tab === "ask") draw();
}
let rec;
async function mic(b) {
  if (rec) return rec.stop();
  unlock(); const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SR && !ios) { // на Mac браузер распознаёт сам, лимит нейросети не тратится
    const s = new SR(); s.lang = "ru-RU"; let got = "", failed = ""; rec = s; b.classList.add("rec");
    s.onresult = (e) => (got = [...e.results].map((x) => x[0].transcript).join(" ")); s.onerror = (e) => (failed = e.error);
    s.onend = () => { rec = null; b.classList.remove("rec"); if (got) ask(got); else toast(failed === "not-allowed" ? "Нет доступа к микрофону. Разреши его в настройках браузера." : "Не расслышал. Попробуй ещё раз."); }; return s.start();
  }
  try {
    const st = await navigator.mediaDevices.getUserMedia({ audio: true }), m = new MediaRecorder(st), parts = []; let timer;
    m.ondataavailable = (e) => parts.push(e.data);
    m.onstop = async () => { clearTimeout(timer); st.getTracks().forEach((t) => t.stop()); rec = null; $("#mic")?.classList.remove("rec"); try { ask("", await toBase64(await toWav(new Blob(parts, { type: m.mimeType })))); } catch { toast("Запись не получилась. Нажми микрофон на клавиатуре и продиктуй."); } };
    m.start(); rec = m; b.classList.add("rec"); toast("Говори. Нажми ещё раз, когда закончишь."); timer = setTimeout(() => m.state === "recording" && m.stop(), 60000);
  } catch { rec = null; toast("Нет доступа к микрофону. Нажми микрофон на клавиатуре и продиктуй."); }
}

// ---- уведомления ----
function pushCard() {
  if (!("PushManager" in window) || !("Notification" in window)) return "";
  if (Notification.permission === "denied") return `<section class="card note"><p>Уведомления запрещены. ${ios ? "Открой Настройки → Уведомления → Джарвис и включи." : "Разреши их в настройках сайта в браузере."}</p></section>`;
  if (Notification.permission === "granted" && localStorage.push) { if (localStorage.push !== "seen") { localStorage.push = "seen"; return `<section class="card note"><p>Уведомления включены.</p><button class="btn" id="pushtest">Проверить</button></section>`; } return ""; }
  return `<section class="card note"><p><b>Включи уведомления.</b> План утром, «пора выкладывать», поломки сайтов и готовые задачи.</p><button class="btn main" id="pushon">Включить</button></section>`;
}
async function pushOn(b) {
  b.disabled = true;
  try { if ((await Notification.requestPermission()) !== "granted") { draw(); return; } await subscribe(access, data.push, ios ? "iPhone" : "Mac"); localStorage.push = "new"; draw(); } catch (e) { b.disabled = false; toast("Не включилось: " + e.message); }
}

// ---- вход и установка ----
function login(msg = "") {
  nav.hidden = true; main.innerHTML = `<section class="gate"><h1>Подключи приложение</h1><p>Открой ссылку из файла «Джарвис — приложение» на Mac или вставь её сюда. Это нужно один раз.</p>${msg ? `<p class="warn">${esc(msg)}</p>` : ""}<button class="btn main" id="paste">Вставить ссылку</button><form id="lf"><input type="password" autocomplete="off" aria-label="Ссылка с ключом" placeholder="или вставь вручную"><button class="btn">Войти</button></form></section>`;
  const use = async (s) => { const a = parseAccess(s); if (!a) return toast("Это не та ссылка. Скопируй её целиком."); access = a; try { await kv.set("access", a); } catch {} start(); };
  $("#paste").onclick = async () => { try { use(await navigator.clipboard.readText()); } catch { $("#lf input").focus(); toast("Вставь ссылку в поле ниже."); } };
  $("#lf").onsubmit = (e) => { e.preventDefault(); e.stopPropagation(); use($("#lf input").value); };
}
function install() {
  nav.hidden = true; main.innerHTML = `<section class="gate"><h1>Поставь на экран «Домой»</h1><p>Уведомления на iPhone работают только у приложения с экрана «Домой».</p><ol><li><button class="btn main" id="cp">Скопировать ссылку</button><span>На случай, если приложение её спросит.</span></li><li>Нажми «Поделиться» внизу Safari.</li><li>Выбери «На экран „Домой“» и «Добавить».</li><li>Открой «Джарвис» с экрана «Домой». Если спросит, нажми «Вставить ссылку».</li></ol><button class="btn" id="skip">Открыть здесь без уведомлений</button></section>`;
  $("#cp").onclick = async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname + "#" + accessText(access)); toast("Скопировано."); } catch { toast("Не получилось. Можно продолжать без этого."); } };
  $("#skip").onclick = start;
  if (!location.hash) history.replaceState(null, "", "#" + accessText(access)); // чтобы значок на экране «Домой» сразу знал ключ
}
