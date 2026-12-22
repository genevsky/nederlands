#!/usr/bin/env python3
"""Click-test: runs a module start to finish in Chromium (phone + desktop), with some deliberate mistakes,
then checks the error bank, the daily review, progress page and console errors.
Usage: ~/.venvs/studie/bin/python -I tools/test_site.py [m01] [--url http://localhost:8765]"""
import json, sys, re
from playwright.sync_api import sync_playwright

mid = next((a for a in sys.argv[1:] if re.fullmatch(r"[ml]\d\d", a)), "m01")
url = sys.argv[sys.argv.index("--url") + 1] if "--url" in sys.argv else "http://localhost:8765"
WRONG_EVERY = 4  # answer every 4th question wrong

def answer(page, n):
    it = page.evaluate("window.__curItem")
    t = it["t"]
    wrong = n % WRONG_EVERY == 3
    if t in ("mc", "tf"):
        correct = it["a"] if t == "mc" else (0 if it["a"] else 1)
        k = correct if not wrong else (correct + 1) % (len(it["o"]) if t == "mc" else 2)
        page.click(f'.opt[data-k="{k}"]')
    elif t in ("type", "dict"):
        sel = ".ans .inp"
        page.fill(sel, "xyz fout" if wrong else it["a"][0])
        page.click("#act button")
    elif t == "order":
        target = re.sub(r"[.?!]$", "", it["a"][0]).split(" ")
        if not it.get("keepCap"): target[0] = target[0].lower()
        if wrong: target = list(reversed(target))
        for w in target:
            page.locator(".pool .tok", has_text=re.compile("^" + re.escape(w) + "$")).first.click()
        page.click("#act button")
    elif t == "card":
        pass
    page.wait_for_selector(".fbx", timeout=3000)
    page.click("#act button")  # Continue
    return wrong

def run_items(page, budget=80):
    n = 0
    while n < budget:
        page.wait_for_timeout(60)
        if not page.locator("#run .item, #run2 .item, .chk .item").count():
            return n
        answer(page, n); n += 1
    raise RuntimeError("item loop did not end")

def act(page, label_part=None):
    b = page.locator("#act button")
    if label_part: assert label_part in b.inner_text(), (b.inner_text(), label_part)
    b.click(); page.wait_for_timeout(150)

def main():
    errors = []
    with sync_playwright() as p:
        br = p.chromium.launch()
        for name, vp in (("phone", {"width": 390, "height": 844}), ("desktop", {"width": 1280, "height": 900})):
            ctx = br.new_context(viewport=vp, is_mobile=name == "phone", has_touch=name == "phone")
            page = ctx.new_page()
            page.on("pageerror", lambda e: (errors.append(f"{name}: {e}"), print("PAGEERROR", e)))
            page.on("console", lambda m: m.type == "error" and errors.append(f"{name} console: {m.text}"))
            # an overdue card from before (a grammar topic, which the session itself never asks): finishing the session moves it to the next days (session day counts as review)
            page.goto(url + "/#/"); page.wait_for_timeout(200)
            today = page.evaluate("Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/864e5)")
            page.evaluate("""d=>{const s=JSON.parse(localStorage.getItem('nl:state')||'{}');s.gram=s.gram||{};s.gram['zz-test']={b:2,due:d-2,n:2,w:0,ts:1000,seen:[],miss:{}};localStorage.setItem('nl:state',JSON.stringify(s))}""", today)
            page.goto(url + "/#/m/" + mid); page.reload(); page.wait_for_selector("ol.steps")
            if page.locator(".fbcard").count():
                print(name, "feedback items", page.locator(".fbcard .corr").count())
                if page.locator(".mtext .ec").count():  # tapping a mark explains it
                    page.locator(".mtext .ec").first.click()
                    assert page.locator("#ecx").is_visible(), "mark explanation did not open"
                    print(name, "mark explained:", page.locator("#ecx").inner_text().replace("\n", " | ")[:140])
            # walk every step, whatever the order (flow 1, flow 2 or a lesson): answer items, then press the action button
            steps = page.locator("ol.steps li").count(); print(name, "steps", steps)
            total = 0
            for guard in range(80):
                total += run_items(page)
                if page.locator("table.scores").count():
                    break
                label = page.locator("#act button").inner_text(); cur = page.locator("ol.steps li.cur").inner_text() if page.locator("ol.steps li.cur").count() else "?"
                if "--debug" in sys.argv: print("   step", repr(cur), "label", repr(label))
                if page.locator("#wt").count() and "done writing" in label:
                    page.fill("#wt", "Vorige zaterdag was ik vroeg wakker. Ik ging met de trein naar Utrecht, maar de trein had vertraging. Ik moest lang wachten en ik kwam te laat. Daarna werkte ik thuis.")
                act(page)
            else:
                raise RuntimeError("module did not reach the end")
            print(name, "items answered", total)
            st = page.evaluate("JSON.parse(localStorage.getItem('nl:state'))")
            m = st["mods"][mid]
            print(name, "scores", m["sc"], "done", bool(m.get("done")))
            errs = st["errs"]; print(name, "errors banked", len(errs), "words in srs", len(st["srs"]))
            assert m.get("done") and len(errs) > 0 and len(st["srs"]) >= 8 and st["writing"][mid]["words"] > 10
            # horizontal overflow check
            ov = page.evaluate("document.documentElement.scrollWidth - innerWidth")
            assert ov <= 0, f"{name}: horizontal overflow {ov}px"
            page.screenshot(path=f"/tmp/nl-{name}-end.png", full_page=False) if False else None
            # a session's new words are spread over the next 3 days
            spread = sorted({w["due"] for w in st["srs"].values() if w.get("mod") == mid})
            print(name, "new-word due days", spread)
            assert len(spread) >= 2, "new words not spread"
            # ...and marks it as changed, so a sync with another device (newest ts wins, see sync.js) keeps the new date
            ow = st["gram"]["zz-test"]; other = {"due": today - 2, "ts": 1000}
            kept = ow if ow["ts"] > other["ts"] else other
            print(name, "overdue card moved to day +%d, ts changed: %s, after sync: day +%d" % (ow["due"] - today, ow["ts"] > 1000, kept["due"] - today), {k: ow.get(k) for k in ("b", "n", "was")})
            assert ow["due"] > today and kept["due"] > today, "deferred card would lose its new date on sync"
            # time travel 3 days: everything banked is due -> review
            # (go to the review first: the open page saves its state on the way, which would undo the time travel)
            page.goto(url + "/#/review")
            page.evaluate("""(()=>{const s=JSON.parse(localStorage.getItem('nl:state'));Object.values(s.errs).forEach(e=>e.due-=3);Object.values(s.srs).forEach(w=>w.due-=3);Object.values(s.gram||{}).forEach(g=>{g.due-=3;if(g.day)g.day-=3});localStorage.setItem('nl:state',JSON.stringify(s))})()""")
            page.reload()
            try:
                page.wait_for_selector("#run .item", timeout=8000)
            except Exception:
                print("REVIEW PAGE:", page.url, page.locator("#view").inner_text()[:400]); raise
            # batches: 40 cards first, then "Do 10 more" until nothing is due
            batches, n = [], 0
            while True:
                k = int(re.search(r"(\d+) cards?", page.locator("#rvn").inner_text()).group(1))
                assert k <= (40 if not batches else 10), (batches, k)
                r = run_items(page, 200); assert not batches or r <= k, f"extra batch of {k} asked {r}"
                batches.append(k); n += r
                lbl = page.locator("#act button").inner_text()
                if "more" not in lbl or "ahead" in lbl: break  # due cards done; "ahead of schedule" is optional extra practice
                assert len(batches) < 20, "review batches did not end"
                act(page, "more"); page.wait_for_selector("#run .item", timeout=5000)
            assert "overview" in lbl.lower() or "ahead" in lbl, lbl
            print(name, "review batches", batches, "items answered", n)
            page.goto(url + "/#/progress"); page.wait_for_selector(".bars")
            ov = page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert ov <= 0, f"{name}: progress overflow {ov}px"
            page.goto(url + "/#/words"); page.wait_for_selector("ul.bank li")
            page.goto(url + "/#/grammar"); page.wait_for_selector("details.gref")
            ov = page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert ov <= 0, f"{name}: grammar overflow {ov}px"
            page.goto(url + "/#/"); page.wait_for_selector(".card.rev")
            # practice calendar: the tile opens it, today is marked, tapping a day shows its line, no overflow
            page.click("a.stat-link"); page.wait_for_selector(".cal .cd.now")
            page.click(".cal .cd.now"); det = page.locator(".cal .cday").first.inner_text()
            print(name, "calendar months", page.locator(".cal").count(), "| today:", det)
            assert "min" in det or "no practice" in det, det
            ov = page.evaluate("document.documentElement.scrollWidth - innerWidth"); assert ov <= 0, f"{name}: calendar overflow {ov}px"
            ctx.close()
        br.close()
    if errors:
        print("JS ERRORS:\n" + "\n".join(errors)); sys.exit(1)
    print("ALL OK")

main()
