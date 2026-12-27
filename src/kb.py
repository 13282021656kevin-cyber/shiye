#!/usr/bin/python3
"""Obsidian writing workstation. Only local files. Python 3.9+ standard library."""

from pathlib import Path
from datetime import date
from hashlib import sha256
import argparse, fcntl, json, os, re, sys, tempfile

from layout import VAULT as ROOT, DATA, managed, RUN_LOCK, check_binding

check_binding()
os.chdir(ROOT)
STATE = managed(DATA / "state")
STAGES = {
    "synthesize": ("03-Wiki", "专题"),
    "review": ("05-Reviews", "核查"),
    "outline": ("04-Articles", "大纲"),
    "write": ("04-Articles", "文章"),
    "update": ("04-Articles", "文章"),
    "delta": ("05-Reviews", "修订说明"),
}
LINK = re.compile(r"\[\[([^\]|\n]+)(?:\|[^\]\n]+)?\]\]")


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def local(p):
    p = Path(p)
    rel = p.absolute().relative_to(ROOT)
    require(
        ".." not in rel.parts and p.resolve() == ROOT / rel,
        f"拒绝越界路径或符号链接 {p}",
    )
    return rel


def write(p, data, replace=False):
    _write(local(p), data, replace)


def write_state(p, data, replace=False):
    _write(managed(p), data, replace)


def _write(p, data, replace):
    p.parent.mkdir(parents=True, exist_ok=True)
    if isinstance(data, str):
        data = data.encode()
    with tempfile.NamedTemporaryFile(dir=p.parent, delete=False) as f:
        f.write(data)
    temp = Path(f.name)
    try:
        if replace:
            os.replace(temp, p)
        else:
            os.link(temp, p)
    finally:
        temp.unlink(missing_ok=True)


def digest(data):
    return sha256(data).hexdigest()


def load(topic):
    require(
        re.fullmatch(r"[\w -]{1,45}", topic) and topic.strip() == topic,
        "专题名用中文、英文、数字、空格、下划线或短横线，限 45 字",
    )
    path = managed(STATE / (topic + ".json"))
    d = (
        json.loads(path.read_text())
        if path.exists()
        else dict(topic=topic, sources=[], outputs=[])
    )
    require(d["topic"] == topic, "专题记录不匹配")
    for item in d["sources"] + d["outputs"]:
        local(item["path"])
    return d


def link(item):
    return "[[" + Path(item["path"]).stem + "]]"


def finish(d):
    t = d["topic"]
    write_state(
        STATE / (t + ".json"), json.dumps(d, ensure_ascii=False, indent=2) + "\n", True
    )
    rows = [
        f"# {t} · 资料与版本",
        "",
        "> [!info] 本页由工作站自动维护。补充想法请新建收件箱笔记。",
        "",
        "## 最新成果",
        "",
    ]
    seen = set()
    for r in reversed(d["outputs"]):
        label = STAGES[r["stage"]][1]
        if label in seen:
            continue
        seen.add(label)
        missing = len(d["sources"]) - len(r["inputs"])
        rows.append("- " + link(r) + (f" · 有 {missing} 份后续资料" if missing else ""))
    rows.extend(["", "## 原始资料", ""])
    for x in d["sources"]:
        k = {"thought": "个人记录", "analysis": "论文解读"}.get(x["kind"], "来源")
        rows.append(
            f"- {link(x)} · {k} · {x['origin']}"
            + (" · 同名材料新版" if x.get("prior") else "")
        )
    rows.extend(["", "## 处理记录", ""])
    for r in d["outputs"]:
        rows.append(f"- {r['date']} · {link(r)} · 引用 {len(r['refs'])} 份资料")
    write(Path("03-Wiki") / t / (t + "-资料与版本.md"), "\n".join(rows) + "\n", True)
    nav = [
        "# 专题目录",
        "",
        "从 [[工作台]] 返回首页。以下各专题独立维护，新建专题后本页自动刷新。",
        "",
    ]
    for path in sorted(STATE.glob("*.json")):
        key = path.stem
        state = load(key)
        nav.append(
            f"- [[{key}-资料与版本|{key}]] · {len(state['sources'])} 条资料 · {len(state['outputs'])} 份成果"
        )
    write("03-Wiki/专题目录.md", "\n".join(nav) + "\n", True)


def ingest(d, files, kind):
    paths = []
    for arg in files:
        p = local(arg)
        require(
            p.parts and p.parts[0] == "00-Inbox",
            f"请先把资料放入 00-Inbox，当前为 {arg}",
        )
        paths.extend(
            sorted(
                q
                for q in p.rglob("*")
                if q.suffix.lower() in {".md", ".txt"} and q.is_file()
            )
            if p.is_dir()
            else [p]
        )
    require(paths, "未找到 Markdown 或 TXT")
    batch = []
    for p in paths:
        p = local(p)
        require(p.suffix.lower() in {".md", ".txt"}, f"暂不支持 {p}")
        data = p.read_bytes()
        require(data.decode("utf-8-sig").strip(), f"空资料 {p}")
        batch.append((p, data, kind))
    ingest_batch(d, batch)


def ingest_batch(d, batch):
    """Commit a validated, ordered group with mixed evidence types."""
    for p, data, kind in batch:
        require(kind in ("source", "thought", "analysis"), "分类无效")
        same = next((x for x in d["sources"] if x["sha256"] == digest(data)), None)
        if same:
            print("重复，沿用", same["path"], "←", p)
            continue
        last = next((x for x in reversed(d["sources"]) if x["origin"] == str(p)), None)
        sid = f"R{len(d['sources']) + 1:03d}"
        name = re.sub(r"[^\w -]", "_", p.stem)[:48]
        while len((d["topic"] + "-" + sid + "-" + name + ".md").encode()) > 245:
            name = name[:-1]
        target = (
            Path("02-Thoughts" if kind == "thought" else "01-Sources")
            / d["topic"]
            / (d["topic"] + "-" + sid + "-" + name + ".md")
        )
        if not target.exists():
            write(target, data)
        require(local(target).read_bytes() == data, "快照重名，请先检查 " + str(target))
        d["sources"].append(
            dict(
                id=sid,
                kind=kind,
                origin=str(p),
                path=str(target),
                sha256=digest(data),
                prior=last["id"] if last else None,
                date=str(date.today()),
            )
        )
        print("已归档", target)
    finish(d)


def refs(d, text):
    items = {Path(x["path"]).stem: x for x in d["sources"] + d["outputs"]}
    found = set()
    for raw in LINK.findall(text):
        n, _, h = raw.partition("#")
        key = Path(n).stem if n.endswith(".md") else n.rsplit("/", 1)[-1]
        require(key in items, "找不到专题内引用 " + raw)
        item = items[key]
        path = local(item["path"])
        require(
            n.removesuffix(".md") in {key, str(path.with_suffix(""))},
            "路径不匹配 " + raw,
        )
        content = path.read_text(encoding="utf-8-sig")
        if h:
            require(
                h in [v.strip() for v in re.findall(r"^#{1,6}\s+(.+)$", content, re.M)],
                "找不到引用标题 " + raw,
            )
        if "id" in item:
            found.add(item["id"])
    return sorted(found)


def ensure_snapshots(d):
    for x in d["sources"]:
        p = local(x["path"])
        require(
            p.is_file() and digest(p.read_bytes()) == x["sha256"],
            "原件缺失或被改写 " + str(p),
        )


def prior_article(d):
    return next(
        (r for r in reversed(d["outputs"]) if r["stage"] in {"write", "update"}), None
    )


def changes(d):
    old = prior_article(d)
    print("上一稿", old["path"] if old else "无")
    if old:
        require(
            digest(Path(old["path"]).read_bytes()) == old["sha256"],
            "旧稿有手工改动，先保留副本并核查",
        )
    for x in d["sources"]:
        if not old or x["id"] not in old["inputs"]:
            print("新增", x["path"], "前版", x.get("prior") or "无")


def save(d, stage, body):
    require(d["sources"], "请先归档资料")
    t = d["topic"]
    old = prior_article(d)
    if stage == "write":
        require(not old, "已有文章，请用 update 生成新版本，独立文章用新专题")
    sections = [(stage, body)]
    if stage == "update":
        require(old, "没有可更新的文章")
        changes(d)
        a, sep, b = body.partition("\n---修订说明---\n")
        require(sep and b.strip(), "请用单独一行 ---修订说明--- 分隔文章与变更依据")
        sections = [("update", a), ("delta", b)]
    planned = []
    for key, part in sections:
        folder, label = STAGES[key]
        num = 1 + sum(STAGES[r["stage"]][1] == label for r in d["outputs"])
        path = Path(folder) / t / f"{t}-{label}-v{num:02d}.md"
        require(not local(path).exists(), "已有同名文件 " + str(path))
        text = part.strip() + "\n"
        require(text.startswith("# "), "内容须以一级标题开头")
        ids = refs(d, text)
        require(ids, "请链接到至少一份原始资料")
        if key == "update":
            before = Path(old["path"]).read_text().split("\n---\n", 1)[-1].strip()
            require(text.strip() != before, "正文没有变化，无需新版本")
        if key == "delta":
            text += "\n## 版本对照\n\n" + link(old) + " → " + link(planned[0][0]) + "\n"
        header = f"---\ntopic: {json.dumps(t, ensure_ascii=False)}\nkind: {label}\nversion: {num}\ncreated: {date.today()}\nstatus: 待审\n---\n\n"
        content = header + text
        item = dict(
            stage=key,
            path=str(path),
            date=str(date.today()),
            refs=ids,
            inputs=[x["id"] for x in d["sources"]],
            sha256=digest(content.encode()),
        )
        planned.append((item, content))
    for r, content in planned:
        write(r["path"], content)
        d["outputs"].append(r)
        print("新增", r["path"], "引用", ",".join(r["refs"]))
    finish(d)


def check(d):
    ensure_snapshots(d)
    for r in d["outputs"]:
        p = local(r["path"])
        require(
            p.exists() and digest(p.read_bytes()) == r["sha256"],
            "产物缺失或修改 " + str(p),
        )
        require(refs(d, p.read_text()) == r["refs"], "引用记录不一致 " + str(p))
    print(
        d["topic"], len(d["sources"]), "份原件，", len(d["outputs"]), "份成果，校验通过"
    )


def main():
    parser = argparse.ArgumentParser()
    sub = parser.add_subparsers(dest="op", required=True)
    for op in ["ingest", "list", "changes", "check", "save", "index"]:
        p = sub.add_parser(op)
        p.add_argument("topic")
        if op == "ingest":
            p.add_argument("kind", choices=["source", "thought", "analysis"])
            p.add_argument("files", nargs="+")
        if op == "save":
            p.add_argument("stage", choices=[k for k in STAGES if k != "delta"])
    a = parser.parse_args()
    body = sys.stdin.read() if a.op == "save" else ""
    with managed(RUN_LOCK).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        d = load(a.topic)
        if a.op == "ingest":
            ensure_snapshots(d)
            return ingest(d, a.files, a.kind)
        require(d["sources"], "专题不存在或未归档材料")
        if a.op == "check":
            return check(d)
        if a.op == "list":
            for r in d["sources"] + d["outputs"]:
                print(r.get("kind", r.get("stage")), r["path"], r.get("origin", ""))
            return
        ensure_snapshots(d)
        if a.op == "save":
            save(d, a.stage, body)
        elif a.op == "changes":
            changes(d)
        elif a.op == "index":
            finish(d)


if __name__ == "__main__":
    try:
        main()
    except (ValueError, OSError, KeyError) as e:
        print("未完成：", e, file=sys.stderr)
        sys.exit(1)
