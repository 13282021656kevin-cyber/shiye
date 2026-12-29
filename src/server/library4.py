"""Local, opt-in, read-only projections of registered Obsidian vaults."""

import os, re, json, difflib
from pathlib import Path
import vault as v
from vault import require, kb, digest, read, pref, settings, ROOT, fcntl
from layout import APP, DATA, overlaps, managed, RUN_LOCK

REGISTRY = Path.home() / ".config/obsidian/obsidian.json"
EXT = "@vault/"
metadata = {}


def registered():
    try:
        entries = json.loads(REGISTRY.read_text())["vaults"]
        result = {}
        for key, item in entries.items():
            base = Path(item["path"])
            if not re.fullmatch(r"[A-Za-z0-9_-]+", key) or not base.is_absolute():
                continue
            if base == Path.home() or any(
                overlaps(base.resolve(), p) for p in (ROOT, APP, DATA)
            ):
                continue
            if base.resolve() != base or not (base / ".obsidian").is_dir():
                continue
            result[key] = base
        return result
    except (OSError, KeyError, ValueError, TypeError):
        return {}


def enabled(key):
    base = registered().get(key)
    require(
        base and pref().get("libraries", {}).get(key) == str(base),
        "外库未接入或位置已改变，请核对后重连",
    )
    return base


def switch(key, on):
    items = pref().get("libraries", {})
    if on:
        require(key in registered(), "请选择本机 Obsidian 已登记的库")
        items[key] = str(registered()[key])
    else:
        items.pop(key, None)
    settings(libraries=items)
    metadata.clear()


def safe(base, rel):
    path = base / rel
    require(
        rel.parts
        and not rel.is_absolute()
        and not any(x.startswith(".") or x == "node_modules" for x in rel.parts)
        and rel.suffix.lower() == ".md"
        and rel.name.lower() not in ("agents.md", "claude.md", "skill.md")
        and path.resolve() == path
        and path.is_file()
        and path.stat().st_size <= 2_000_000,
        "只能读取外库内的普通 Markdown 笔记（2 MB 内）",
    )
    return path


def external(path):
    prefix, key, name = str(path).split("/", 2)
    require(prefix == "@vault", "外库路径错误")
    return safe(enabled(key), Path(name)).read_bytes()


def fields(p, text):
    front, _, body = (
        text[4:].partition("\n---\n") if text.startswith("---\n") else ("", "", "")
    )
    if not _:
        body = text
    h = re.search(r"^# (.+)$", body, re.M)
    y = re.search(r"^title:\s*(.+)$", front, re.M)
    title = y[1].strip(" '\"") if y else h[1].strip() if h else p.stem
    summary = re.sub(
        r"https?://[^\s)]+|^.*(?:搜索结果|精确匹配|调研日期).*?$|^#{1,6} .+$",
        "",
        body,
        flags=re.M,
    )
    summary = re.sub(r"\[([^\]]+)\]\(\)", "\\1", summary)
    summary = re.sub(r"[\s#>*|\[\]]+", " ", summary).strip()[:155]
    kind = (
        "analysis"
        if re.search(
            "论文|实验复算|原文核对|综述|调研日期|arxiv", title + body[:450], re.I
        )
        else "thought"
        if re.search("是不是|能否|如何|[？?]", title)
        else v.guess(p.stem, text)
    )
    return dict(title=title, category=kind, summary=summary)


def sources():
    libraries = []
    notes = []
    keys = set()
    linked = pref().get("libraries", {})
    roots = registered()
    for key, base in roots.items():
        on = linked.get(key) == str(base)
        info = dict(
            id=key, name=base.name, path=str(base), enabled=on, count=0, skipped=0
        )
        libraries.append(info)
        if not on:
            continue

        def skip(_):
            info["skipped"] += 1

        for d, dirs, names in os.walk(base, onerror=skip):
            dirs[:] = [
                n
                for n in dirs
                if not n.startswith(".")
                and n != "node_modules"
                and not (Path(d) / n).is_symlink()
            ]
            for name in sorted(names):
                if name.startswith(".") or not name.lower().endswith(".md"):
                    continue
                rel = (Path(d) / name).relative_to(base)
                ident = EXT + key + "/" + str(rel)
                try:
                    p = safe(base, rel)
                    st = v.stamp(p)
                    if ident not in metadata or metadata[ident][0] != st:
                        raw = p.read_bytes()
                        text = raw.decode("utf-8-sig").replace("\r\n", "\n")
                        metadata[ident] = (
                            st,
                            dict(
                                path=ident,
                                external=key,
                                library=base.name,
                                origin=str(rel),
                                stem=p.stem,
                                modified=st // 1000000,
                                rev=digest(raw),
                                size=len(text.strip()),
                                editable=False,
                                topic="",
                                kind="外库",
                                refs=list(
                                    dict.fromkeys(
                                        r.split("#")[0].removesuffix(".md")
                                        for r in kb.LINK.findall(text)
                                    )
                                ),
                                **fields(p, text),
                            ),
                        )
                    keys.add(ident)
                    if metadata[ident][1]["size"]:
                        notes.append(metadata[ident][1])
                        info["count"] += 1
                except (ValueError, OSError):
                    skip(None)
    for k in list(metadata):
        if k not in keys:
            del metadata[k]
    for key, base in linked.items():
        if key not in roots:
            libraries.append(
                dict(
                    id=key,
                    name=Path(base).name,
                    path=base,
                    enabled=True,
                    offline=True,
                    count=0,
                    skipped=0,
                )
            )
    return notes, libraries


def read_any(path):
    if str(path).startswith(EXT):
        return external(path).decode("utf-8-sig")
    return read(path)


def article(topic, path, rev):
    d = kb.load(topic)
    kb.check(d)
    old = kb.prior_article(d)
    require(
        old and old["path"] == path and old["sha256"] == rev,
        "已有新版，请在最新版本上合并修改。原稿和草稿均保留。",
    )
    return d


def compare(a, b):
    def lines(p):
        s = read(p)
        return re.sub(r"^---\n.*?\n---\n", "", s, flags=re.S).strip().splitlines()

    return "\n".join(
        difflib.unified_diff(
            lines(a),
            lines(b),
            fromfile=Path(a).stem,
            tofile=Path(b).stem,
            n=1,
            lineterm="",
        )
    )


def promote(x):
    with managed(RUN_LOCK).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        d = article(x["topic"], x["path"], x["rev"])
        require(x.get("checked") is True, "请确认已核对原稿和证据")
        note = x["reason"].strip()
        require(1 <= len(note) <= 1000, "请写明修改原因，最多 1000 字")
        text = x["body"].strip()
        require(
            0 < len(text) <= 120000
            and re.match(r"^# [^\n]+\n", text)
            and "\n---修订说明---\n" not in text,
            "请检查标题、正文和分隔符",
        )
        refs = kb.refs(d, text)
        require(refs, "需要保留至少一个实际来源引用")
        links = "　".join(kb.link(s) for s in d["sources"] if s["id"] in refs)
        summary = "# 编辑修订\n\n" + note + "\n\n## 核对的资料\n\n" + links
        kb.save(d, "update", text + "\n---修订说明---\n" + summary)
        kb.check(d)
        return kb.prior_article(d)["path"]


def lineage(files):
    by = {f["path"]: f for f in files}
    batches = {
        doc["path"]: r["id"]
        for r in v.runs()
        for doc in r["docs"]
        if doc["kind"] == "文章"
    }
    accepted = pref().get("approved", {})
    for d in v.states():
        run = ""
        last = None
        for s in d["sources"]:
            if s["path"] in by:
                by[s["path"]].update(origin=s["origin"], category=s["kind"])
        for x in d["outputs"]:
            p = x["path"]
            f = by.get(p)
            if x["stage"] in ("write", "update"):
                run = batches.get(p, run)
                if f:
                    f.update(
                        batch=run,
                        automatic=p in batches,
                        previous=last["path"] if last else "",
                        approved=accepted.get(p) == f["rev"],
                    )
                last = f
            if x["stage"] == "delta" and last:
                last["delta"] = p


def approve(x):
    article(x["topic"], x["path"], x["rev"])
    require(x.get("checked") is True, "请确认定稿")
    a = pref().get("approved", {})
    a[x["path"]] = x["rev"]
    settings(approved=a)


def terms(s):
    s = re.sub(r"https?://\S+", "", s.lower())
    return set(re.findall("[a-z][a-z0-9-]{2,}", s) + re.findall(r"(?=([一-鿿]{2}))", s))


def statement(line, question=False):
    """Keep the substantive sentence, dropping review labels and formatting."""
    parts = [
        x.strip("。 •·#*　") for x in re.split(r"[。！？?]", line.replace("**", ""))
    ]
    useful = [x for x in parts if len(x) >= 7]
    if question:
        for x in useful:
            if re.search(
                "如何|能否|是否|待验证|待核实|尚缺|需要验证|待查|哪个更优|有何|为什么",
                x,
            ):
                return x + "？" if x + "？" in line or x + "?" in line else x
    return useful[0] if useful else ""


def suggestions(files):
    """Local leads only. Surface questions and contrasting excerpts without asserting a contradiction."""
    pool = []
    seen = set()
    seeds = []
    result = []
    # Prefer original files over their archived copies. A copied note is not new evidence.
    first_seen = {}
    originals = {}
    for f in files:
        rev = f["rev"]
        first_seen[rev] = min(first_seen.get(rev, f["modified"]), f["modified"])
        if f.get("external") or f["kind"] == "收件箱" and rev not in originals:
            originals[rev] = f
    for f in sorted(files, key=lambda f: -f["modified"]):
        f = originals.get(f["rev"], f)
        if len(pool) >= 320:
            break
        if (
            f["rev"] in seen
            or f["kind"]
            not in (
                "外库",
                "收件箱",
                "原始资料",
                "个人思考",
                "论文解读",
                "核查",
                "批注",
                "笔记",
            )
            or f["size"] < 25
            or f["stem"] == "工作台"
            or f["path"].startswith("07-Guide/")
        ):
            continue
        try:
            body = read_any(f["path"])[:25000]
        except (OSError, ValueError):
            continue
        if (
            "虚构" in body[:550]
            or "TODO: define" in body
            or f["stem"].lower() == "readme"
        ):
            continue
        seen.add(f["rev"])
        body = re.sub(r"^---\s*\n.*?\n---\s*\n", "", body, flags=re.S)
        clean = re.sub(r"\[\[[^\]]+\]\]|https?://\S+", "", body)
        lines = [x.strip(" >*#-\t") for x in clean.splitlines() if len(x.strip()) > 5]
        token = terms(clean[:3000])
        pool.append((f, token, lines))
        for line in list(dict.fromkeys([f["title"]] + lines)):
            if (
                re.search(
                    r"如何|[?？]|能否|是否|待验证|待核实|尚缺|需要验证|待查|哪个更优|有何|为什么",
                    line,
                )
                and 7 <= len(line) <= 165
            ):
                q = re.sub(
                    r"^(代表|争议焦点|争议|须纠正|待验证|开放问题|交叉审查|与替代表述|编辑核查)[。:： ·　]*",
                    "",
                    line.replace("**", ""),
                )
                if re.search("[?？]", q):
                    q = re.split("[?？]", q)[0] + "？"
                else:
                    q = statement(q, True)
                if len(q) > 95 or re.search("建议写成|建议改为|建议补|与替代表述", q):
                    continue
                if len(q) < 7:
                    continue
                if q.startswith(("如何", "能否", "是否", "为什么")) and not re.search(
                    "[?？]", q
                ):
                    q += "？"
                elif not re.search("[?？]", q):
                    q = "如何验证「" + q + "」？"
                seeds.append(
                    (
                        f,
                        token,
                        q,
                        "核查追问" if f["kind"] in ("核查", "批注") else "笔记提问",
                    )
                )
        if f["kind"] in ("原始资料", "论文解读", "外库", "收件箱") and re.search(
            r"相比|局限|争议|优势|反例|消融|差异", clean
        ):
            seeds.append(
                (
                    f,
                    token,
                    "关于「"
                    + f["title"][:48]
                    + "」，哪些证据支持当前判断，哪些条件会使它失效？",
                    "对照线索",
                )
            )
    # Look for matched subjects with opposing qualifications, without inferring causality.
    limits = re.compile(
        "未必|不足以|不能|无法|未能|不确定|未证|未验证|不同|未复现|限制|仅限"
    )
    claims = re.compile("可以|提升|提高|有效|有助|显著|降低|减少|更好|超过|成功率|能否")
    negatives = []
    positives = []
    for f, t, lines in pool[:240]:
        for line in lines[:65]:
            if not 12 <= len(line) <= 190:
                continue
            if limits.search(line):
                negatives.append((f, line, terms(line)))
            elif claims.search(line):
                positives.append((f, line, terms(line)))
    for f, line, words in positives[:150]:
        partner = max(
            (
                (len(words & w), g, quote)
                for g, quote, w in negatives[:220]
                if f["rev"] != g["rev"]
            ),
            default=None,
            key=lambda pair: pair[0],
        )
        if not partner or partner[0] < 5:
            continue
        _, g, quote = partner
        claim = statement(line)
        if (
            not claim
            or not claims.search(claim)
            or len(terms(claim) & terms(quote)) < 5
        ):
            continue
        q = (
            "「"
            + claim[:68]
            + ("…" if len(claim) > 68 else "")
            + "」在哪些条件下需要再核实？"
        )
        result.append(
            dict(
                id="idea-" + digest((q + g["rev"]).encode())[:16],
                question=q,
                kind="可能分歧",
                origin=f["path"],
                excerpt=line,
                prior="",
                related=[
                    dict(
                        path=g["path"],
                        excerpt=quote,
                        terms=sorted(terms(quote) & words)[:4],
                    )
                ],
                rank=12 + min(6, partner[0] / 2),
            )
        )
    used = set()
    previous = sorted(
        (z for z in files if z["kind"] == "文章"), key=lambda z: -z["modified"]
    )
    mentions = {}
    for z in previous:
        for ref in z["refs"]:
            mentions.setdefault(ref, z)
    priorByRev = {}
    for w in files:
        if w["kind"] == "外库" or w["stem"] not in mentions:
            continue
        prior = mentions[w["stem"]]
        if (
            w["rev"] not in priorByRev
            or prior["modified"] > priorByRev[w["rev"]]["modified"]
        ):
            priorByRev[w["rev"]] = prior
    evidence = {f["path"] for f, _, _ in pool if f["kind"] not in ("核查", "批注")}
    candidate_sets = {
        f["path"]: [terms(x) for x in lines[:100]] for f, _, lines in pool
    }
    for f, t, q, label in seeds[:160]:
        if q in used:
            continue
        used.add(q)
        qt = terms(q)
        matches = []
        for g, u, lines in pool:
            if f["rev"] == g["rev"] or not lines:
                continue
            common = qt & u
            score = len(common) * 2 + len(t & u) / max(1, len(t | u)) * 12
            if score < 1.8:
                continue
            snippet = max(
                zip(lines, candidate_sets[g["path"]]),
                key=lambda row: len(row[1] & qt)
                + 0.4 * bool(re.search("但|局限|未|不确定|不足", row[0])),
            )[0]
            matches.append(
                (
                    score,
                    g["path"],
                    snippet[:135],
                    sorted(common, key=lambda x: (-len(x), x))[:4],
                    first_seen[g["rev"]],
                )
            )
        matches.sort(key=lambda r: -r[0])
        chosen = matches[:3]
        if not chosen:
            continue
        prior = priorByRev.get(f["rev"])
        if prior and any(m[1] in evidence and m[4] > prior["modified"] for m in chosen):
            label = "新材料复查"
        if label == "对照线索":
            claims = [
                line
                for line in next(lines for g, u, lines in pool if f is g)
                if re.search(
                    "局限|难以|无法|未能|不确定|差异|⚠|争议|但|却|未给|不能", line
                )
            ]
            if claims and len(claims[0]) <= 68:
                q = "如何核实「" + claims[0].replace("**", "") + "」的适用范围？"
        result.append(
            dict(
                id="idea-" + digest((q + f["rev"]).encode())[:16],
                question=q,
                kind=label,
                origin=f["path"],
                prior=prior["path"] if prior else "",
                related=[dict(path=m[1], excerpt=m[2], terms=m[3]) for m in chosen],
                rank=chosen[0][0] + (8 if f["category"] == "thought" else 0),
            )
        )
    chosen = []
    freq = {}
    for item in sorted(result, key=lambda x: -x["rank"]):
        if freq.get(item["origin"], 0) >= 5:
            continue
        words = terms(item["question"])
        if any(
            len(t & words) / max(1, min(len(t), len(words))) > 0.71 for t, _ in chosen
        ):
            continue
        chosen.append((words, item))
        freq[item["origin"]] = freq.get(item["origin"], 0) + 1
        if len(chosen) >= 30:
            break
    return [item for _, item in chosen]
