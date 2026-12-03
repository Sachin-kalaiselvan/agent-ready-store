# python3 build.py
# index.html  -> runs on its own (vercel, any static host), ai goes through /api/ai
# dist/claude.html -> paste into a claude artifact, uses claude's storage + ai
import pathlib
R = pathlib.Path(__file__).parent
S = R / "src"

def build(standalone):
    s = (S / "app.html").read_text().replace("/*BASE*/", (S / "base.css").read_text())
    geo = S / "geo.json"
    s = s.replace("/*GEO*/", geo.read_text() if geo.exists() else "")
    if standalone:
        s = s.replace("<script>/*CORE*/</script>", "<script>" + (S / "shim.js").read_text() + "</script>\n<script>/*CORE*/</script>", 1)
    return s.replace("/*CORE*/", (S / "core.js").read_text())

(R / "index.html").write_text(build(True))
(R / "dist").mkdir(exist_ok=True)
(R / "dist" / "claude.html").write_text(build(False))
print("built index.html + dist/claude.html")
