"""Local Markdown store. Originals and generated versions are immutable."""

from pathlib import Path
import os, sys, json, time, re, io, zipfile, subprocess, base64, threading, fcntl
from xml.etree import ElementTree

V = Path(__file__).resolve().parent
sys.path[:0] = [
    str(V.parent),
    str(V.parent / "research"),
]
from layout import VAULT, DATA, managed, RUN_LOCK
import kb

ROOT = VAULT
sys.path.append(str(managed(DATA / "runtime/packages")))
from kb import require, local, write, write_state, digest
from engine import RUNS, readrun

LOCAL = managed(DATA / "local")
LOCK = threading.RLock()
PREF = managed(LOCAL / "prefs.json")


def pref():
    return {
        "interval": 24,
        "favorites": [],
        "hidden": [],
        "dismissed": [],
        "auto": [],
        **(json.loads(PREF.read_text()) if PREF.exists() else {}),
    }


def settings(**update):
    with LOCK:
        write_state(PREF, json.dumps(dict(pref(), **update), ensure_ascii=False), True)


def stamp(p):
    return p.stat().st_mtime_ns


def readjson(p, default=None):
    try:
        return json.loads(managed(p).read_text())
    except (FileNotFoundError, ValueError):
        return default


def states():
    return [kb.load(p.stem) for p in sorted(kb.STATE.glob("*.json"))]


def runs():
    return [
        readrun(p.stem) for p in sorted(RUNS.glob("*.json"), key=stamp, reverse=True)
    ]


def latest(r):
    return {a["path"]: r["topic"] for a in r["agents"] if a.get("path")}


def editable(p):
    return p.parts[0] == "00-Inbox"


def markdown(p):
    p = local(p)
    require(
        all(x and not x.startswith(".") for x in p.parts)
        and p.suffix.lower() in [".md", ".txt"]
        and p.name != "AGENTS.md",
        "只允许阅读库内的 Markdown 或文本笔记",
    )
    return p


def checked(p):
    p = markdown(p)
    require(editable(p), "原始快照和历史成果只读，编辑请另存草稿")
    return p


def docname(s):
    s = re.sub(r'[\\/:*?"<>|#\[\]\x00-\x1f]', "-", s.strip()).strip(". ")
    require(
        1 <= len(s) <= 75
        and s.lower() not in ("agents", "agents.override", "claude", "skill"),
        "笔记名称无效，请修改后重试",
    )
    return s


def read(p):
    return markdown(p).read_text(encoding="utf-8-sig", errors="replace")


def newnote(title, body, folder=""):
    require(
        isinstance(body, str) and 0 < len(body.encode()) <= 2_000_000,
        "笔记为空或超过 2 MB",
    )
    where = Path("00-Inbox") / (docname(folder) if folder else "")
    p = checked(where / (docname(title) + ".md"))
    if p.exists():
        raise ValueError("同名笔记已存在，请修改名称")
    write(p, body)
    return str(p)


def revise(path, body, rev):
    p = checked(path)
    require(
        digest(p.read_bytes()) == rev,
        "笔记在其他窗口发生变化，请先复制修改内容，再重新打开原文",
    )
    require(
        isinstance(body, str) and 0 < len(body.encode()) <= 2_000_000,
        "笔记为空或超过 2 MB",
    )
    write_state(LOCAL / "revisions" / (rev + ".bak"), p.read_bytes(), True)
    write(p, body, True)


def apply(topic, pairs):
    require(isinstance(pairs, list) and 0 < len(pairs) <= 100, "请勾选 1 到 100 条资料")
    with managed(RUN_LOCK).open("a") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        d = kb.load(topic)
        kb.ensure_snapshots(d)
        n = len(d["sources"])
        for x in pairs:
            p = checked(x["path"])
            require(x["kind"] in ("source", "thought") and p.is_file(), "无效资料")
            require(
                read(p).strip() and digest(p.read_bytes()) == x["rev"],
                "资料为空或已修改，请刷新后重试",
            )
        batch = [
            (checked(x["path"]), checked(x["path"]).read_bytes(), x["kind"])
            for x in pairs
        ]
        require(
            all(digest(b) == x["rev"] for (_, b, _), x in zip(batch, pairs)),
            "笔记已更新",
        )
        kb.ingest_batch(d, batch)
        return len(d["sources"]) - n


def extract(name, raw):
    require(len(raw) <= 12 * 1024**2, "文件大于 12 MB")
    ext = Path(name).suffix.lower()
    if ext in [".txt", ".md", ".csv", ".markdown"]:
        try:
            body = raw.decode("utf-8-sig")
        except UnicodeError:
            body = raw.decode("gb18030")
    elif ext == ".pdf":
        proc = subprocess.run(
            ["/usr/bin/pdftotext", "-enc", "UTF-8", "-", "-"],
            input=raw,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=18,
        )
        require(proc.returncode == 0, "无法读取 PDF，检查加密或文件格式")
        body = "\n\n".join(
            "## 第 %d 页\n\n%s" % (i, t.strip())
            for i, t in enumerate(proc.stdout.decode().split("\f"), 1)
            if t.strip()
        )
    elif ext == ".docx":
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            require(
                z.getinfo("word/document.xml").file_size < 10_000_000, "DOCX 正文过大"
            )
            src = z.read("word/document.xml")
            require(b"<!DOCTYPE" not in src, "不支持此文档格式")
            root = ElementTree.fromstring(src)
            body = "\n\n".join(
                "".join(t.text or "" for t in par.iterfind(".//{*}t"))
                for par in root.iterfind(".//{*}p")
            )
    else:
        raise ValueError("支持 MD、TXT、CSV、PDF、DOCX")
    require(
        "\0" not in body and body.strip() and len(body.encode()) <= 2_000_000,
        "未提取到文字或正文过大，扫描件请先做 OCR",
    )
    return body


def guess(name, body):
    return (
        "thought"
        if re.search(
            "我的|我认为|我想|随想|随记|笔记|日记|群聊|个人|感想|感悟|灵感|心得|复盘|想法|我觉得",
            name + " " + body[:200],
        )
        else "source"
    )


def upload(name, b64, kind="auto"):
    raw = base64.b64decode(b64, validate=True)
    title = docname(Path(name).stem)
    ext = Path(name).suffix.lower()
    text = extract(name, raw)
    body = text
    if ext in [".pdf", ".docx", ".csv"]:
        asset = Path("00-Inbox/附件") / (digest(raw)[:16] + ext)
        if not local(asset).exists():
            write(asset, raw)
        body = f"# {title}\n\n[原件]({asset.relative_to('00-Inbox')})\n\n" + text
    for i in range(1000):
        label = title[:70] + (f" {i + 1}" if i else "")
        target = checked(Path("00-Inbox") / (label + ".md"))
        if not target.exists():
            newnote(label, body)
            break
        if target.read_text() == body:
            break
    else:
        raise ValueError("文件名重复过多")
    return dict(
        path=str(target),
        kind=guess(title, text) if kind == "auto" else kind,
        rev=digest(target.read_bytes()),
    )


cache = {}


def catalog():
    import library4

    meta = {}
    topics = []
    for d in states():
        t = d["topic"]
        topics.append(
            dict(name=t, sources=len(d["sources"]), outputs=len(d["outputs"]))
        )
        for x in d["sources"]:
            meta[x["path"]] = (
                t,
                {"source": "原始资料", "thought": "个人思考", "analysis": "论文解读"}[
                    x["kind"]
                ],
            )
            if x["origin"].startswith("00-Inbox/"):
                meta[x["origin"]] = (t, "收件箱")
        meta["03-Wiki/" + t + "/" + t + "-资料与版本.md"] = (t, "索引")
        for x in d["outputs"]:
            meta[x["path"]] = (t, kb.STAGES[x["stage"]][1])
    topicsByRef = {Path(k).stem: t for k, (t, kind) in meta.items() if kind == "文章"}
    for r in runs():
        for x, t in latest(r).items():
            meta[x] = (t, "任务记录")
    labels = {
        "00": "收件箱",
        "03": "索引",
        "06": "模板",
        "07": "手册",
        "08": "任务记录",
    }
    files = []

    def children(root):
        for directory, dirs, names in os.walk(root):
            dirs[:] = [s for s in dirs if not s.startswith(".")]
            for n in names:
                if (
                    n.startswith(".")
                    or n.lower() == "agents.md"
                    or Path(n).suffix.lower() not in [".md", ".txt"]
                ):
                    continue
                yield Path(directory) / n

    for p in children("."):
        try:
            if p.is_symlink():
                continue
            key = str(p)
            t, k = meta.get(key, ("", labels.get(key[:2], "笔记")))
            if key.startswith("00-Inbox/书房草稿/"):
                k = "草稿"
            if key.startswith("00-Inbox/书房批注/"):
                k = "批注"
            st = stamp(p)
            if key not in cache or cache[key][0] != st:
                data = markdown(p).read_bytes()
                text = data.decode("utf-8-sig", "replace")
                b = re.sub(r"^---\s*\n.*?\n---\s*\n", "", text, flags=re.S)
                m = re.search(r"^# (.+)$", b, re.M)
                title = (
                    m[1].strip()
                    if m and k != "收件箱"
                    else re.sub(r"^.+?-R\d{3,}-", "", p.stem)
                    if k in ("原始资料", "个人思考")
                    else p.stem
                )
                summ = re.sub(r"[\s#>*|\[\]]+", " ", re.sub(r"^# .+\n", "", b)).strip()[
                    :132
                ]
                refs = list(
                    dict.fromkeys(
                        x.split("#")[0].removesuffix(".md") for x in kb.LINK.findall(b)
                    )
                )
                cache[key] = (
                    st,
                    dict(
                        path=key,
                        title=title,
                        stem=p.stem,
                        modified=st // 1000000,
                        rev=digest(data),
                        size=len(text.strip()),
                        summary=summ,
                        refs=refs,
                        category=guess(p.stem, text),
                        editable=editable(p),
                    ),
                )
                cache[key][1].update(library4.fields(p, text.replace("\r\n", "\n")))
            if k in ("草稿", "批注"):
                t = next(
                    (
                        topicsByRef.get(ref)
                        for ref in reversed(cache[key][1]["refs"])
                        if ref in topicsByRef
                    ),
                    t,
                )
                if k == "批注":
                    cache[key][1]["title"] = (t + " · " if t else "") + "读后批注"
                    cache[key][1]["summary"] = re.sub(
                        r"^>.*$|^# .*|\n---\n.*",
                        "",
                        read(p).partition("\n---\n")[0],
                        flags=re.M,
                    ).strip()[:132]
            files.append(dict(cache[key][1], topic=t, kind=k))
        except (OSError, ValueError):
            continue
    return sorted(files, key=lambda x: x["modified"], reverse=True), topics


def curated(topic, selection):
    """A tray creates a fresh topic. No implicit traversal of backlinks or other sources."""
    require(
        isinstance(selection, list) and 1 <= len(selection) <= 100,
        "研究夹需要 1 至 100 份素材",
    )
    d = kb.load(topic)
    require(
        not d["sources"] and not d["outputs"],
        "专题名已使用。请更换名称，或通过「研究已有专题」使用全量快照",
    )
    hidden = set(pref()["hidden"])
    import library4

    items = {
        f["path"]: f
        for f in catalog()[0] + library4.sources()[0]
        if f["path"] not in hidden
    }
    batch = []
    size = 0
    for x in selection:
        f = items.get(x["path"])
        require(
            f and x["kind"] in ["source", "thought", "analysis"],
            "资料已移走、归档或分类无效",
        )
        if f.get("external"):
            b = library4.external(f["path"])
            p = Path(f["path"])
        else:
            p = markdown(x["path"])
            b = p.read_bytes()
        require(
            digest(b) == x["rev"] and b.decode("utf-8-sig").strip(),
            "素材为空或已改变，请刷新并重新核对研究夹",
        )
        if f["kind"] in [
            "文章",
            "大纲",
            "任务记录",
            "核查",
            "修订说明",
            "专题",
            "草稿",
            "批注",
        ]:
            require(x["kind"] == "thought", "生成稿与批注只能作为参考意见")
        size += len(b.decode("utf-8-sig")) + 180
        require(size < 60000, "所选材料超过约六万字，请拆分研究")
        batch.append((p, b, x["kind"]))
    kb.ingest_batch(d, batch)


def writing(x):
    source = markdown(x["path"])
    require(
        str(source).startswith("04-Articles/") and "-文章-v" in source.stem,
        "请从文章打开书房",
    )
    require(
        digest(source.read_bytes()) == x["rev"],
        "原稿已发生变化，请保留修改内容后重新核对",
    )
    kind = x["kind"]
    text = x["body"].strip()
    require(kind in ("草稿", "批注") and text, "请输入内容")
    anchor = "[[" + source.stem + "]]"
    if kind == "批注":
        quote = x.get("excerpt", "").strip()[:1200]
        text = (
            "# 读后批注\n\n"
            + ("> " + quote.replace("\n", "\n> ") + "\n\n" if quote else "")
            + text
        )
    text += "\n\n---\n\n原稿 · " + anchor + "\n"
    folder = "书房" + kind
    if kind == "草稿" and x.get("draft"):
        p = checked(x["draft"])
        require(
            p.parent == Path("00-Inbox") / folder
            and read(p).rstrip().endswith("原稿 · " + anchor),
            "草稿与原稿不匹配",
        )
        revise(p, text, x["draftRev"])
        return str(p)
    return newnote(
        source.stem[:48]
        + "-"
        + kind
        + "-"
        + time.strftime("%m%d-%H%M%S")
        + "-"
        + os.urandom(2).hex(),
        text,
        folder,
    )
