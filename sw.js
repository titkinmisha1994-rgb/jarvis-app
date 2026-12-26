// Работа без сети и уведомления
import { kv, call } from "./api.js";
const V = "jarvis-1", SHELL = ["./", "style.css", "app.js", "api.js", "icon-192.png", "manifest.webmanifest"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(V).then((c) => c.addAll(SHELL))); });
self.addEventListener("activate", (e) => e.waitUntil((async () => { for (const k of await caches.keys()) if (k !== V) await caches.delete(k); await clients.claim(); })()));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => { const c = await caches.open(V);
    try { const r = await fetch(e.request, { cache: "no-cache" }); if (r.ok) c.put(u.pathname, r.clone()); return r; }
    catch { return (await c.match(u.pathname)) || (await c.match("./")) || Response.error(); } })());
});
self.addEventListener("push", (e) => e.waitUntil((async () => {
  let list = [];
  try { const a = await kv.get("access"), seen = (await kv.get("seen")) || Date.now() - 6e5; const all = (await call(a, { a: "inbox" }, 20000)).items; list = all.filter((x) => x.id > seen); if (!list.length && all.length) list = all.slice(-1); await kv.set("seen", Math.max(seen, ...all.map((x) => x.id))); } catch {}
  if (!list.length) list = [{ id: 0, title: "Джарвис", text: "Есть новости. Открой приложение." }];
  for (const x of list.slice(-3)) await self.registration.showNotification(x.title, { body: x.text, tag: String(x.id), icon: "icon-192.png", badge: "icon-192.png", data: x.type === "Выложить" ? "post" : x.type === "План" ? "day" : "feed" });
})()));
self.addEventListener("notificationclick", (e) => { e.notification.close(); e.waitUntil((async () => {
  const tab = e.notification.data || "day", w = (await clients.matchAll({ type: "window", includeUncontrolled: true }))[0];
  if (w) { await w.focus(); w.postMessage({ tab }); } else { const a = await kv.get("access"); await clients.openWindow("./?tab=" + tab + (a ? `#${a.id}.${a.key}` : "")); } })()); });
