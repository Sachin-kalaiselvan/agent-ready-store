# python3 tests/run.py
# builds, serves the folder, clicks through the main flow on a laptop and a phone size
# /api/ai is faked with the answers in flow.py so no key needed
import asyncio, json, sys, pathlib, subprocess, importlib.util, http.server, threading, functools
from playwright.async_api import async_playwright

T = pathlib.Path(__file__).parent
R = T.parent
subprocess.run([sys.executable, str(R / "build.py")], check=True)
spec = importlib.util.spec_from_file_location("flow", T / "flow.py"); F = importlib.util.module_from_spec(spec); spec.loader.exec_module(F)
(T / "shots").mkdir(exist_ok=True)

def texts(m):
    c = m.get("content")
    if isinstance(c, str): return c
    return " ".join(b.get("text", "") for b in c or [] if isinstance(b, dict))

async def fake_api(route):
    body = json.loads(route.request.post_data or "{}")
    msgs = body.get("messages", [])
    p = (body.get("system") or "") + " " + " ".join(texts(m) for m in msgs)
    v = next((v for k, v in F.FIX if k in p), F.FIX[-1][1] if F.FIX else {})
    last = msgs[-1]["content"] if msgs else ""
    after_tools = isinstance(last, list) and any(b.get("type") == "tool_result" for b in last)
    if isinstance(v, dict) and v.get("__tools") and not after_tools and body.get("tools"):
        content = [{"type": "tool_use", "id": f"t{i}", "name": t["name"], "input": t["input"]} for i, t in enumerate(v["__tools"])]
        return await route.fulfill(json={"text": "", "content": content, "stop": "tool_use"})
    text = v if isinstance(v, str) else (v["__text"] if isinstance(v, dict) and "__text" in v else json.dumps(v))
    await route.fulfill(json={"text": text, "content": [{"type": "text", "text": text}], "stop": "end_turn"})

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

async def main():
    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Quiet, directory=str(R)))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{srv.server_address[1]}/index.html"
    errs = []
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for size, tag in [((1280, 860), "d"), ((390, 844), "m")]:
            pg = await b.new_page(viewport={"width": size[0], "height": size[1]})
            pg.on("pageerror", lambda e, tag=tag: errs.append(f"[{tag}] {e}"))
            pg.on("console", lambda m, tag=tag: m.type == "error" and errs.append(f"[{tag}] {m.text}"))
            await pg.route("**/api/ai", fake_api)
            for pat, path in getattr(F, "ROUTES", {}).items():
                await pg.route(pat, lambda r, *a, path=path: r.fulfill(path=path, content_type="application/javascript"))
            await pg.goto(url); await pg.wait_for_timeout(600)
            await F.run(pg, tag, lambda n, pg=pg, tag=tag: pg.screenshot(path=str(T / "shots" / f"{tag}-{n}.png")))
            await pg.close()
        await b.close()
    print("errors:", errs or "none")
    sys.exit(1 if errs else 0)

asyncio.run(main())
