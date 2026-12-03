// tiny proxy to anthropic for the demo. key stays on the server.
// limits are per warm instance so they're rough, but enough to stop someone burning the key
const hits = new Map();
let day = "", total = 0;

const PER_IP = +(process.env.AI_PER_IP || 60);
const PER_DAY = +(process.env.AI_PER_DAY || 1000);
const MODELS = {
  default: process.env.AI_MODEL || "claude-haiku-5-5",
  complex: process.env.AI_MODEL_BIG || "claude-sonnet-5-5",
};

export default async function handler(req, res) {
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: "AI isn't switched on for this demo." });

  const today = new Date().toISOString().slice(0, 10);
  if (today !== day) { day = today; total = 0; hits.clear(); }
  const ip = (req.headers["x-forwarded-for"] || "").split(",")[0].trim() || "x";
  const n = (hits.get(ip) || 0) + 1;
  if (n > PER_IP || total >= PER_DAY) return res.status(429).json({ error: "Demo limit hit for today, try again tomorrow." });
  hits.set(ip, n); total++;

  let { system, messages, tools = [], tier = "default", json = false } = req.body || {};
  if (!Array.isArray(messages) || !messages.length || messages.length > 40) return res.status(400).json({ error: "bad request" });
  if (json) system = (system ? system + "\n\n" : "") + "Reply with valid JSON only. No prose, no code fences.";

  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "x-api-key": process.env.ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
      body: JSON.stringify({ model: MODELS[tier] || MODELS.default, max_tokens: 2048, system, messages, ...(tools.length ? { tools: tools.slice(0, 8) } : {}) }),
    });
    const d = await r.json();
    if (!r.ok) return res.status(r.status === 429 ? 429 : 502).json({ error: r.status === 429 ? "Too many requests right now, give it a minute." : "AI call failed." });
    const content = d.content || [];
    res.status(200).json({ text: content.filter(c => c.type === "text").map(c => c.text).join(""), content, stop: d.stop_reason });
  } catch {
    res.status(502).json({ error: "AI call failed." });
  }
}

export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };
