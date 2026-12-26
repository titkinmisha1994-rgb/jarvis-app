// Данные и связь. Без экрана: при переносе в iOS меняется только этот слой и вид, логика остаётся.
const te = new TextEncoder(), td = new TextDecoder();
export const MEDIA = "https://raw.githubusercontent.com/titkinmisha1994-rgb/jarvis-app/media/";

// ---- маленькое хранилище, общее для приложения и уведомлений ----
const db = () => new Promise((ok, no) => { const r = indexedDB.open("jarvis", 1); r.onupgradeneeded = () => r.result.createObjectStore("kv"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
export const kv = {
  async get(k) { const d = await db(); return new Promise((ok, no) => { const r = d.transaction("kv").objectStore("kv").get(k); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); },
  async set(k, v) { const d = await db(); return new Promise((ok, no) => { const t = d.transaction("kv", "readwrite"); t.objectStore("kv").put(v, k); t.oncomplete = () => ok(); t.onerror = () => no(t.error); }); },
};

// ---- доступ: «адрес.ключ» приходит в ссылке после # и живёт только на устройстве ----
export function parseAccess(s) { const m = String(s || "").trim().match(/([A-Za-z0-9_-]{40,})\.([A-Za-z0-9]{16,})\s*$/); return m ? { id: m[1], key: m[2] } : null; }
export const accessText = (a) => `${a.id}.${a.key}`;

export async function call(access, body, ms = 60000) {
  let res;
  try {
    res = await fetch(`https://script.google.com/macros/s/${access.id}/exec`, { method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ k: access.key, ...body }), signal: AbortSignal.timeout(ms) });
  } catch (e) { throw new Error(e.name === "TimeoutError" ? "Джарвис долго не отвечает. Попробуй ещё раз." : "Нет связи с интернетом."); }
  let j; try { j = await res.json(); } catch { throw new Error("Джарвис ответил непонятно. Попробуй через минуту."); }
  if (j.error) { const e = new Error(j.error); e.auth = j.auth === false; throw e; }
  return j;
}

// ---- «Выложить сегодня»: файлы лежат в интернете зашифрованными, ключ есть только в приложении ----
let keyCache;
const mediaKey = (access) => (keyCache ??= crypto.subtle.digest("SHA-256", te.encode("jarvis-media:" + access.key)).then((h) => crypto.subtle.importKey("raw", h, "AES-GCM", false, ["decrypt"])));
export async function openFile(access, name, onProgress) {
  const res = await fetch(MEDIA + name + ".bin", name === "plan" ? { cache: "no-cache" } : {});
  if (!res.ok) { const e = new Error(res.status === 404 ? "Файл ещё не выгружен с Mac." : "Не удалось скачать файл."); e.status = res.status; throw e; }
  const total = +res.headers.get("content-length") || 0, reader = res.body.getReader(), parts = []; let got = 0;
  for (;;) { const { done, value } = await reader.read(); if (done) break; parts.push(value); got += value.length; if (total && onProgress) onProgress(Math.min(1, got / total)); }
  const buf = new Uint8Array(got); let p = 0; for (const x of parts) { buf.set(x, p); p += x.length; }
  return crypto.subtle.decrypt({ name: "AES-GCM", iv: buf.subarray(0, 12) }, await mediaKey(access), buf.subarray(12));
}
export async function publishPlan(access) { try { return JSON.parse(td.decode(await openFile(access, "plan"))); } catch (e) { if (e.status === 404) return { days: {} }; throw e; } }

// ---- уведомления ----
const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
export async function subscribe(access, vapid, name) {
  const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
  const same = old && new Uint8Array(old.options.applicationServerKey || []).join() === fromB64(vapid).join();
  if (old && !same) await old.unsubscribe();
  const sub = same ? old : await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: fromB64(vapid) });
  await kv.set("access", access);
  return call(access, { a: "subscribe", endpoint: sub.endpoint, name, old: old && !same ? old.endpoint : "" });
}

// ---- голос: запись → WAV 16 кГц (нейросеть принимает его всегда, формат iPhone — нет) ----
export async function toWav(blob) {
  const Ctx = window.AudioContext || window.webkitAudioContext, ctx = new Ctx(), src = await ctx.decodeAudioData(await blob.arrayBuffer()); ctx.close();
  const off = new OfflineAudioContext(1, Math.ceil(src.duration * 16000), 16000), n = off.createBufferSource(); n.buffer = src; n.connect(off.destination); n.start();
  const f = (await off.startRendering()).getChannelData(0), b = new DataView(new ArrayBuffer(44 + f.length * 2)), w = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  w(0, "RIFF"); b.setUint32(4, 36 + f.length * 2, true); w(8, "WAVEfmt "); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, 16000, true); b.setUint32(28, 32000, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); w(36, "data"); b.setUint32(40, f.length * 2, true);
  for (let i = 0; i < f.length; i++) b.setInt16(44 + i * 2, Math.max(-1, Math.min(1, f[i])) * 32767, true);
  return new Blob([b.buffer], { type: "audio/wav" });
}
export const toBase64 = (blob) => new Promise((ok) => { const r = new FileReader(); r.onload = () => ok(r.result.split(",")[1]); r.readAsDataURL(blob); });

// Подпись из файла → поля для кнопок «Скопировать»
export function splitCaption(text) {
  const out = [], t = String(text || "").trim(), re = /^(НАЗВАНИЕ|ОПИСАНИЕ|ПОДПИСЬ|ТЕГИ|ХЭШТЕГИ|ЗАКРЕПЛ[ЁЕ]ННЫЙ КОММЕНТАРИЙ)([^:\n]*):[ \t]*\n?/gim, m = [...t.matchAll(re)];
  if (!m.length) return t ? [{ name: "Подпись", text: t }] : [];
  if (m[0].index > 0 && t.slice(0, m[0].index).trim()) out.push({ name: "Подпись", text: t.slice(0, m[0].index).trim() });
  m.forEach((x, i) => { const v = t.slice(x.index + x[0].length, m[i + 1]?.index).trim(), n = x[1] + x[2]; if (v) out.push({ name: n[0].toUpperCase() + n.slice(1).toLowerCase().trim(), text: v }); });
  return out;
}
