"""Click-test of the verb drill (#/verbs): sentence round, quick forms, verb map, review-deferral rule. Usage: test_drill.py [url]"""
import json, time, sys
from playwright.sync_api import sync_playwright
import sys as _s; URL = (_s.argv[1] if len(_s.argv) > 1 else "http://localhost:8765").rstrip("/") + "/"
import os; SP = os.environ.get("TMPDIR", "/tmp") + "/"
D = int((time.time() - time.timezone + (3600 if time.localtime().tm_isdst else 0)) // 86400)

def seed(yesterday_moved=False):
    mods = {m: {"done": 1765000000000, "ts": 1} for m in ["m01","m02","m03","m04","m05","m06","m07","m08","m09","m10","l01","l02","l03"]}
    if yesterday_moved:
        mods["m10"]["def"] = D - 1
    srs = {f"w{k}": {"nl": f"w{k}", "en": "x", "ex": "x", "b": 2, "due": D, "n": 1, "w": 0, "ts": 5} for k in range(6)}
    errs = {"m10.g.1": {"it": {"t": "type", "q": "**Mijn zoon _____ graag een kerstboom kopen.** (willen, present)", "a": ["wil"]}, "n": 2, "due": D, "res": False, "ts": 5, "sk": "gram", "mod": "m10"},
            "m10.r.2": {"it": {"t": "type", "q": "Op welke datum?", "a": ["2 januari"]}, "n": 1, "due": D, "res": False, "ts": 5, "sk": "read", "mod": "m10"}}
    return {"v": 1, "mods": mods, "srs": srs, "errs": errs, "writing": {}, "days": {}, "gram": {}, "vb": {}, "ts": 5}

SKEY = 'nl:state'
def state(pg):
    return json.loads(pg.evaluate("localStorage.getItem('nl:state')"))

ok = True
def check(c, msg):
    global ok
    print(("OK  " if c else "BAD ") + msg)
    ok = ok and c

with sync_playwright() as p:
    b = p.chromium.launch()
    for name, vp in [("phone", {"width": 390, "height": 844}), ("desktop", {"width": 1200, "height": 900})]:
        for blocked in (False, True):
            pg = b.new_page(viewport=vp)
            errsjs = []
            pg.on("pageerror", lambda e: errsjs.append(str(e)))
            pg.goto(URL)
            pg.evaluate("s=>{localStorage.setItem('nl:state',JSON.stringify(s));localStorage.removeItem('nl:sync')}", seed(blocked))
            pg.goto(URL + "#/")
            pg.reload()
            pg.wait_for_selector("a[href='#/verbs']")
            pg.click("a[href='#/verbs']")
            pg.wait_for_selector(".vmapc")
            info = pg.inner_text(".card")
            check(("stays due today" in info) == blocked, f"{name} blocked={blocked}: review note right")
            nverbs = pg.eval_on_selector_all(".vchip", "x=>x.length")
            locked = pg.eval_on_selector_all(".vchip.lock", "x=>x.length")
            check(nverbs == pg.evaluate("NL_VB.length") and locked > 10, f"{name}: map {nverbs} verbs, {locked} locked")
            check(not pg.is_visible(".vchip"), f"{name}: map starts closed")
            # a round saved earlier today with the old size (10) is cut to 5
            st0 = state(pg)
            st0["vb"]["_rd"] = {"d": D, "ts": 9, "s": {"list": [x["v"] for x in pg.evaluate("window.NL_VB")[:10]], "i": 2, "res": [], "e": None, "card": False}, "q": None}
            pg.evaluate("s => localStorage.setItem('nl:state', JSON.stringify(s))", st0)
            pg.reload()
            pg.wait_for_selector("#vgo")
            check("0/5 done" in pg.inner_text("#vgo"), f"{name}: old 10-verb round cut to 5: {pg.inner_text('#vgo')!r}")
            st0["vb"].pop("_rd")
            pg.evaluate("s => localStorage.setItem('nl:state', JSON.stringify(s))", st0)
            pg.reload()
            pg.wait_for_selector("#vgo")
            e0 = state(pg)["errs"]["m10.r.2"]
            check(e0.get("comp") == 1 and e0["res"], f"{name}: reading question retired from the mistake bank")
            pg.click(".vmapc summary")
            pg.click(".vchip")
            check("–" in pg.inner_text("#vdet"), f"{name}: map detail shows forms")
            VB = pg.evaluate("window.NL_VB")
            byen = {}
            for e in VB:
                byen.setdefault(e["en"], []).append(e)
            # ---- sentence round: answer first 3 verbs right, 4th wrong, rest right
            pg.click("#vgo")
            right = wrong = 0
            seen = set()
            opened = False
            for k in range(6):  # 5 verbs + 1 marked to review again
                pg.wait_for_selector("#vrun .kind")
                if k == 2:  # switch to quick forms and back mid-round
                    pg.click("#vq")
                    pg.wait_for_selector("#vrun .vq")
                    for x in byen[pg.inner_text("#vrun .q b")]:
                        seen.add(x["v"])  # its forms panel was shown here already
                    check("2/6 done" in pg.inner_text("#vgo"), f"{name}: sentences paused at 2/6: {pg.inner_text('#vgo')!r}")
                    check("0/5 done" in pg.inner_text("#vq"), f"{name}: quick round counts: {pg.inner_text('#vq')!r}")
                    pg.goto(URL + "#/")  # leave the drill and come back
                    pg.wait_for_selector("a[href='#/verbs']")
                    pg.goto(URL + "#/verbs")
                    pg.wait_for_selector("#vgo")
                    check("2/6 done" in pg.inner_text("#vgo"), f"{name}: sentences progress kept after leaving: {pg.inner_text('#vgo')!r}")
                    pg.reload()
                    pg.wait_for_selector("#vgo")
                    check("2/6 done" in pg.inner_text("#vgo"), f"{name}: progress kept after reload")
                    st0 = state(pg)
                    st0["vb"]["_rd"]["d"] -= 1
                    pg.evaluate("s => localStorage.setItem(KEYNAME, JSON.stringify(s))".replace("KEYNAME", repr(SKEY)), st0)
                    pg.reload()
                    pg.wait_for_selector("#vgo")
                    check("done" not in pg.inner_text("#vgo"), f"{name}: yesterday's round is dropped: {pg.inner_text('#vgo')!r}")
                    st0["vb"]["_rd"]["d"] += 1
                    pg.evaluate("s => localStorage.setItem(KEYNAME, JSON.stringify(s))".replace("KEYNAME", repr(SKEY)), st0)
                    pg.reload()
                    pg.wait_for_selector("#vgo")
                    pg.click("#vgo")
                    pg.wait_for_selector(".vstep")
                    check("verb 3 of 6" in pg.inner_text("#vrun .kind").lower(), f"{name}: sentences resume at verb 3: {pg.inner_text('#vrun .kind')!r}")
                en = pg.inner_text(".vstep .q b")
                e = byen[en][0]
                if e["irr"] and e["v"] not in seen:
                    check(pg.locator("details.vstudy:not([open])").count() == 1, f"{name}: closed forms panel before the questions ({e['v']})")
                    if not opened:
                        pg.click("details.vstudy summary")
                        check(pg.locator("details.vstudy[open] .vforms").is_visible(), f"{name}: forms panel opens")
                        opened = True
                else:
                    check(not pg.locator(".vstudy").count(), f"{name}: no panel for a known verb ({e['v']})")
                bad = (k == 3)
                if k == 5:
                    check("again" in pg.inner_text("#vrun .kind").lower(), f"{name}: repeat labelled Again")
                inp = pg.locator(".vstep .inp").last
                inp.fill(e["inf"][0])
                pg.click("#act button")
                pg.click("#act button")  # Next
                q = pg.inner_text(".vstep:nth-of-type(2) blockquote")
                sh = [s for s in e["sh"] if s["q"] == q]
                check(bool(sh), f"{name}: prompt found for {e['v']}") if k == 0 else None
                s = sh[0]
                ans = s["i"][0]
                if bad:
                    ans = ans.replace(e["ps"][0], e["v"].split()[-1] + "de").replace(e["ps"][1], e["v"].split()[-1] + "den")
                pg.locator(".vstep .inp").last.fill(ans)
                pg.click("#act button")
                fb = pg.inner_text(".vstep:nth-of-type(2) .fb")
                if k < 3:
                    check("Goed" in fb, f"{name}: imperfectum right ({e['v']})")
                if bad:
                    check("Goed" not in fb, f"{name}: wrong past marked wrong ({e['v']}): {fb[:80]!r}")
                pg.click("#act button")
                p0 = s["p"][-1]
                if k == 1:  # slip outside the verb: drop one letter of the last non-verb long word
                    w = [t.strip(".?") for t in p0.split() if len(t.strip(".?")) > 6 and t.strip(".?") not in (e["pp"],)]
                    if w:  # drop one letter in the middle of a long word that isn't the verb
                        p0 = p0.replace(w[0], w[0][:3] + w[0][4:], 1)
                pg.locator(".vstep .inp").last.fill(p0)
                pg.click("#act button")
                fb = pg.inner_text(".vstep:nth-of-type(3) .fb")
                if k in (0, 2):
                    check("Goed" in fb, f"{name}: perfectum right ({e['v']})")
                if k == 1:
                    check("Goed" in fb or "Almost" in fb, f"{name}: slip outside verb not counted: {fb[:60]!r}")
                if k == 1:
                    pg.click(".vtm")
                    check("tomorrow" in pg.inner_text(".vtm") and state(pg)["vb"][e["v"]].get("tm") == D + 1, f"{name}: {e['v']} set to come back tomorrow")
                    vt = e
                if k == 0:
                    pg.click(".vagain")
                    check("Comes back" in pg.inner_text(".vagain"), f"{name}: marked to review again")
                    check("1/6 done" in pg.inner_text("#vgo"), f"{name}: round grows to 6: {pg.inner_text('#vgo')!r}")
                    q0, v0 = q, e["v"]
                if k == 5:
                    check(e["v"] == v0 and q == q0, f"{name}: same exercise comes back at the end ({e['v']})")
                seen.add(e["v"])
                pg.click("#act button")
            pg.wait_for_selector(".good-t")
            txt = pg.inner_text("#vrun")
            check("Round done" in txt, f"{name}: round end: {txt.splitlines()[0]}")
            st = state(pg)
            vb = {k: v for k, v in st["vb"].items() if k[0] != "_" and v.get("n")}
            check(len(vb) == 5, f"{name}: 5 verbs recorded")
            check(vb[v0]["n"] == 1, f"{name}: repeat didn't change the verb's record (n={vb[v0]['n']})")
            check("Reviewed again: 1" in txt, f"{name}: summary counts the repeat")
            pg.goto(URL + "#/")
            pg.wait_for_selector("a[href='#/verbs']")
            pg.goto(URL + "#/verbs")
            pg.wait_for_selector(".vmapc")
            nmiss = sum(1 for v in vb.values() if v.get("miss"))
            check(nmiss >= 1 and pg.locator(".vchip .vx").count() == nmiss, f"{name}: map marks {nmiss} missed verb(s) with ✗")
            moved = all(w["due"] > D for w in st["srs"].values()) and st["errs"]["m10.g.1"]["due"] > D
            if blocked:
                check(not moved and "_def" not in st["vb"], f"{name}: blocked → review stays due today")
            else:
                check(moved and st["vb"]["_def"]["d"] == D, f"{name}: drill → due cards moved to next days {sorted(w['due']-D for w in st['srs'].values())}")
            # ---- quick mode, one verb right, one wrong; pretend "tomorrow" has come for the verb marked above
            st1 = state(pg)
            st1["vb"][vt["v"]]["tm"] = D
            if st1["vb"].get("_rd"):
                st1["vb"]["_rd"]["q"] = None  # the quick round opened during the switch test would otherwise resume
            pg.evaluate("s => localStorage.setItem('nl:state', JSON.stringify(s))", st1)
            pg.reload()
            pg.goto(URL + "#/")
            pg.wait_for_selector("a[href='#/verbs']")
            pg.goto(URL + "#/verbs")
            pg.wait_for_selector("#vq")
            pg.click("#vq")
            persons = set()
            pg.wait_for_selector("#vrun .q b")
            check(pg.inner_text("#vrun .q b") == vt["en"], f"{name}: verb marked for tomorrow comes first ({vt['v']})")
            for k in range(2):
                pg.wait_for_selector("#vrun .kind")
                en = pg.inner_text("#vrun .q b")
                e = byen[en][0]
                who = pg.locator(".vql span").nth(3).inner_text().split("·")[1].replace("…", "").strip()
                P = {"ik": ("heb", "ben", "me"), "jij": ("hebt", "bent", "je"), "u": ("hebt", "bent", "u"), "hij": ("heeft", "is", "zich"),
                     "zij (she)": ("heeft", "is", "zich"), "we": ("hebben", "zijn", "ons"), "jullie": ("hebben", "zijn", "je"), "zij (they)": ("hebben", "zijn", "zich")}[who]
                aux, wrongaux = (P[1], P[0]) if e["aux"] == "z" else (P[0], P[1])
                imp = lambda f: f + (" zich" if e["refl"] else "") + " " + e["sep"] if e["sep"] else f
                vals = [e["inf"][0], imp(e["ps"][0]), imp(e["ps"][1]), aux + (" " + P[2] + " " if e["refl"] else " ") + e["pp"]]
                if k == 1:
                    vals[3] = wrongaux + " " + e["pp"] if e["aux"] != "hz" else "x" + vals[3]
                persons.add(who)
                ins = pg.locator(".vq .inp")
                # every field is checked as soon as it's finished: Enter, moving to another field, or the Check button
                n0 = state(pg)["vb"].get(e["v"], {}).get("n", 0)
                ins.nth(0).fill(vals[0])
                ins.nth(0).press("Enter")
                check(pg.locator(".vq .okf").count() == 1 and ins.nth(0).is_disabled() and not pg.inner_text("#vrun .fb").strip(), f"{name}: quick field 1 checked on Enter")
                check(ins.nth(1).evaluate("x => x === document.activeElement"), f"{name}: Enter moves on to field 2")
                ins.nth(1).fill("fout" if k == 1 else vals[1])
                ins.nth(2).click()
                check(pg.locator(".vq .badf").count() == k and pg.locator(".vq .vfix").count() == k and ins.nth(1).is_disabled(), f"{name}: quick field 2 checked when field 3 is tapped")
                if k == 1:  # leaving halfway keeps the checked fields, mistake included
                    pg.reload()
                    pg.wait_for_selector("#vq")
                    if not pg.locator(".vq").count():
                        pg.click("#vq")
                    pg.wait_for_selector(".vq .inp")
                    check(pg.locator(".vq .badf").count() == 1 and pg.locator(".vq .okf").count() == 1 and who in pg.inner_text(".vq"), f"{name}: checked fields kept after a reload")
                ins.nth(2).fill(vals[2])
                pg.click("#act button")
                check(ins.nth(2).is_disabled() and not ins.nth(3).is_disabled() and state(pg)["vb"].get(e["v"], {}).get("n", 0) == n0, f"{name}: quick field 3 checked with the button, verb not recorded yet")
                ins.nth(3).fill(vals[3])
                ins.nth(3).press("Enter")
                fb = pg.inner_text("#vrun .fb")
                check(state(pg)["vb"][e["v"]]["n"] == n0 + 1, f"{name}: verb recorded once")
                check(("Goed" in fb) == (k == 0), f"{name}: quick {e['v']} {'right' if k == 0 else 'wrong aux'}: {fb.splitlines()[0]}")
                if k == 1 and e["aux"] != "hz":
                    check("hebben" in fb or "zijn" in fb, f"{name}: aux hint shown")
                pg.click("#act button")
            pg.screenshot(path=SP + f"drill_{name}_{int(blocked)}.png", full_page=True)
            # review page skips strands / explains on a drill day
            pg.goto(URL + "#/review")
            pg.wait_for_selector("#rvn")
            if not blocked:
                check("verb drill" in pg.inner_text("#rvn"), f"{name}: review page explains the move")
            sw = pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1")
            check(sw, f"{name}: no horizontal overflow")
            check(not errsjs, f"{name}: no JS errors {errsjs[:2]}")
            pg.close()
    b.close()
print("ALL OK" if ok else "FAILED")
