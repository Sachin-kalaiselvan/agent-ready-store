// stand-in for the claude.ai runtime when the app runs on its own (vercel etc)
// storage falls back to localStorage in core.js, ai goes through /api/ai
if (!window.claude) (() => {
  const API = window.AI_URL || "/api/ai";
  const b64 = b => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(b); });

  async function post(body, signal) {
    const r = await fetch(API, { method: "POST", headers: { "content-type": "application/json" }, signal, body: JSON.stringify(body) })
      .catch(e => { if (e && e.name === "AbortError") throw e; throw { code: "network", message: "Couldn't reach the AI. Check your connection." }; });
    const d = await r.json().catch(() => ({}));
    if (r.status === 429) throw { code: "rate_limited", message: d.error || "Demo limit hit for today, try again tomorrow." };
    if (!r.ok) throw { code: "error", message: d.error || "The AI isn't set up on this deploy." };
    return d;
  }

  // prompt can be a string, a messages array, or { system, messages }
  async function call(prompt, opts = {}, json = false) {
    let system, messages;
    if (typeof prompt === "string") messages = [{ role: "user", content: prompt }];
    else if (Array.isArray(prompt)) messages = prompt.map(m => ({ ...m }));
    else { system = prompt.system; messages = (prompt.messages || []).map(m => ({ ...m })); }

    if (opts.images && opts.images.length) {
      const last = messages[messages.length - 1], pics = [];
      for (const b of opts.images.slice(0, 6)) {
        const u = typeof b === "string" ? b : await b64(b), [head, data] = u.split(",");
        pics.push({ type: "image", source: { type: "base64", media_type: (head.match(/data:(.*?);/) || [])[1] || "image/jpeg", data } });
      }
      last.content = [...pics, { type: "text", text: String(last.content) }];
    }

    const tools = (opts.tools || []).map(t => ({ name: t.name, description: t.description, input_schema: t.inputSchema || { type: "object", properties: {} } }));
    let text = "";
    for (let turn = 0; turn < 8; turn++) {
      const d = await post({ system, messages, tools, tier: opts.modelTier || "default", json }, opts.signal);
      text = d.text || "";
      if (opts.onText && text) opts.onText({ text });
      if (d.stop !== "tool_use" || !tools.length) return text;
      messages.push({ role: "assistant", content: d.content });
      const out = [];
      for (const b of d.content.filter(c => c.type === "tool_use")) {
        const t = opts.tools.find(x => x.name === b.name);
        try { const v = await t.execute(b.input || {}); out.push({ type: "tool_result", tool_use_id: b.id, content: JSON.stringify(v ?? "ok") }); }
        catch (e) { out.push({ type: "tool_result", tool_use_id: b.id, content: String((e && e.message) || e), is_error: true }); }
      }
      messages.push({ role: "user", content: out });
    }
    return text;
  }
  function parse(t) {
    t = t.replace(/^```(json)?|```$/gm, "").trim();
    try { return JSON.parse(t); } catch { }
    const a = t.search(/[\[{]/), z = Math.max(t.lastIndexOf("}"), t.lastIndexOf("]"));
    if (a < 0 || z < a) throw { code: "bad_json", message: "Got a weird answer back, try again." };
    return JSON.parse(t.slice(a, z + 1));
  }
  const sample = async (p, o) => ({ text: await call(p, o) });
  sample.json = async (p, o) => parse(await call(p, o, true));

  // browser speech apis, good enough in chrome/edge/safari
  function dictation() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    let rec = null, fp = () => { }, ff = () => { }, fs = () => { };
    return {
      onPartial: f => fp = f, onFinal: f => ff = f, onState: f => fs = f,
      async start(o = {}) {
        rec = new SR(); rec.interimResults = true; rec.continuous = true; rec.lang = o.language || navigator.language || "en-IN";
        rec.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) { const t = e.results[i][0].transcript; e.results[i].isFinal ? ff({ text: t.trim() }) : fp({ text: t }); } };
        rec.onstart = () => fs({ state: "listening" });
        rec.onend = () => fs({ state: "idle" });
        rec.onerror = e => { if (e.error === "not-allowed") fs({ state: "idle" }); };
        rec.start();
      },
      async stop() { if (rec) rec.stop(); },
    };
  }
  function tts() {
    if (!window.speechSynthesis) return null;
    return {
      speak(text, o = {}) {
        return new Promise(ok => {
          speechSynthesis.cancel();
          const u = new SpeechSynthesisUtterance(text);
          if (o.language) u.lang = o.language;
          u.rate = o.rate || 1; u.onend = ok; u.onerror = ok;
          speechSynthesis.speak(u);
        });
      },
      async stop() { speechSynthesis.cancel(); },
    };
  }
  const downloads = {
    async save({ filename, data }) {
      const blob = data instanceof Blob ? data : new Blob([data], { type: "text/plain" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    },
  };
  const caps = { sample, dictation: dictation(), tts: tts(), downloads, db: null, user: null };
  window.claude = { use: async k => caps[k] ?? null };
})();
