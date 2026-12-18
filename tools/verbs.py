"""Verb drill (Alex, 2026-12-16): content/verbs.json -> modules/verbs.js (window.NL_VB).

Each verb lists its present forms and, for irregular verbs, its past and participle. Regular forms are worked out
here ('t kofschip), so a typo in the data can't slip through. Each sentence ("clause") is turned into four shapes,
used as the verb gets easier: 0 plain, 1 inversion (adverbial first), 2 yes/no question, 3 bijzin (dat-clause).
Each shape has the present-tense prompt and every accepted imperfectum and perfectum answer."""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PREFIX = ("be", "ge", "her", "ont", "ver")
KOF = set("tkfschp")
GE_ANYWAY = {"bellen"}  # looks like be- + verb, but isn't
PREPS = {"op", "aan", "met", "voor", "naar", "bij", "in", "over", "om", "van", "uit", "tegen", "door", "langs", "tijdens", "na", "onder"}
AUX = {"h": {"1": "heb", "2": "hebt", "2i": "heb", "3": "heeft", "p": "hebben"},
       "z": {"1": "ben", "2": "bent", "2i": "ben", "3": "is", "p": "zijn"}}
REFL = {"1": "me", "2": "je", "3": "zich", "1p": "ons", "2p": "je", "3p": "zich"}
MAINS = ["Ze vertelt dat", "Het klopt dat", "Wist je dat", "Mijn buurvrouw zegt dat"]


class VerbError(Exception):
    pass


def core_of(e):
    inf = e["v"].replace("zich ", "")
    if e.get("sep"):
        if not inf.startswith(e["sep"]):
            raise VerbError(f"{e['v']}: infinitive doesn't start with its particle {e['sep']}")
        inf = inf[len(e["sep"]):]
    return inf


def regular(e):
    core = core_of(e)
    ik = e["pr"].split(",")[0]
    stem = core[:-2] if core.endswith("en") else core
    te = not stem.endswith(("v", "z")) and (ik[-1] in KOF or ik.endswith("ch"))
    suf = "te" if te else "de"
    ps = [ik + suf, ik + suf + "n"]
    ge = "" if core.startswith(PREFIX) and core not in GE_ANYWAY else "ge"
    pp = e.get("sep", "") + ge + ik + ("" if ik.endswith(("t", "d")) else ("t" if te else "d"))
    return ps, pp


def forms(e):
    pr = e["pr"].split(",")
    if len(pr) == 3:
        pr = [pr[0], pr[1], pr[1], pr[2]]
    if len(pr) != 4:
        raise VerbError(f"{e['v']}: pr needs 3 or 4 forms")
    rps, rpp = regular(e)
    ps = e["ps"].split(",") if e.get("ps") else rps
    pp = e["pp"] or rpp
    irr = ps != rps or pp != rpp
    return {"ik": pr[0], "jij": pr[1], "hij": pr[2], "pl": pr[3], "ps": ps, "pp": pp, "irr": irr}


def cap(s):
    if s.startswith("'s "):
        return "'s " + s[3].upper() + s[4:]
    return s[0].upper() + s[1:]


def join(*parts):
    return re.sub(r"\s+", " ", " ".join(p for p in parts if p)).strip()


def expand(e, F, k, clause):
    parts = clause.split("|") + [""] * 6
    su, p, mid, x, front, aux = [s.strip() for s in parts[:6]]
    if p not in REFL:
        raise VerbError(f"{e['v']}: clause {clause!r}: person must be one of {list(REFL)}")
    pl = p.endswith("p")
    num = "p" if pl else p
    sep, refl = e.get("sep", ""), (REFL[p] if e.get("refl") else "")
    auxes = list(aux or e["aux"])
    if any(a not in "hz" for a in auxes):
        raise VerbError(f"{e['v']}: aux must be h, z or hz")

    def pres(inv):
        return F["pl"] if pl else F["ik"] if p == "1" or (p == "2" and inv) else F["jij"] if p == "2" else F["hij"]

    past = F["ps"][1] if pl else F["ps"][0]

    def auxf(a, inv):
        return AUX[a]["2i" if p == "2" and inv else num]

    # x = a phrase that may stand before or after the last verb part ("een cadeau (voor mijn zus) gekocht (voor mijn zus)")
    if not x:  # a final prepositional phrase may also follow the last verb: "Ik heb lang gewacht op de bus"
        w = mid.split()
        i = min([k for k, t in enumerate(w) if t in PREPS] or [-1])
        if i >= 0:
            mid, x = " ".join(w[:i]), " ".join(w[i:])
    tails = [(x, "")] + ([("", x)] if x else [])
    if sep and x:
        tails.reverse()  # "Ik meld me aan voor een cursus" reads better than "…voor een cursus aan"
    out = []
    main = [m for m in MAINS if not (m.startswith("Wist je") and su in ("je", "jij"))][k % 3]
    subj_alts = [su] + (["wij"] if su == "we" else ["we"] if su == "wij" else [])
    for shape in range(4):
        if shape == 1 and not front:
            continue
        if shape == 2 and p in ("1", "1p"):
            continue
        q, imp, perf = None, [], []
        for si, s in enumerate(subj_alts):
            for xin, xout in tails:
                def mainc(v, end, inv, frontfirst):
                    if frontfirst:
                        return join(cap(front), v, s, refl, mid, xin, end, xout)
                    if inv:
                        return join(cap(v), s, refl, front, mid, xin, end, xout)
                    return join(cap(s), v, refl, front, mid, xin, end, xout)
                inv = shape in (1, 2)
                ff = shape == 1
                stop = "?" if shape == 2 else "."
                if shape < 3:
                    pq = mainc(pres(inv), sep, inv, ff) + stop
                    pi = [mainc(past, sep, inv, ff) + stop]
                    pp = [mainc(auxf(a, inv), F["pp"], inv, ff) + stop for a in auxes]
                else:
                    sub = lambda v: join(main, s, refl, front, mid, xin, v, xout) + ("?" if main.startswith("Wist") else ".")
                    pq = sub(sep + pres(False))
                    pi = [sub(sep + past)]
                    pp = []
                    for a in auxes:
                        pp += [sub(auxf(a, False) + " " + F["pp"]), sub(F["pp"] + " " + auxf(a, False))]
                if q is None:
                    q = pq
                imp += pi
                perf += pp
        out.append({"lv": shape, "q": q, "i": list(dict.fromkeys(imp)), "p": list(dict.fromkeys(perf))})
    return out


def build(gate_forms=None):
    src = json.load(open(os.path.join(ROOT, "content", "verbs.json"), encoding="utf-8"))
    out, seen = [], set()
    for e in src["verbs"]:
        if e["v"] in seen:
            raise VerbError(f"{e['v']}: listed twice")
        seen.add(e["v"])
        F = forms(e)
        # separable verbs show the particle in the past (Alex, 2026-12-18): maakte schoon, meldde zich aan
        past = lambda f: f + (" zich" if e.get("refl") else "") + " " + e["sep"] if e.get("sep") else f
        if F["irr"] and not e.get("ps") and not e.get("pp"):
            raise VerbError(f"{e['v']}: irregular but no forms given")
        if gate_forms and e["src"] in ("l01", "l03") and F["ps"][0] not in gate_forms:  # (reden is left out of the gate list: it is also a noun)
            raise VerbError(f"{e['v']}: past {F['ps']} doesn't match the forms taught in {e['src']}")
        if len(e["cl"]) < 3:
            raise VerbError(f"{e['v']}: needs at least 3 sentences")
        sh = []
        for k, c in enumerate(e["cl"]):
            sh += [dict(s, c=k) for s in expand(e, F, k, c)]
        aux = "heeft" if e["aux"] == "h" else "is" if e["aux"] == "z" else "heeft/is"
        inf = [e["v"]] + ([e["v"].replace("zich ", "")] if e.get("refl") else [])
        out.append({"v": e["v"], "en": e["en"], "inf": inf, "ps": F["ps"], "pp": F["pp"], "aux": e["aux"],
                    "sep": e.get("sep", ""), "refl": bool(e.get("refl")), "irr": F["irr"], "grp": e.get("grp", ""),
                    "src": e["src"], "fb": bool(e.get("fb")),
                    "forms": f"{e['v']} – {past(F['ps'][0])}, {past(F['ps'][1])} – {aux} {F['pp']}", "sh": sh})
    return out


def write(gate_forms=None):
    data = build(gate_forms)
    with open(os.path.join(ROOT, "modules", "verbs.js"), "w", encoding="utf-8") as f:
        f.write("window.NL_VB=" + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
    return data


if __name__ == "__main__":
    import sys
    d = build()
    for e in d:
        if not sys.argv[1:] or e["v"] in sys.argv[1:]:
            print(e["forms"], "| irr" if e["irr"] else "")
            if sys.argv[1:]:
                for s in e["sh"]:
                    print("  ", s["lv"], s["q"], "\n      I:", s["i"], "\n      P:", s["p"])
