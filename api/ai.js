// tiny ai proxy for the demo. key stays on the server.
// uses groq (free key from console.groq.com) when GROQ_API_KEY is set, otherwise anthropic.
// the app always talks anthropic-shaped messages, groq replies get turned back into that shape here
// limits are per warm instance so they're rough, but enough to stop someone burning the key
const hits = new Map();
let day = "", total = 0;

const PER_IP = +(process.env.AI_PER_IP || 60);
const PER_DAY = +(process.env.AI_PER_DAY || 1000);
const GROQ = !!process.env.GROQ_API_KEY;
const MODELS = GROQ
  ? { default: process.env.GROQ_MODEL || "openai/gpt-oss-120b", complex: process.env.GROQ_MODEL_BIG || process.env.GROQ_MODEL || "openai/gpt-oss-120b" }
  : { default: process.env.AI_MODEL || "claude-haiku-5-5", complex: process.env.AI_MODEL_BIG || "claude-sonnet-5-5" };
const VISION = process.env.GROQ_MODEL_VISION || "qwen/qwen3.8-27b";

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!GROQ && !process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: "AI isn't switched on for this demo." });

  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; total = 0; hits.clear(); }
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  const n = (hits.get(ip) || 0) + 1;
  if (n > PER_IP || total >= PER_DAY) return res.status(429).json({ error: "Demo limit hit for today, try again tomorrow." });
  hits.set(ip, n); total++;

  let { system, messages, tools = [], tier = "default", json = false } = req.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 40) return res.status(400).json({ error: "bad request" });
  if (json) system = (system ? system + "\n\n" : "") + "Reply with valid JSON only. No prose, no code fences.";
  tools = tools.slice(0, 8);

  try {
    const out = GROQ ? await groq(system, messages, tools, tier, json) : await anthropic(system, messages, tools, tier);
    if (out.err) return res.status(out.err === 429 ? 429 : 502).json({ error: out.err === 429 ? "Too many requests right now, give it a minute." : "AI call failed." });
    res.status(200).json(out);
  } catch {
    res.status(502).json({ error: "AI call failed." });
  }
}

async function anthropic(system, messages, tools, tier) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELS[tier] || MODELS.default, max_tokens: 2048, system, messages, ...(tools.length ? { tools } : {}) }),
  });
  const d = await r.json();
  if (!r.ok) return { err: r.status };
  const content = d.content || [];
  return { text: content.filter(c => c.type === "text").map(c => c.text).join(""), content, stop: d.stop_reason };
}

// anthropic messages -> openai-style messages for groq
export function toOpenAI(system, messages) {
  const out = system ? [{ role: "system", content: system }] : [];
  let pics = false;
  for (const m of messages) {
    if (typeof m.content === "string") { out.push({ role: m.role, content: m.content }); continue; }
    const blocks = m.content || [];
    if (m.role === "assistant") {
      const text = blocks.filter(b => b.type === "text").map(b => b.text).join("");
      const calls = blocks.filter(b => b.type === "tool_use")
        .map(b => ({ id: b.id, type: "function", function: { name: b.name, arguments: JSON.stringify(b.input || {}) } }));
      out.push({ role: "assistant", content: text || null, ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    for (const b of blocks.filter(b => b.type === "tool_result"))
      out.push({ role: "tool", tool_call_id: b.tool_use_id, content: typeof b.content === "string" ? b.content : JSON.stringify(b.content) });
    const parts = [];
    for (const b of blocks) {
      if (b.type === "text") parts.push({ type: "text", text: b.text });
      else if (b.type === "image" && b.source) { pics = true; parts.push({ type: "image_url", image_url: { url: `data:${b.source.media_type};base64,${b.source.data}` } }); }
    }
    if (parts.length) out.push({ role: "user", content: pics ? parts : parts.map(p => p.text).join("\n") });
  }
  return { msgs: out, pics };
}

// groq reply -> anthropic-shaped { text, content, stop }
export function fromOpenAI(msg, finish) {
  const content = [];
  if (msg.content) content.push({ type: "text", text: msg.content });
  for (const c of msg.tool_calls || []) {
    let input = {};
    try { input = JSON.parse(c.function.arguments || "{}"); } catch { }
    content.push({ type: "tool_use", id: c.id, name: c.function.name, input });
  }
  const stop = (msg.tool_calls || []).length || finish === "tool_calls" ? "tool_use" : "end_turn";
  return { text: msg.content || "", content, stop };
}

async function groq(system, messages, tools, tier, json) {
  const { msgs, pics } = toOpenAI(system, messages);
  const body = {
    model: pics ? VISION : (MODELS[tier] || MODELS.default),
    messages: msgs, max_completion_tokens: 2048, temperature: 0.4,
  };
  if (tools.length) body.tools = tools.map(t => ({ type: "function", function: { name: t.name, description: t.description || "", parameters: t.input_schema || { type: "object", properties: {} } } }));
  else if (json) body.response_format = { type: "json_object" };
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${process.env.GROQ_API_KEY}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const d = await r.json();
  if (!r.ok) return { err: r.status };
  const ch = (d.choices || [])[0] || {};
  return fromOpenAI(ch.message || {}, ch.finish_reason);
}

export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };
