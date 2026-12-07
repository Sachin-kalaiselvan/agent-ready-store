# Agent Ready

Shows a D2C store how AI shopping agents see it, and fixes the gaps. Score the catalogue, rewrite listings, export feeds and llms.txt, then test it with a simulated shopping agent.

![overview](screenshots/1.png)
![agent](screenshots/2.png)
![catalog](screenshots/3.png)

<img src="screenshots/phone.png" width="300" alt="phone">

## what's in it

- catalogue scored the way an agent reads it
- listing rewrites and product feeds
- test shopper that searches, opens and checks out through tools
- orders and sessions from agent traffic

no framework, no build step to speak of. one html file, plain js. data stays in the browser (localStorage). when it's opened as a claude artifact it uses claude's storage and models instead, same code.

## run it

```bash
python3 build.py          # writes index.html
npx vercel dev            # serves it + the /api/ai function
```

opening `index.html` straight from disk works too, just without the ai bits.

## deploy

push to vercel, then add `GROQ_API_KEY` in the project env (free key from console.groq.com). that's it.
want claude instead? leave groq out and set `ANTHROPIC_API_KEY`.

the ai route has rough limits so a public demo doesn't eat the key:

| env | default | |
|---|---|---|
| `AI_PER_IP` | 60 | calls per visitor per day |
| `AI_PER_DAY` | 1000 | calls total per day |
| `GROQ_MODEL` | openai/gpt-oss-120b | normal calls on groq |
| `GROQ_MODEL_VISION` | qwen/qwen3.8-27b | anything with a photo |
| `AI_MODEL` | claude-haiku-5-5 | normal calls on anthropic |
| `AI_MODEL_BIG` | claude-sonnet-5-5 | the heavier ones on anthropic |

limits live in memory so they reset when the function goes cold. fine for a demo, use kv/redis if it ever goes real.

## tests

```bash
pip install playwright && playwright install chromium
python3 tests/run.py
```

clicks through the main flow on laptop and phone sizes with a fake `/api/ai`, fails on any js error. screenshots land in `tests/shots/`.

## layout

```
src/app.html     the app
src/core.js      router, storage, ai helper, small utils
src/base.css     shared resets
src/shim.js      stands in for claude's runtime when running on its own
api/ai.js        vercel function, talks to anthropic
tests/           playwright run + fixtures
```
