#!/usr/bin/env python3
"""Variety test (Alex, 2026-12-19: drills must not keep asking the same sentence).
Seeds a review with word cards, a word mistake, grammar mistakes with twins and a past-tense card, answers every
question wrong once, and checks: the word cards use the extra sentences, mistakes come back as another version,
and the "Try this one again" retry asks a different version than the first try.
Usage: ~/.venvs/studie/bin/python -I tools/test_variety.py [http://127.0.0.1:8767]"""
import json, re, sys
from playwright.sync_api import sync_playwright

URL = next((a for a in sys.argv[1:] if a.startswith("http")), "http://localhost:8765").rstrip("/")
ok = True


def check(cond, msg):
    global ok
    print(("OK   " if cond else "FAIL ") + msg)
    ok = ok and bool(cond)


def seed(d):
    now = 1766100000000
    E = lambda it, sk, mod: {"ts": now, "it": it, "sk": sk, "mod": mod, "n": 1, "ok": 0, "due": d, "made": d - 3, "res": False}
    return {
        "mods": {k: {"done": now, "step": 9, "ts": now} for k in ("l03", "m10", "m11")},
        "srs": {
            "afvallen": {"ts": now, "nl": "afvallen", "en": "to lose weight", "ex": "Mijn buurman wil vijf kilo afvallen.", "cz": "afvallen", "b": 3, "due": d, "n": 2, "w": 0, "mod": "m11"},
            "zich ergeren aan": {"ts": now, "nl": "zich ergeren aan", "en": "to be annoyed by", "ex": "Ik erger me aan de rommel in huis.", "cz": "aan", "kind": "prep", "b": 2, "due": d, "n": 1, "w": 0, "mod": "m11"},
            "lag": {"ts": now, "nl": "lag", "en": "past of liggen (to lie, be lying)", "ex": "Het paspoort lag in de keuken.", "cz": "lag", "say": "liggen, lag, lagen", "b": 2, "due": d, "n": 2, "w": 0, "mod": "l03"},
        },
        "errs": {
            "m11.w.3": E({"t": "type", "q": "In Dutch: **to lose weight**", "a": ["afvallen"]}, "words", "m11"),
            "m10.g.8": E({"t": "type", "q": "x", "a": ["x"]}, "gram", "m10"),
            "m10.g.1": E({"t": "type", "q": "x", "a": ["x"]}, "gram", "m10"),
            "l03.c0.1": E({"t": "type", "q": "x", "a": ["x"]}, "gram", "l03"),
        },
        "gram": {}, "days": {}, "writing": {}, "vb": {},
    }


def main():
    with sync_playwright() as p:
        br = p.chromium.launch()
        pg = br.new_page()
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.goto(URL + "/#/")
        D = pg.evaluate("Math.floor((Date.now()-new Date().getTimezoneOffset()*6e4)/864e5)")
        Q = pg.evaluate("window.NL_Q")
        WX = pg.evaluate("window.NL_WX")
        check(len(WX) > 50 and "afvallen" in WX, f"extra sentences loaded for {len(WX)} words")
        first_qs, retry_pairs, kinds = {}, [], []
        for run in range(3):
            pg.evaluate("s=>{localStorage.setItem('nl:state',JSON.stringify(s));localStorage.removeItem('nl:sync')}", seed(D))
            pg.goto(URL + "/#/review"); pg.reload()
            pg.wait_for_selector("#run .item", timeout=8000)
            seen = {}
            for n in range(60):
                pg.wait_for_timeout(60)
                if not pg.locator("#run .item").count():
                    break
                it = pg.evaluate("window.__curItem")
                again = pg.locator(".item .again").count() > 0
                key = it.get("id")
                if again:
                    retry_pairs.append((key, seen.get(key), it.get("q")))
                else:
                    seen[key] = it.get("q")
                    first_qs.setdefault(key, set()).add(it.get("q"))
                    kinds.append(it.get("kind", ""))
                # always wrong on the first try, right on the retry
                t = it["t"]
                if t in ("mc", "tf"):
                    c = it["a"] if t == "mc" else (0 if it["a"] else 1)
                    k = c if again else (c + 1) % (len(it["o"]) if t == "mc" else 2)
                    pg.click(f'.opt[data-k="{k}"]')
                elif t in ("type", "dict"):
                    pg.fill(".ans .inp", it["a"][0] if again else "xyz fout")
                    pg.click("#act button")
                elif t == "order":
                    target = re.sub(r"[.?!]$", "", it["a"][0]).split(" ")
                    if not it.get("keepCap"): target[0] = target[0].lower()
                    if not again: target = list(reversed(target))
                    for w in target:
                        pg.locator(".pool .tok", has_text=re.compile("^" + re.escape(w) + "$")).first.click()
                    pg.click("#act button")
                pg.wait_for_selector(".fbx", timeout=3000)
                pg.click("#act button")
            st = json.loads(pg.evaluate("localStorage.getItem('nl:state')"))
            if run == 0:
                check(st["errs"]["m10.g.8"].get("vx") is not None, "a grammar mistake records which version it served")
        # word card: the in-context card for afvallen uses its sentences
        aq = first_qs.get("w:afvallen", set())
        sents = ["Mijn buurman wil vijf kilo afvallen."] + [e[0] for e in WX["afvallen"]]
        check(aq and all(any(s.replace(c, "_____") in q for s, c in [(x, y) for x, y, _ in [["Mijn buurman wil vijf kilo afvallen.", "afvallen", ""]] + WX["afvallen"]]) for q in aq),
              f"afvallen card asked from its sentences: {sorted(aq)}")
        check(any("participle" in q or "infinitive" in q or "present" in q for q in first_qs.get("m11.w.3", set()) | aq),
              "a verb sentence names the form it wants")
        # mistakes: m10.g.8 has 2 twins; over 3 reviews it should not be the original wording every time
        orig = Q["m10.g.8"]["q"]
        qs = first_qs.get("m10.g.8", set())
        check(qs and (len(qs) > 1 or orig not in qs), f"m10.g.8 mistake came back as {len(qs)} version(s)")
        check(not any(q.startswith("In Dutch") for q in first_qs.get("m11.w.3", set())), "the word mistake comes back in a sentence: " + str(sorted(first_qs.get("m11.w.3", set()))[:2]))
        # retries: a different question from the first try, whenever the item has versions
        diff = [(k, a, b) for k, a, b in retry_pairs if a and b and a != b]
        same = [(k, a) for k, a, b in retry_pairs if a == b and k in ("m10.g.8", "m10.g.1", "l03.c0.1", "w:afvallen", "m11.w.3", "w:lag")]
        check(len(diff) >= 4, f"{len(diff)} retries asked another version")
        check(not same, f"retries that repeated the same question: {same}")
        check(any("lag" in (k or "") for k, _, _ in retry_pairs) or "w:lag" in first_qs, "the past-tense card was asked")
        check(not errs, f"no page errors {errs[:2]}")
        br.close()
    print("ALL OK" if ok else "SOME FAILED")


main()
