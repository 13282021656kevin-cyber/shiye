from pathlib import Path
from datetime import datetime
import json, re
import kb
from bridge import HERE, VAULT, RUNS
from layout import EXPORT, managed


def capture(path):
    p = kb.local(path)
    if not p.exists():
        return "文件不存在，检查是否被移动。"
    text = p.read_text(encoding="utf-8-sig")
    return re.sub(r"^---\n.*?\n---\n", "", text, count=1, flags=re.S).strip()


def render():
    runs = []
    summary = [
        "# 研究进度",
        "",
        "[打开 拾页工作台](http://127.0.0.1:8787/#research)　·　[[协作手册]]　·　[[工作台]]",
        "",
        "每次任务状态变化都会重建本页。阅读结果时请区分原始资料和 AI 的推断。",
        "",
    ]
    states = {
        "stopped": "已停止",
        "done": "完成",
        "running": "运行中",
        "failed": "需处理",
        "pending": "待运行",
    }
    for path in sorted(
        RUNS.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True
    ):
        r = json.loads(managed(path).read_text())
        if not re.fullmatch(r"[a-z0-9-]{1,48}", r["id"]):
            continue
        row = {
            k: r[k]
            for k in (
                "id",
                "topic",
                "question",
                "workers",
                "status",
                "created",
                "updated",
                "agents",
                "error",
            )
        }
        row["docs"] = [dict(x, body=capture(x["path"])) for x in r["docs"]]
        row["sources"] = [
            dict(name=Path(x["path"]).stem, path=x["path"], body=capture(x["path"]))
            for x in r["sources"]
        ]
        runs.append(row)
        count = sum(a["status"] == "done" for a in r["agents"])
        summary += [
            "## " + r["topic"] + " · " + states[r["status"]],
            "",
            r["question"].replace("[[", "〔").replace("]]", "〕").replace("\n", " "),
            "",
            f"完成 {count} / {r['workers'] + 5}　·　{r['updated']}　·　批次 `{r['id']}`",
            "",
        ]
        if r.get("error"):
            summary += ["> [!warning] " + r["error"].replace("\n", " "), ""]
        summary += ["| 分工 | 状态 | 耗时 | 交付 |", "| --- | --- | ---: | --- |"]
        for a in r["agents"]:
            link = kb.link(a) if a.get("path") else "—"
            title = re.sub(r"[^\w -]", "", a["title"])
            summary.append(
                f"| {title} | {states[a['status']]} | {a['seconds'] or '—'} s | {link} |"
            )
        summary += ["", " · ".join(kb.link(x) for x in r["docs"]), ""]
    data = (
        json.dumps(
            dict(
                topics=sorted(p.stem for p in kb.STATE.glob("*.json")),
                vault=VAULT.name,
                updated=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
                runs=runs,
            ),
            ensure_ascii=False,
        )
        .replace("<", "\\u003c")
        .replace(">", "\\u003e")
        .replace("&", "\\u0026")
    )
    tpl = (HERE / "studio.html").read_text()
    assert tpl.count("__STATION_DATA__") == 1
    kb.write_state(EXPORT, tpl.replace("__STATION_DATA__", data), True)
    kb.write("08-Research/研究进度.md", "\n".join(summary).rstrip() + "\n", True)
