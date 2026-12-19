#!/usr/bin/env python3
"""Build Nederlands sessions: content/<id>.json -> modules/<id>.js + audio/<id>/*.m4a, and modules/ready.js.
Sessions are modules (mNN, standard format) and lessons (lNN, "kind":"les", focused grammar lessons).

Usage:  python3 -I tools/build.py            (everything in content/)
        python3 -I tools/build.py m05 l01    (some sessions; ready.js is still rebuilt from all)
        python3 -I tools/build.py --check    (validate only, no audio)

Audio uses macOS `say` (Dutch voices: Claire (Enhanced) nl_NL as narrator, Xander nl_NL) + `afconvert` to AAC .m4a.
Clips are only regenerated when their text, voice or rate changed (tools/audio_cache.json).
"""
import hashlib, json, os, re, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CONTENT, MODS, AUDIO = (os.path.join(ROOT, d) for d in ("content", "modules", "audio"))
CACHE_F = os.path.join(ROOT, "tools", "audio_cache.json")
VOICES = ["Claire (Enhanced)", "Xander (Enhanced)"]   # narrator/speaker 1, speaker 2 (more speakers alternate)
RATE = 165                           # words per minute; modules can override with "rate"
GLOSS = re.compile(r"\{([^{}|]+)\|[^{}]+\}")

# ---- teach before test -------------------------------------------------------------------------------------------
# Forms that may only be asked for (in answers the learner has to produce) once the lesson that teaches them came
# earlier in the plan, or in that session itself after its explanation. Reading/listening texts may contain them
# (that is input, not a test). "reden" (also a noun) and "vroeg" (also 'early') are left out on purpose.
GATES = {
    "irr1": ("l01", "was waren had hadden ging gingen kwam kwamen zag zagen deed deden nam namen stond stonden zat zaten "
                    "reed kon konden moest moesten wist wisten zei zeiden kreeg kregen bleef bleven"),
    "irr2": ("l03", "sliep sliepen liep liepen zwom zwommen las lazen gaf gaven vond vonden begon begonnen dronk dronken "
                    "at aten koos kozen lag lagen sprak spraken schreef schreven dacht dachten bracht brachten kocht kochten "
                    "zocht zochten viel vielen hield hielden hielp hielpen vergat vergaten verloor verloren trok trokken "
                    "vertrok vertrokken bezocht bezochten riep riepen mocht mochten"),
}
GATE_FORMS = {tag: set(forms.split()) for tag, (_, forms) in GATES.items()}
CODES = {"WO", "VERB", "TENSE", "SP", "ART", "ADJ", "PREP", "PRON", "WORD", "MISS", "PL", "PUNCT", "?"}  # same list as CODES in app.js


def plan_order():
    """Session ids in plan order, read from curriculum.js."""
    src = open(os.path.join(ROOT, "curriculum.js"), encoding="utf-8").read()
    return [lid or "m%02d" % int(n) for lid, n in re.findall(r'^ \{(?:id:"(l\d\d)",[^\n]*|n:(\d+),[^\n]*)$', src, re.M)]


def produced(items):
    """Answer strings the learner has to produce or pick in these items."""
    out = []
    for it in items or []:
        t = it.get("t")
        if t in ("type", "order"):
            out += it["a"]
        elif t == "mc":
            out.append(it["o"][it["a"]])
    return out


def prompt_check(m, where):
    """A card's English prompt must not give the answer away: no other forms of the word (e.g. 'plural: namen'),
    and not the Dutch answer itself. Related forms go in 'say' (spoken, and shown only after answering)."""
    for i, w in enumerate(m.get("words", []) + m.get("preps", [])):
        en = w["en"].lower()
        need(not re.search(r"plural|meervoud|singular|enkelvoud|·", en), f"{where} {w['nl']!r}: the prompt 'en' lists other forms ({w['en']!r}); put them in 'say'")
        for form in {re.sub(r"^(de|het|een) ", "", w["nl"].lower()), (w.get("cz") or "").lower()} - {""}:
            need(not re.search(r"(^|[^a-zà-ÿ])" + re.escape(form) + r"($|[^a-zà-ÿ])", en), f"{where} {w['nl']!r}: the prompt 'en' contains the answer {form!r}")


def tense_check(m, where):
    """A gap with a verb hint like '(hebben)' must say which tense it wants when the answer isn't the present:
    '(hebben, past)' or '(betalen, participle)'. Alex asked for this explicitly (2026-11-25)."""
    items = []
    if m.get("kind") == "les":
        for c in m["chunks"]:
            items += c["items"]
        items += m["practice"] + m.get("review", [])
    else:
        items += m["gram"]["items"] + m["gram"].get("check", []) + m["gram"].get("review", []) + m.get("personal", [])
    items += tense_items(m)
    past = set().union(*GATE_FORMS.values())
    for it in items:
        q = it.get("q", "")
        h = re.search(r"\(([a-z]+en)\b[^)]*\)", q)
        if not h or re.search(r"past|particip|perfect|tense|verleden", q, re.I):
            continue
        answers = it["a"] if isinstance(it["a"], list) else [it["o"][it["a"]]] if it.get("t") == "mc" else []
        for ans in answers:
            w = ans.lower().strip(" .")
            if w in past or (len(w) > 4 and re.fullmatch(r"[a-zà-ÿ]+(te|de|ten|den)", w) and w[:-2] != h.group(1)[:-2]) or re.fullmatch(r"ge[a-zà-ÿ]+[dt]|[a-zà-ÿ]+ge[a-zà-ÿ]+[dt]", w):
                raise Bad(f"{where}: {q[-50:]!r} asks for {ans!r} but the hint doesn't say the tense; write '({h.group(1)}, past)' or '({h.group(1)}, participle)'")


TENSE_PRE = {"perfectum": "tp", "imperfectum": "ti"}


def tense_items(m):
    return [it for k in TENSE_PRE for it in (m.get("tenses") or {}).get(k, [])]


def hint_check(it, where):
    """Every verb hint names the form it wants, also the present: '(werken, present)', '(betalen, participle)'.
    Grammar items come back in the review long after the module, next to other tenses (Alex, 2026-11-26)."""
    h = re.search(r"\(([a-zà-ÿ]+)\)", it.get("q", ""))
    need(not h, f"{where}: hint ({h and h.group(1)}) must name the form: ({h and h.group(1)}, present / past / participle / infinitive)")


def gate_check(m, mid):
    order = plan_order()
    need(mid in order, f"{mid} is not in curriculum.js")
    me = order.index(mid)
    first = min(order.index(t) for t, _ in GATES.values())
    if me < first:
        return  # sessions built before the rule existed
    prompt_check(m, mid)
    tense_check(m, mid)
    before = {tag for tag, (teacher, _) in GATES.items() if order.index(teacher) < me}
    self_ = before | {tag for tag, (teacher, _) in GATES.items() if teacher == mid}

    def check(texts, allowed, where):
        bad = set()
        for txt in texts:
            for w in re.findall(r"[a-zà-ÿ]+", plain(txt).lower()):
                for tag, forms in GATE_FORMS.items():
                    if tag not in allowed and w in forms:
                        bad.add(f"{w} ({tag}, taught in {GATES[tag][0]})")
        need(not bad, f"{where}: asks for forms not taught yet: {', '.join(sorted(bad))}")

    check(produced(m.get("personal")), before, "personal (warm-up, before any explanation)")
    check(produced(all_vars(m)), self_, "vars (twin exercises)")
    check([e[1] for w in m["words"] + m.get("preps", []) for e in w.get("more", [])], self_, "words.more")
    if m.get("kind") == "les":
        check(produced(m["discover"]["qs"]), self_, "discover.qs")
        for k, c in enumerate(m["chunks"]):
            check(produced(c["items"]), self_, f"chunks[{k}]")
        check(produced(m["practice"]), self_, "practice")
        check(produced(m.get("review")), self_, "review")
        check(produced(tense_items(m)), self_, "tenses")
        check([w["nl"] for w in m["words"] + m.get("preps", [])] + [w.get("cz", "") for w in m["words"] + m.get("preps", [])], self_, "words")
    else:
        check(produced(tense_items(m)), self_, "tenses")
        need(m.get("flow") == 2, "modules from now on need \"flow\": 2 (grammar explained before it is practised)")
        need(2 <= len(m["gram"].get("check", [])) <= 4, "gram.check: 2–4 easy items after the explanation")
        check(produced(m["gram"]["check"]) + produced(m["gram"]["items"]) + produced(m["gram"].get("review")), self_, "gram")
        need(4 <= len(m["gram"].get("review", [])) <= 8, "gram.review: 4–8 extra items for the grammar review deck (asked instead of the module's own items, so Alex can't remember answers)")
        check([w["nl"] for w in m["words"] + m.get("preps", [])] + [w.get("cz", "") for w in m["words"] + m.get("preps", [])], self_, "words")


def plain(s):
    """Text for TTS / dictation answers: drop gloss markup and emphasis."""
    s = GLOSS.sub(r"\1", s)
    return re.sub(r"\*\*|==|\*", "", s).strip()


class Bad(Exception):
    pass


def need(cond, msg):
    if not cond:
        raise Bad(msg)


def check_items(items, where, kinds=("mc", "tf", "type", "order")):
    for i, it in enumerate(items):
        w = f"{where}[{i}]"
        t = it.get("t")
        need(t in kinds, f"{w}: type {t!r} not allowed here")
        need(it.get("q") or t == "order", f"{w}: missing q")
        if t == "mc":
            need(isinstance(it.get("o"), list) and len(it["o"]) >= 2, f"{w}: mc needs options o")
            need(isinstance(it.get("a"), int) and 0 <= it["a"] < len(it["o"]), f"{w}: mc answer index out of range")
            need(len(set(it["o"])) == len(it["o"]), f"{w}: duplicate options")
        elif t == "tf":
            need(isinstance(it.get("a"), bool), f"{w}: tf answer must be true/false")
        elif t in ("type", "order"):
            need(isinstance(it.get("a"), list) and it["a"] and all(isinstance(a, str) and a.strip() for a in it["a"]), f"{w}: answers a must be a non-empty list of strings")
            need("___" not in it["a"][0], f"{w}: answer contains ___")
        if t == "order":
            base = sorted(re.sub(r"[.?!]$", "", it["a"][0]).lower().split(" "))
            for a in it["a"]:
                need(sorted(re.sub(r"[.?!]$", "", a).lower().split(" ")) == base, f"{w}: alternative order {a!r} uses different words")
            need(len(base) >= 3, f"{w}: order item too short")


def item_lists(m):
    """Every self-contained exercise list of a session (the ones that come back in the review)."""
    if m.get("kind") == "les":
        L = [c["items"] for c in m["chunks"]] + [m["practice"], m.get("review", [])]
    else:
        G = m["gram"]
        L = [G["items"], G.get("check", []), G.get("review", []), m.get("personal", [])]
    return L + [(m.get("tenses") or {}).get(k, []) for k in TENSE_PRE]


def all_vars(m):
    return [v for L in item_lists(m) for it in L for v in it.get("vars", [])]


def variant_check(m, mid):
    """Variety (Alex, 2026-12-19: "the sentence changes, perhaps the conjugation as well"):
    - an exercise may carry "vars": twin exercises, the same rule in a new sentence, asked instead of it in the review;
    - a word or preposition may carry "more": [[sentence, gap, form], …], extra sentences its review card rotates through.
      form names what the gap asks for when it isn't the word as listed (present, past, participle, plural, …)."""
    for li, L in enumerate(item_lists(m)):
        for k, it in enumerate(L):
            V = it.get("vars", [])
            need(isinstance(V, list), f"{mid} list {li} item {k}: vars must be a list")
            check_items(V, f"{mid} list {li} item {k} vars")
            for j, v in enumerate(V):
                hint_check(v, f"{mid} list {li} item {k} vars[{j}]")
                need("vars" not in v, f"{mid}: vars inside vars")
                need((v.get("q"), v.get("o"), v.get("a")) != (it.get("q"), it.get("o"), it.get("a")), f"{mid} list {li} item {k} vars[{j}]: same exercise as the original")
    tense_check({"gram": {"items": all_vars(m)}}, f"{mid} vars")
    preps = {id(w) for w in m.get("preps", [])}
    for w in m.get("words", []) + m.get("preps", []):
        base = re.sub(r"^(de|het) ", "", w["nl"])
        seen = {w["ex"]}
        for j, e in enumerate(w.get("more", [])):
            where = f"{mid} {w['nl']!r} more[{j}]"
            need(isinstance(e, list) and len(e) == 3 and all(isinstance(x, str) for x in e), f"{where}: use [sentence, gap, form]")
            ex, cz, form = e
            need(ex not in seen, f"{where}: same sentence twice")
            seen.add(ex)
            if id(w) in preps:
                need(re.search(r"(^|[^A-Za-zÀ-ÿ])" + re.escape(cz) + r"(?![A-Za-zÀ-ÿ])", ex), f"{where}: {cz!r} is not a whole word in the sentence")
            else:
                need(cz in ex, f"{where}: gap {cz!r} not in the sentence")
                need(cz.lower() == base.lower() or form, f"{where}: the gap {cz!r} is not {base!r}: name the form it asks for")


def validate_les(m, mid):
    for k in ("les", "title", "lvl", "goals", "discover", "chunks", "practice", "words", "write"):
        need(k in m, f"missing {k}")
    D = m["discover"]
    need(D.get("title") and D.get("text") and D.get("qs"), "discover: needs title, text, qs")
    check_items(D["qs"], "discover.qs")
    need(len(m["chunks"]) >= 2, "chunks: at least 2 small steps")
    for k, c in enumerate(m["chunks"]):
        need(c.get("title") and c.get("explain") and len(c.get("items", [])) >= 2, f"chunks[{k}]: needs title, explain, 2+ items")
        check_items(c["items"], f"chunks[{k}].items")
    need(len(m["practice"]) >= 8, "practice: 8+ items, easy to hard")
    check_items(m["practice"], "practice")
    check_items(m.get("review", []), "review")
    for k, it in enumerate([i for c in m["chunks"] for i in c["items"]] + m["practice"] + m.get("review", [])):
        hint_check(it, f"{m['id']} item {k}")
    W = m["words"]
    need(6 <= len(W) <= 24, "words (forms to learn): use 6–24")
    for i, w in enumerate(W):
        need(all(w.get(k) for k in ("nl", "en", "ex")), f"words[{i}]: needs nl, en, ex")
        if w.get("cz"):
            need(w["cz"] in w["ex"], f"words[{i}]: cz {w['cz']!r} not in example")
    Wr = m["write"]
    need(all(Wr.get(k) for k in ("task", "min", "max", "check", "model")), "write: needs task, min, max, check, model")
    variant_check(m, mid)


def validate(m, mid):
    need(m.get("id") == mid, f"id must be {mid}")
    if m.get("kind") == "les":
        validate_les(m, mid)
        gate_check(m, mid)
        return
    for k in ("n", "title", "lvl", "goals", "words", "read", "listen", "gram", "write", "speak"):
        need(k in m, f"missing {k}")
    W = m["words"]
    need(8 <= len(W) <= 16, "words: use 8–16 words")
    for i, w in enumerate(W):
        need(all(w.get(k) for k in ("nl", "en", "ex")), f"words[{i}]: needs nl, en, ex")
        if w.get("cz"):
            need(w["cz"] in w["ex"], f"words[{i}]: cz {w['cz']!r} not in example")
            base = re.sub(r"^(de|het) ", "", w["nl"])
            # Alex asked (2026-11-26): a gap whose answer isn't the word as listed must say which form it wants ("to arrive, past")
            need(w["cz"].lower() == base.lower() or w.get("form"),
                 f"words[{i}]: the gap answer {w['cz']!r} is not {base!r}: add \"form\" (present, past, participle, plural, …; \"-\" if it is only part of the word)")
    need(len({w["nl"] for w in W}) == len(W), "duplicate words")
    R = m["read"]
    need(R.get("title") and R.get("text"), "read: needs title and text")
    need(R["text"].count("{") == R["text"].count("}"), "read: unbalanced gloss braces")
    check_items(R["qs"], "read.qs")
    L = m["listen"]
    n = len(L["lines"])
    need(n >= 4, "listen: needs lines")
    for i, q in enumerate(L["qs"]):
        need(all(0 <= x < n for x in q.get("l", [])), f"listen.qs[{i}]: line ref out of range")
    check_items(L["qs"], "listen.qs")
    need(all(0 <= x < n for x in L.get("dict", [])), "listen.dict: line ref out of range")
    G = m["gram"]
    need(G.get("title") and G.get("explain") and len(G.get("items", [])) >= 6, "gram: needs title, explain, 6+ items")
    check_items(G["items"], "gram.items")
    check_items(G.get("review", []), "gram.review")
    for k, it in enumerate(G["items"] + G.get("check", []) + G.get("review", []) + m.get("personal", [])):
        hint_check(it, f"{mid} gram/personal item {k}")
    check_items(m.get("personal", []), "personal")
    T = m.get("tenses") or {}
    need(set(T) <= set(TENSE_PRE), f"tenses: use the keys {sorted(TENSE_PRE)}")
    if int(re.sub(r"\D", "", mid) or 0) >= 8:  # Alex, 2026-11-29: the past tenses must keep coming back
        for k in TENSE_PRE:
            need(3 <= len(T.get(k, [])) <= 6, f"tenses.{k}: 3–6 new self-contained items for the daily past-tense strand")
    for k in TENSE_PRE:
        check_items(T.get(k, []), f"tenses.{k}")
        for i, it in enumerate(T.get(k, [])):
            hint_check(it, f"{mid} tenses.{k}[{i}]")
    Wr = m["write"]
    need(all(Wr.get(k) for k in ("task", "min", "max", "check", "model")), "write: needs task, min, max, check, model")
    Sp = m["speak"]
    need(Sp.get("lines"), "speak: needs lines")
    for i, l in enumerate(Sp["lines"]):
        need(("l" in l and 0 <= l["l"] < n) or l.get("t"), f"speak.lines[{i}]: needs t or valid l")
    if m.get("flow") == 2:
        check_items(m["gram"].get("check", []), "gram.check")
        need(14 <= len(W) <= 16, "words: flow-2 modules have 14–16 words")
        P = m.get("preps", [])
        need(3 <= len(P) <= 4, "preps: 3–4 fixed preposition combinations (wachten op, trots zijn op…)")
        for i, w in enumerate(P):
            need(all(w.get(k) for k in ("nl", "en", "ex", "cz")), f"preps[{i}]: needs nl, en, ex, cz")
            need(re.search(r"(^|[^A-Za-zÀ-ÿ])" + re.escape(w["cz"]) + r"(?![A-Za-zÀ-ÿ])", w["ex"]), f"preps[{i}]: cz {w['cz']!r} is not a whole word in ex")
        F = Sp.get("func")
        need(F and F.get("title") and 4 <= len(F.get("phrases", [])) <= 7, "speak.func: title + 4–7 phrases for one everyday task")
        need(all(f.get("nl") and f.get("en") for f in F["phrases"]), "speak.func.phrases: need nl and en")
        need(Sp.get("role"), "speak.role: the role-play situation for practising with Claude")
    fb = m.get("feedback")
    if fb and fb.get("text"):
        marks = re.findall(r"\[\[([^|\]]+)\|([^|\]]+)(?:\|([^|\]]*)\|([^\]]*))?\]\]", fb["text"])
        codes = [c for _, c, _, _ in marks]
        need(codes, "feedback.text: mark mistakes as [[fragment|CODE|fix|why]]")
        need(fb["text"].count("[[") == len(marks), "feedback.text: a mark is malformed (no | or ] inside fix/why)")
        if int(re.sub(r"\D", "", mid) or 0) >= 7:  # Alex asked, 2026-11-28: every mark explains itself and builds the corrected text
            for t, c, f, w in marks:
                need(w.strip(), f"feedback.text: mark {t!r} needs a fix and a why: [[{t}|{c}|fix|why]]")
                need(f != t, f"feedback.text: mark {t!r}: the fix is the same as the original")
        bad = sorted(set(codes) - CODES)
        need(not bad, f"feedback.text: unknown codes {bad}; use {sorted(CODES)}")
    variant_check(m, mid)
    gate_check(m, mid)


WORD_RATE = 110  # word by word: slow, with a clear pause after every word (Alex, 2026-12-19: 125 + 380 ms sounded like "Slower")
WORD_GAP = 750
PARA_GAP = 1500


def wordwise(text):
    """'Ik ga morgen.' -> 'Ik [[slnc 750]] ga [[slnc 750]] morgen.' (say's silence command); paragraphs (\n) get a longer pause"""
    paras = []
    for p in text.split("\n"):
        ws = [w.strip('"“”‘’') for w in p.split()]
        ws = [w for w in ws if w]
        if ws:
            paras.append(f" [[slnc {WORD_GAP}]] ".join(ws))
    return f" [[slnc {PARA_GAP}]] ".join(paras)


def wname(rel):
    """audio/m11/l03.m4a -> audio/m11/lw03.m4a, read -> readw, x4 -> xw4 (the app makes the same swap)"""
    return re.sub(r"/([a-z]+)(\d*)\.m4a$", r"/\1w\2.m4a", rel)


def say(text, voice, rate, out, cache, force=False):
    key = hashlib.sha1(f"{voice}|{rate}|{text}".encode()).hexdigest()
    rel = os.path.relpath(out, ROOT)
    if not force and cache.get(rel) == key and os.path.exists(out):
        return False
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with tempfile.TemporaryDirectory() as td:
        aiff = os.path.join(td, "a.aiff")
        subprocess.run(["say", "-v", voice, "-r", str(rate), "-o", aiff, text], check=True)
        subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "48000", aiff, out], check=True)
    cache[rel] = key
    return True


def add_wordwise(jobs):
    """word by word (Alex, 2026-12-18/19): every clip of more than one word also gets a slow version with a pause
    after every word, played by the app in its place when the "Word by word" speed is on"""
    for text, voice, r, rel in list(jobs):
        if len(text.split()) > 1:
            jobs.append((wordwise(text), voice, WORD_RATE, wname(rel)))


def build(mid, cache, audio=True):
    src = os.path.join(CONTENT, mid + ".json")
    m = json.load(open(src, encoding="utf-8"))
    validate(m, mid)
    rate = m.get("rate", RATE)
    A = lambda name: f"audio/{mid}/{name}.m4a"
    jobs = []  # (text, voice, rate, relpath)
    for k, w in enumerate(m["words"]):
        w["au"], w["aux"] = A(f"w{k}"), A(f"x{k}")
        jobs += [(w.get("say") or w["nl"], VOICES[0], rate - 15, w["au"]), (plain(w["ex"]), VOICES[0], rate, w["aux"])]
    if m.get("kind") == "les":
        D = m["discover"]
        D["au"] = A("disc")
        jobs.append((" \n".join(plain(p) for p in D["text"].split("\n\n")), VOICES[0], rate - 10, D["au"]))
        return finish(m, mid, jobs, cache, audio)
    for k, w in enumerate(m.get("preps", [])):
        w["au"], w["aux"] = A(f"pw{k}"), A(f"px{k}")
        jobs += [(w["nl"], VOICES[0], rate - 15, w["au"]), (plain(w["ex"]), VOICES[0], rate, w["aux"])]
    for k, f in enumerate((m["speak"].get("func") or {}).get("phrases", [])):
        f["au"] = A(f"f{k}")
        jobs.append((plain(f["nl"]).replace("…", "").strip(), VOICES[0], rate - 10, f["au"]))
    R = m["read"]
    R["au"] = A("read")
    jobs.append((" \n".join(plain(p) for p in R["text"].split("\n\n")), VOICES[0], rate, R["au"]))
    L = m["listen"]
    voices = dict(L.get("voices", {}))
    order = []
    for k, l in enumerate(L["lines"]):
        who = l.get("who", "")
        if who not in voices:
            voices[who] = VOICES[len(order) % len(VOICES)]
        if who not in order:
            order.append(who)
        l["au"] = A(f"l{k:02d}")
        jobs.append((plain(l["t"]), voices[who], L.get("rate", rate), l["au"]))
    for k, l in enumerate(m["speak"]["lines"]):
        if "l" in l:
            src_line = L["lines"][l["l"]]
            l["t"], l["au"] = src_line["t"], src_line["au"]
        else:
            l["au"] = A(f"s{k}")
            jobs.append((plain(l["t"]), VOICES[0], rate - 10, l["au"]))
    return finish(m, mid, jobs, cache, audio)


def finish(m, mid, jobs, cache, audio):
    made = 0
    add_wordwise(jobs)
    if audio:
        for text, voice, r, rel in jobs:
            made += say(text, voice, r, os.path.join(ROOT, rel), cache)
        keep = {os.path.basename(j[3]) for j in jobs}
        d = os.path.join(AUDIO, mid)
        for f in os.listdir(d):
            if f.endswith(".m4a") and f not in keep:
                os.remove(os.path.join(d, f))
    os.makedirs(MODS, exist_ok=True)
    with open(os.path.join(MODS, mid + ".js"), "w", encoding="utf-8") as f:
        f.write("/* generated by tools/build.py from content/%s.json — edit the JSON, not this file */\n" % mid)
        f.write("window.NL_MOD=window.NL_MOD||{};NL_MOD[%s]=%s;\n" % (json.dumps(mid), json.dumps(m, ensure_ascii=False, separators=(",", ":"))))
    print(f"{mid}: ok ({len(jobs)} clips, {made} new)")


def dict_pool(ready):
    """Per module: sentences that have audio and suit dictation (4–14 words): listening lines, word examples, speaking lines."""
    pool = {}
    for mid in ready:
        js = open(os.path.join(MODS, mid + ".js"), encoding="utf-8").read()
        m = json.loads(js[js.index("]=") + 2:].rstrip().rstrip(";"))
        seen, out = set(), []
        cands = [(l["t"], l.get("au")) for l in m.get("listen", {}).get("lines", [])]
        cands += [(w["ex"], w.get("aux")) for w in m["words"]]
        cands += [(l["t"], l.get("au")) for l in m.get("speak", {}).get("lines", [])]
        for t, au in cands:
            t = plain(t)
            if au and 4 <= len(t.split()) <= 14 and t not in seen:
                seen.add(t); out.append([t, au])
        pool[mid] = out
    return pool


def gloss(w):
    f = w.get("form")
    return "*(" + w["en"] + (", " + f if f and f != "-" else "") + ")*"


def gram_pools(ready):
    """session -> grammar topic and the ids of its self-contained grammar items (all in NL_Q).
    The review asks one of them each time the topic comes back, never the same one twice in a row."""
    out = {}
    for mid in ready:
        js = open(os.path.join(MODS, mid + ".js"), encoding="utf-8").read()
        m = json.loads(js[js.index("]=") + 2:].rstrip().rstrip(";"))
        if m.get("kind") == "les":
            ids = [f"{mid}.c{k}.{j}" for k, c in enumerate(m["chunks"]) for j in range(len(c["items"]))]
            ids += [f"{mid}.g.{k}" for k in range(len(m["practice"]))] + [f"{mid}.gr.{k}" for k in range(len(m.get("review", [])))]
            title = m["title"]
        else:
            G = m["gram"]
            ids = [f"{mid}.g.{k}" for k in range(len(G["items"]))] + [f"{mid}.c.{k}" for k in range(len(G.get("check", [])))]
            ids += [f"{mid}.gr.{k}" for k in range(len(G.get("review", [])))]
            title = G["title"]
        out[mid] = {"t": title, "ids": ids}
    return out


# Strands: grammar that must come back in EVERY daily review, not only when its topic is due (Alex, 2026-11-29:
# "the review doesn't bring back the perfectum or the past tense"). Each review asks one item per strand,
# from all finished sessions listed here, preferring items missed before. A later session joins a strand
# with "strand": "<name>" (module: inside "gram"; lesson: top level), e.g. l03 and l05 → imperfectum / perfectum.
STRANDS = {
    "perfectum": ("Perfectum (heb/ben + participle)", ["m02"]),
    "imperfectum": ("Imperfectum (past tense)", ["m05", "l01", "m06"]),
}


def strand_pools(ready, gp):
    out = {k: {"t": t, "ids": []} for k, (t, _) in STRANDS.items()}
    for mid in ready:
        m = json.load(open(os.path.join(CONTENT, mid + ".json"), encoding="utf-8"))
        names = [k for k, (_, ids) in STRANDS.items() if mid in ids]
        st = m.get("strand") or (m.get("gram") or {}).get("strand")
        if st:
            need(st in STRANDS, f"{mid}: unknown strand {st!r}; use {sorted(STRANDS)}")
            names.append(st)
        for k in set(names):
            out[k]["ids"] += gp[mid]["ids"]
        for k, pre in TENSE_PRE.items():
            out[k]["ids"] += [f"{mid}.{pre}.{i}" for i in range(len((m.get("tenses") or {}).get(k, [])))]
    return out


def word_forms(ready):
    """word -> the form its gap asks for; cards already in the review pick it up by word."""
    out = {}
    for mid in ready:
        js = open(os.path.join(MODS, mid + ".js"), encoding="utf-8").read()
        m = json.loads(js[js.index("]=") + 2:].rstrip().rstrip(";"))
        for w in m.get("words", []):
            if w.get("form"):
                out[w["nl"]] = w["form"]
    return out


def gloss_lex(ready):
    """content/gloss.json: the dictionary form of every underlined word, for "+ Add to my review" (Alex, 2026-12-13).
    Every underlined word in a built session needs an entry: nouns with de/het, verbs with example gaps in several tenses."""
    lex = json.load(open(os.path.join(CONTENT, "gloss.json"), encoding="utf-8"))
    lex.pop("_about", None)
    errs = []
    for k, e in lex.items():
        nl, en = e.get("nl", ""), e.get("en", "")
        if not nl or not en:
            errs.append(f"{k}: needs nl and en")
        if nl.split()[-1].lower() in en.lower().split():
            errs.append(f"{k}: the prompt gives the answer away")
        for v in e.get("vf", []):
            if len(v) != 3 or v[1] not in v[0] or v[2] not in ("present", "past", "participle"):
                errs.append(f"{k}: bad verb example {v}")
    used = set()
    for mid in ready:
        t = open(os.path.join(CONTENT, mid + ".json"), encoding="utf-8").read()
        for w, _ in re.findall(r"\{([^{}|]+)\|([^{}]+)\}", t):
            used.add(w.strip())
    for w in sorted(used - set(lex)):
        errs.append(f"underlined word '{w}' has no entry in content/gloss.json")
    if errs:
        raise Bad("gloss.json: " + "; ".join(errs))
    return {k: v for k, v in lex.items() if k in used}


def item_index(ready):
    """id -> current item fields, using the same ids the app gives exercises (so the error bank can refresh old wording)."""
    keep = ("t", "q", "o", "a", "x", "hint", "keep", "keepCap", "art")
    idx = {}
    for mid in ready:
        js = open(os.path.join(MODS, mid + ".js"), encoding="utf-8").read()
        m = json.loads(js[js.index("]=") + 2:].rstrip().rstrip(";"))
        groups = []
        if m.get("kind") == "les":
            groups += [(f"{mid}.c{k}.", c["items"]) for k, c in enumerate(m["chunks"])]
            groups.append((f"{mid}.g.", m["practice"]))
            groups.append((f"{mid}.gr.", m.get("review", [])))
            groups += [(f"{mid}.{pre}.", (m.get("tenses") or {}).get(k, [])) for k, pre in TENSE_PRE.items()]
        else:
            groups += [(f"{mid}.g.", m["gram"]["items"]), (f"{mid}.c.", m["gram"].get("check", [])),
                       (f"{mid}.gr.", m["gram"].get("review", [])), (f"{mid}.p.", m.get("personal", [])), (f"{mid}.r.", m["read"]["qs"]), (f"{mid}.l.", m["listen"]["qs"])]
            groups += [(f"{mid}.{pre}.", (m.get("tenses") or {}).get(k, [])) for k, pre in TENSE_PRE.items()]
        for pre, items in groups:
            for k, it in enumerate(items):
                idx[pre + str(k)] = {f: it[f] for f in keep if f in it}
                if it.get("vars"):
                    idx[pre + str(k)]["vars"] = [{f: v[f] for f in keep if f in v} for v in it["vars"]]
        # the words step: odd items are gaps, even ones recall (same rule as the app); lesson past cards ask for the singular
        for k, w in enumerate(m.get("words", [])):
            cz = w.get("cz")
            if k % 2 and cz and cz in w["ex"]:
                idx[f"{mid}.w.{k}"] = {"t": "type", "q": "**" + w["ex"].replace(cz, "_____", 1) + "**\n\n" + gloss(w), "a": [cz]}
            elif w["en"].startswith("past of ") and len((w.get("say") or "").split(", ")) == 3:
                F = w["say"].split(", ")
                gl = re.sub(r"^past of \S+\s*", "", w["en"])
                idx[f"{mid}.w.{k}"] = {"t": "type", "q": "Past of **" + F[0] + "**, singular: **ik / jij / hij / zij** _____\n\n*" + gl + "*", "a": [F[1]]}
            # the word behind the exercise: a mistake on it comes back in one of the word's other sentences
            idx.setdefault(f"{mid}.w.{k}", {"t": "type", "q": "In Dutch: **" + w["en"] + "**", "a": [w["nl"]], "art": True})["wd"] = w["nl"]
        for k, w in enumerate(m.get("preps", [])):
            idx[f"{mid}.pr.{k}"] = {"wd": w["nl"]}
    return idx


def word_more(ready):
    """word -> extra sentences [[sentence, gap, form], …]; cards already in the review pick them up by word."""
    out = {}
    for mid in ready:
        m = json.load(open(os.path.join(CONTENT, mid + ".json"), encoding="utf-8"))
        for w in m.get("words", []) + m.get("preps", []):
            if w.get("more"):
                out[w["nl"]] = w["more"]
    return out


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    audio = "--check" not in sys.argv
    cache = json.load(open(CACHE_F)) if os.path.exists(CACHE_F) else {}
    allm = sorted(f[:-5] for f in os.listdir(CONTENT) if re.fullmatch(r"[ml]\d\d\.json", f))
    bad = 0
    for mid in (args or allm):
        try:
            build(mid, cache, audio)
        except Bad as e:
            print(f"{mid}: ERROR {e}")
            bad += 1
    if audio:
        json.dump(cache, open(CACHE_F, "w"), indent=0, sort_keys=True)
    ready = sorted(f[:-3] for f in os.listdir(MODS) if re.fullmatch(r"[ml]\d\d\.js", f))
    with open(os.path.join(MODS, "ready.js"), "w", encoding="utf-8") as f:
        f.write("window.NL_READY=%s;\n" % json.dumps(ready))
        f.write("/* dictation pool: sentences with audio, used to vary dictation mistakes in the review */\n")
        f.write("window.NL_POOL=%s;\n" % json.dumps(dict_pool(ready), ensure_ascii=False, separators=(",", ":")))
        f.write("/* current text of every exercise by id: mistakes already in the review show the latest wording */\n")
        f.write("window.NL_Q=%s;\n" % json.dumps(item_index(ready), ensure_ascii=False, separators=(",", ":")))
        f.write("/* the form a word's gap asks for (past, participle, plural…), for cards already in the review */\n")
        f.write("window.NL_WF=%s;\n" % json.dumps(word_forms(ready), ensure_ascii=False, separators=(",", ":")))
        f.write("/* extra sentences per word: its review card rotates through them (Alex, 2026-12-19) */\n")
        f.write("window.NL_WX=%s;\n" % json.dumps(word_more(ready), ensure_ascii=False, separators=(",", ":")))
        f.write("/* underlined words in texts -> dictionary form, for adding them to the review */\n")
        try:
            f.write("window.NL_GL=%s;\n" % json.dumps(gloss_lex(ready), ensure_ascii=False, separators=(",", ":")))
        except Bad as e:
            print(f"ERROR {e}")
            bad += 1
        f.write("/* grammar review deck: topic per session + the items it asks from */\n")
        gp = gram_pools(ready)
        f.write("window.NL_GP=%s;\n" % json.dumps(gp, ensure_ascii=False, separators=(",", ":")))
        f.write("window.NL_ST=%s;\n" % json.dumps(strand_pools(ready, gp), ensure_ascii=False, separators=(",", ":")))
    # verb drill (Alex, 2026-12-16): content/verbs.json -> modules/verbs.js
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import verbs
    try:
        n = len(verbs.write(set().union(*GATE_FORMS.values())))
        print(f"verbs: ok ({n} verbs)")
    except verbs.VerbError as e:
        print(f"verbs: ERROR {e}")
        bad += 1
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
