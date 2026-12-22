#!/usr/bin/env python3
"""Daily review batches: "Do 10 more" asks exactly the number it promises, also after misses and stars; the counter
("3 done · 7 left") is right at every step; the first batch still repeats misses; skipped audio leaves the count.
Usage: ~/.venvs/studie/bin/python -I tools/test_review.py [http://localhost:8765] [phone|desktop]"""
import re, sys, time
from playwright.sync_api import sync_playwright
URL = next((a for a in sys.argv[1:] if a.startswith("http")), "http://localhost:8765").rstrip("/") + "/"
VPS = {"phone": (390, 844), "desktop": (1280, 900)}
WANT = [a for a in sys.argv[1:] if a in VPS] or list(VPS)
now = int(time.time() * 1000)

def nums(pg):
    m = re.match(r"(\d+) done · (\d+) left(?: · (\d+) to try again)?$", pg.inner_text(".icnt"))
    assert m, pg.inner_text(".icnt")
    return tuple(int(x or 0) for x in m.groups())

def batch(pg, k, miss, star=False, skip=False, shot=None):
    """answer one batch of k cards; returns the number of questions asked (skipped audio not included)"""
    asked = done = skipped = 0
    while pg.locator("#run .item").count():
        d, l, r = nums(pg)
        again = pg.locator("#run .again").count()
        assert d == done and d + l + skipped == k, (d, l, r, done, k, skipped)
        if skip and pg.locator("[data-skip]").count():
            skipped += 1; pg.click("[data-skip]"); continue
        it = pg.evaluate("window.__curItem"); wrong = miss(asked)
        if it["t"] in ("mc", "tf"):
            c = it["a"] if it["t"] == "mc" else (0 if it["a"] else 1)
            pg.click(f'.opt[data-k="{(c + 1) % (len(it["o"]) if it["t"] == "mc" else 2) if wrong else c}"]')
        elif it["t"] == "order":
            for _ in range(pg.locator(".pool .tok").count()): pg.locator(".pool .tok:visible:not([disabled])").first.click()
            pg.click("#act button")
        else:
            pg.fill(".ans .inp", "xyz fout" if wrong else it["a"][0]); pg.click("#act button")
        pg.wait_for_selector(".fbx")
        asked += 1; done += not again
        assert nums(pg)[0] == done, "counter must move as soon as the question is answered"
        if star and pg.locator(".fbx .chip.star").count():
            pg.click(".fbx .chip.star"); assert "this batch" not in pg.inner_text(".fbx .chip.star")
        if shot and asked == 3: pg.screenshot(path=shot)
        pg.click("#act button")
    return asked, skipped

errs = []
with sync_playwright() as p:
    br = p.chromium.launch()
    for name in WANT:
        w, h = VPS[name]
        pg = br.new_page(viewport={"width": w, "height": h})
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL)
        today = pg.evaluate("(()=>{const d=new Date();return Math.round(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5)})()")
        srs = {f"proef{i}": {"nl": f"proef{i}", "en": f"test {i}", "ex": f"Dit is proef{i}.", "cz": f"proef{i}", "b": 1, "due": today - 100 + i,
                             "n": 0, "w": 0, "mod": "m01", "ts": now} for i in range(66)}
        for i in (41, 43): srs[f"proef{i}"].update(b=5, cz="", au="audio/x.m4a")   # two listening cards for the second batch
        mods = {"m01": {"step": 8, "done": now - 9 * 864e5, "ts": now}}
        pg.evaluate("s=>{localStorage.clear();localStorage.setItem('nl:state',JSON.stringify(s))}", {"mods": mods, "srs": srs})
        pg.goto(URL + "#/review"); pg.reload(); pg.wait_for_selector("#run .item")
        first, _ = batch(pg, 40, lambda n: n % 8 == 3)
        assert first > 40, "the first batch should still repeat misses"
        seen = [first]; k = 40
        for j in range(8):
            lbl = pg.inner_text("#act button"); m = re.search(r"(?:Do|Practise) (\d+) more", lbl)
            assert m, lbl
            k = int(m.group(1)); pg.click("#act button"); pg.wait_for_selector("#run .item")
            shot = next((a for a in sys.argv if a.startswith("/") and j == 1), None)
            asked, sk = batch(pg, k, lambda n: True, star=j != 1, skip=j == 0, shot=shot and f"{shot}/review-{name}.png")
            assert asked + sk == k, f"{lbl}: asked {asked} + skipped {sk}"
            seen.append((lbl, asked, sk))
            if "ahead" in lbl: break
        assert "ahead" in lbl, "never reached the ahead-of-schedule batch"
        assert any(x[2] for x in seen[1:]), "no audio question was skipped"
        ov = pg.evaluate("document.documentElement.scrollWidth - innerWidth"); assert ov <= 0, ov
        print(name, seen); pg.close()
    br.close()
assert not errs, errs
print("ALL OK")
