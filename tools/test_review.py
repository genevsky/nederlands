#!/usr/bin/env python3
"""Daily review batches: "Do 10 more" asks the number it promises, then each miss one more time at the end (stars add none); the counter
("3 done · 7 left") is right at every step; with nothing due, 10 cards ahead are offered; skipped audio leaves the count.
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
    asked = done = skipped = missed = 0
    while pg.locator("#run .item").count():
        d, l, r = nums(pg)
        again = pg.locator("#run .again").count()
        assert d == done and d + l + skipped == k, (d, l, r, done, k, skipped)
        assert not again or l == 0, "repeats come after all the new questions"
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
        asked += 1; done += not again; missed += wrong and not again
        assert nums(pg)[0] == done, "counter must move as soon as the question is answered"
        if star and pg.locator(".fbx .chip.star").count():
            pg.click(".fbx .chip.star"); assert "this batch" not in pg.inner_text(".fbx .chip.star")
        if shot and asked == 3: pg.screenshot(path=shot)
        pg.click("#act button")
    assert asked == done + missed, (asked, done, missed)
    return asked, skipped, missed

errs = []
with sync_playwright() as p:
    br = p.chromium.launch()
    for name in WANT:
        w, h = VPS[name]
        pg = br.new_page(viewport={"width": w, "height": h})
        pg.set_default_timeout(8000)
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL)
        today = pg.evaluate("(()=>{const d=new Date();return Math.round(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/864e5)})()")
        srs = {f"proef{i}": {"nl": f"proef{i}", "en": f"test {i}", "ex": f"Dit is proef{i}.", "cz": f"proef{i}", "b": 1, "due": today - 100 + i,
                             "n": 0, "w": 0, "mod": "m01", "ts": now} for i in range(66)}
        for i in (41, 43): srs[f"proef{i}"].update(b=5, cz="", au="audio/x.m4a")   # two listening cards for the second batch
        mods = {"m01": {"step": 8, "done": now - 9 * 864e5, "ts": now}}
        pg.evaluate("s=>{localStorage.clear();localStorage.setItem('nl:state',JSON.stringify(s))}", {"mods": mods, "srs": srs})
        pg.goto(URL + "#/review"); pg.reload(); pg.wait_for_selector("#run .item")
        first, _, ms = batch(pg, 40, lambda n: n % 8 == 3)
        assert ms and first == 40 + ms
        seen = [first]; k = 40
        for j in range(8):
            lbl = pg.inner_text("#act button"); m = re.search(r"(?:Do|Practise) (\d+) more", lbl)
            assert m, lbl
            k = int(m.group(1)); pg.click("#act button"); pg.wait_for_selector("#run .item")
            shot = next((a for a in sys.argv if a.startswith("/") and j == 1), None)
            asked, sk, ms = batch(pg, k, lambda n: True, star=j != 1, skip=j == 0, shot=shot and f"{shot}/review-{name}.png")
            assert ms == k - sk and asked == 2 * ms, f"{lbl}: asked {asked}, skipped {sk}, missed {ms}"
            seen.append((lbl, asked, sk))
            if "ahead" in lbl: break
        assert "ahead" in lbl, "never reached the ahead-of-schedule batch"
        assert any(x[2] for x in seen[1:]), "no audio question was skipped"
        pg.evaluate("localStorage.removeItem('nl:seen')"); pg.reload(); pg.wait_for_selector("#act button")
        assert pg.inner_text("#act button").startswith("Practise 10 cards ahead"), pg.inner_text("#act button")
        # "Skip all audio today": held audio cards are never promised, and come back when audio is turned on
        srs = {k: dict(v, due=today) for k, v in list(srs.items())[:8]}
        for i, v in enumerate(srs.values()):
            if i < 3: v.update(b=5, cz="", au="audio/x.m4a", due=today - 5)
        pg.goto(URL + "#/words")
        pg.evaluate("s=>{localStorage.clear();localStorage.setItem('nl:state',JSON.stringify(s))}", {"srs": srs, "vb": {"_def": {"d": today, "ts": now}}})
        pg.goto("about:blank"); pg.goto(URL + "#/review"); pg.wait_for_selector("[data-skipall]"); pg.click("[data-skipall]")
        asked = 0
        while pg.locator("#run .item").count():
            pg.fill(".ans .inp", pg.evaluate("window.__curItem.a[0]")); pg.click("#act button"); pg.click("#act button"); asked += 1
        assert asked == 5, asked
        t = pg.inner_text("#run"); b = pg.inner_text("#act button")
        assert "3 audio questions" in t and "still due" not in t + b, (t, b)
        pg.goto(URL + "#/"); pg.wait_for_selector(".card.rev"); t = pg.inner_text(".card.rev >> nth=0"); assert "3 audio" in t and t.strip().endswith("0"), t
        pg.goto(URL + "#/review"); pg.wait_for_selector("#auon"); assert "3 audio" in pg.inner_text("#noau")
        pg.click("#auon"); pg.wait_for_selector("#run .item"); assert nums(pg)[1] == 3, nums(pg)
        ov = pg.evaluate("document.documentElement.scrollWidth - innerWidth"); assert ov <= 0, ov
        print(name, seen); pg.close()
    # day labels are right on both sides of Greenwich
    for tz in ("America/New_York", "Europe/Amsterdam", "Pacific/Auckland"):
        cx = br.new_context(timezone_id=tz); pg = cx.new_page(); pg.set_default_timeout(8000); pg.goto(URL + "#/activity")
        pg.wait_for_selector(".cal .cd.now"); lab = pg.get_attribute(".cal .cd.now", "data-lab"); d = pg.evaluate("new Date().getDate()")
        assert lab.split()[1] == str(d) and pg.inner_text(".cal .cd.now") == str(d), (tz, lab, d)
        cx.close()
    br.close()
assert not errs, errs
print("ALL OK")
