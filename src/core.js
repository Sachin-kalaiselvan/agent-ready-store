// shared bits: storage, claude calls, routing, little ui helpers
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const uid = (p = "x") => p + "_" + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const inr = n => "₹" + Number(n || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 });
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const parseDay = s => { const [y, m, d] = String(s).split("-").map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parseDay(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a)) / 864e5);
const fmtDay = s => s ? parseDay(s).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "";
const ago = t => { const s = (Date.now() - t) / 1000; return s < 60 ? "just now" : s < 3600 ? Math.floor(s / 60) + " min ago" : s < 86400 ? Math.floor(s / 3600) + " h ago" : Math.floor(s / 86400) + " d ago"; };
const clone = o => JSON.parse(JSON.stringify(o));

function toast(msg) {
  let t = $("#toast");
  if (!t) { t = document.createElement("div"); t.id = "toast"; document.body.append(t); }
  t.textContent = msg; t.classList.remove("on"); void t.offsetWidth; t.classList.add("on");
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("on"), 2600);
}

// modal that replaces confirm/prompt (both are blocked in the frame)
function ask(title, body = "", { ok = "OK", cancel = "Cancel", danger = false, input = null, area = false } = {}) {
  return new Promise(res => {
    const w = document.createElement("div");
    w.className = "modal";
    w.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><h3>${esc(title)}</h3>${body ? `<p>${esc(body)}</p>` : ""}
      ${input !== null ? (area ? `<textarea class="field" rows="8">${esc(input)}</textarea>` : `<input class="field" value="${esc(input)}">`) : ""}
      <div class="row end"><button class="btn ghost" data-a="0">${esc(cancel)}</button><button class="btn ${danger ? "danger" : "primary"}" data-a="1">${esc(ok)}</button></div></div>`;
    document.body.append(w);
    requestAnimationFrame(() => w.classList.add("on"));
    const f = $("input, textarea", w); (f || $("[data-a='1']", w)).focus();
    const done = v => { w.classList.remove("on"); setTimeout(() => w.remove(), 250); res(v); };
    w.addEventListener("click", e => { const a = e.target.closest("[data-a]"); if (a) done(a.dataset.a === "1" ? (f ? f.value : true) : (f ? null : false)); else if (e.target === w) done(f ? null : false); });
    w.addEventListener("keydown", e => { if (e.key === "Escape") done(f ? null : false); if (e.key === "Enter" && f && !area) done(f.value); });
  });
}

// storage. hosted on claude: your own private docs in the artifact db. anywhere else: this browser only
const Store = (() => {
  let items = {}, col = null, status = "local", first = true;
  const subs = [], chains = {};
  try { items = JSON.parse(localStorage.getItem(APP_KEY) || "{}"); } catch { items = {}; }
  const emit = () => subs.forEach(f => { try { f(); } catch (e) { console.error(e); } });
  const keep = () => { try { localStorage.setItem(APP_KEY, JSON.stringify(items)); } catch { } };
  const write = (id, v) => {
    if (!col) return;
    chains[id] = (chains[id] || Promise.resolve()).then(() => v === null ? col.doc(id).delete() : col.doc(id).set(v)).catch(e => {
      console.warn(e);
      if (e && e.code === "quota_exceeded") toast("Storage is full. Delete a few old items and try again.");
      else if (e && e.code === "invalid_argument") toast("Couldn't save that one. It may be too big.");
    });
  };
  async function boot() {
    if (!window.claude || !window.claude.use) { emit(); return; }
    try {
      const [db, user] = await Promise.all([claude.use("db"), claude.use("user")]);
      const shared = typeof APP_SHARED !== "undefined" ? APP_SHARED : null;
      const id = user ? await user.id() : null;
      if (!db || (!id && !shared)) { emit(); return; }
      col = shared ? db.collection(shared) : db.collection("data/users/" + id);
      status = "syncing"; emit();
      const t = setTimeout(() => { if (status === "syncing") { status = "offline"; emit(); } }, 10000);
      col.onSnapshot(s => {
        if (s.metadata.fromCache) { if (!s.empty) { items = Object.fromEntries(s.docs.map(d => [d.id, clone(d.data())])); emit(); } return; }
        clearTimeout(t);
        if (first && s.empty && Object.keys(items).length) Object.entries(items).forEach(([k, v]) => write(k, v));
        else items = Object.fromEntries(s.docs.map(d => [d.id, clone(d.data())]));
        first = false; status = "cloud"; keep(); emit();
      }, () => { clearTimeout(t); status = "offline"; emit(); });
    } catch (e) { console.warn(e); emit(); }
  }
  return {
    boot, on: f => subs.push(f),
    get status() { return status; },
    all: kind => Object.entries(items).filter(([, v]) => v && v.kind === kind).map(([k, v]) => ({ ...clone(v), id: k })),
    get: id => items[id] ? { ...clone(items[id]), id } : null,
    put(id, v) { const o = clone(v); delete o.id; o.updated = Date.now(); items[id] = o; keep(); emit(); write(id, o); return id; },
    del(id) { delete items[id]; keep(); emit(); write(id, null); },
  };
})();

// claude, for the ai bits
const AI = {
  s: undefined,
  async get() { if (this.s === undefined) this.s = (window.claude && window.claude.use) ? await claude.use("sample").catch(() => null) : null; return this.s; },
  async json(prompt, opts = {}) {
    const s = await this.get();
    if (!s) throw { code: "no_ai", message: "The AI parts run when this app is opened on Claude." };
    return s.json(prompt, opts);
  },
  async text(prompt, opts = {}) {
    const s = await this.get();
    if (!s) throw { code: "no_ai", message: "The AI parts run when this app is opened on Claude." };
    return (await s(prompt, opts)).text;
  },
  err(e) { return e && e.code === "rate_limited" ? "Too many requests right now, give it a minute." : e && e.code === "not_granted" ? "AI is turned off for this page." : (e && e.message) || "Something went wrong."; },
};

async function saveFile(filename, data) {
  const d = (window.claude && window.claude.use) ? await claude.use("downloads").catch(() => null) : null;
  if (d) { try { await d.save({ filename, data }); return true; } catch (e) { if (e && e.code === "declined") return false; } }
  try { await navigator.clipboard.writeText(typeof data === "string" ? data : await data.text()); toast("Download isn't available here, copied it instead"); return true; } catch { toast("Couldn't save the file"); return false; }
}

async function copy(text, msg = "Copied") {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast("Copy failed, select the text and copy it"); }
}

// image file -> small jpeg data url + blob (keeps docs under the size cap)
function shrink(file, max = 900, q = 0.72) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const url = c.toDataURL("image/jpeg", q);
      c.toBlob(b => res({ url, blob: b, w: c.width, h: c.height }), "image/jpeg", q);
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => rej(new Error("That file isn't an image I can read"));
    img.src = URL.createObjectURL(file);
  });
}
const dataUrlBlob = u => fetch(u).then(r => r.blob());

// routing on plain #names, with a slide between views
const Router = {
  views: {}, cur: null, param: null, start: "home",
  add(name, fn) { this.views[name] = fn; },
  go(name, param = null) {
    this.param = param;
    if (location.hash !== "#" + name) history.replaceState(null, "", "#" + name);
    this.show(name);
  },
  order() { const o = []; $$("[data-go]").forEach(a => { if (!o.includes(a.dataset.go)) o.push(a.dataset.go); }); return o; },
  show(name, quiet) {
    if (!this.views[name]) name = this.start;
    const main = $("#view");
    const prev = this.cur, pp = this.lastP;
    this.cur = name; this.lastP = this.param;
    document.body.dataset.view = name;
    $$("[data-go]").forEach(a => a.classList.toggle("on", a.dataset.go === name || (a.dataset.also || "").split(" ").includes(name)));
    // same view again (tab tapped twice, data refresh) just re-renders, no replayed animation
    const anim = !quiet && (prev !== name || pp !== this.param);
    if (anim) {
      const o = this.order(), i = o.indexOf(name), j = o.indexOf(prev);
      main.style.setProperty("--d", j < 0 || i >= j ? 1 : -1);
      main.classList.remove("enter"); void main.offsetWidth;
    }
    main.innerHTML = this.views[name](this.param) || "";
    if (anim) {
      main.classList.add("enter");
      if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const page = main.firstElementChild, kids = page ? [...page.children].slice(0, 8) : [];
        kids.forEach((k, n) => { if (n && getComputedStyle(k).animationName === "none") { k.classList.add("rise"); k.style.animationDelay = n * 55 + "ms"; } });
      }
      window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
    }
    if (this.after[name]) this.after[name](this.param);
  },
  after: {},
  refresh() {
    const a = document.activeElement;
    if (a && $("#view").contains(a) && a.matches("input, textarea, select")) { this.dirty = true; return; }
    if (this.cur) { const y = window.scrollY; this.show(this.cur, true); window.scrollTo(0, y); }
  },
  init(start) {
    this.start = start;
    addEventListener("hashchange", () => this.show(location.hash.slice(1)));
    document.addEventListener("focusout", () => setTimeout(() => { if (this.dirty && !$("#view").contains(document.activeElement)) { this.dirty = false; this.refresh(); } }, 50));
    document.addEventListener("click", e => { const a = e.target.closest("[data-go]"); if (a) { e.preventDefault(); this.go(a.dataset.go, a.dataset.p || null); } });
    this.show(location.hash.slice(1) || start);
  },
};

// sample data so a first visit isn't a wall of zeros. apps set window.SAMPLE = () => [[id, record], ...]
const Sample = {
  has: () => Object.keys(JSON.parse(localStorage.getItem(APP_KEY) || "{}")).some(k => k.includes("sx_")),
  empty() { try { return !Object.keys(JSON.parse(localStorage.getItem(APP_KEY) || "{}")).some(k => !k.includes("sx_") && k !== "me"); } catch { return true; } },
  load() { if (!window.SAMPLE) return; window.SAMPLE().forEach(([id, v]) => Store.put(id.includes("sx_") ? id : "sx_" + id, v)); toast("Sample data loaded. Hit Clear sample whenever you want it gone."); Router.show(Router.cur, true); Router.show(Router.start); },
  async clear() { if (!await ask("Clear the sample data?", "Anything you added yourself stays.", { ok: "Clear" })) return; Object.keys(JSON.parse(localStorage.getItem(APP_KEY) || "{}")).filter(k => k.includes("sx_")).forEach(k => Store.del(k)); toast("Sample data cleared"); },
  pill() {
    if (!window.SAMPLE) return;
    let b = $("#sxpill");
    const host = $("header") || document.body;
    if (!b) { b = document.createElement("button"); b.id = "sxpill"; b.type = "button"; b.onclick = () => this.has() ? this.clear() : this.load(); const ref = host === document.body ? null : $("#sync", host); ref ? ref.parentNode.insertBefore(b, ref) : host.append(b); }
    const show = this.has() || this.empty();
    b.hidden = !show; b.textContent = this.has() ? "Clear sample" : innerWidth < 600 ? "Sample data" : "Try with sample data"; b.dataset.on = this.has() ? "1" : "";
  },
};
Store.on(() => Sample.pill());
addEventListener("DOMContentLoaded", () => Sample.pill());

function syncBadge() {
  const b = $("#sync");
  if (!b) return;
  const s = Store.status;
  b.dataset.s = s;
  b.textContent = { cloud: "Saved to your account", syncing: "Connecting", offline: "Offline, saving on this device", local: "Saving on this device" }[s];
}
Store.on(syncBadge);
