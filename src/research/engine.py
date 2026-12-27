from bridge import JOBS, RUNS, dispatch
from plan import schema
from prompts import prompt, material
from pathlib import Path
import json, re, time, datetime, fcntl, secrets

from layout import managed, RUN_LOCK
import kb
from kb import require, local, write, write_state

PHASES = ["plan", "workers", "merge", "review", "article"]


def now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")


def agent(key, title, role, phase, mission=""):
    return dict(
        id=key,
        title=title,
        role=role,
        phase=phase,
        mission=mission,
        status="pending",
        seconds=0,
        error="",
        terminal="",
        body="",
        attempt=0,
    )


def runpath(r):
    return managed(RUNS / (r["id"] + ".json"))


def folder(r):
    return local(Path("08-Research") / r["id"])


def readrun(key):
    require(re.fullmatch("[a-z0-9-]{1,48}", key), "运行编号无效")
    obj = json.loads(managed(RUNS / (key + ".json")).read_text())
    require(obj["id"] == key, "运行记录损坏")
    return obj


def persist(r):
    r["updated"] = now()
    write_state(runpath(r), json.dumps(r, ensure_ascii=False, indent=2), True)
    from panel import render

    render()


def init(topic, question, n, ident=None, brief="", mode="short", target=700):
    d = kb.load(topic)
    kb.check(d)
    require(d["sources"] and 2 <= n <= 6, "先入库并选择 2 至 6 个方向")
    require(2 <= len(question.strip()) <= 600, "问题长度 2 到 600 字")
    require(len(material(d)) < 60000, "材料超过 6 万字符，请拆为更小专题，不会截断")
    prior = kb.prior_article(d)
    rid = ident or datetime.datetime.now().strftime(
        "r%y%m%d-%H%M%S-"
    ) + secrets.token_hex(2)
    r = dict(
        id=rid,
        created=now(),
        topic=topic,
        question=question,
        workers=n,
        status="pending",
        brief=brief,
        mode=mode,
        target=target,
        previous=prior["path"] if prior else "",
        sources=d["sources"],
        baseline=d["outputs"],
        agents=[agent("plan", "研究规划", "research-plan", "plan")],
        docs=[],
        saved={},
        error="",
    )
    require(not runpath(r).exists(), "该编号已被使用")
    persist(r)
    print("研究编号", rid, flush=True)
    return r


def expand(r, ans):
    data = json.loads(ans)
    axes = data["axes"]
    require(len(axes) == r["workers"], "规划方向数量不匹配")
    lines = ["# " + r["question"], data["approach"], "## 独立研究任务"]
    for i, x in enumerate(axes, 1):
        require(
            isinstance(x["title"], str)
            and isinstance(x["mission"], str)
            and not any(c in x["title"] for c in "\n\r\x00"),
            "规划标题无效",
        )
        require(
            1 <= len(x["title"]) <= 32 and len(x["mission"]) < 1000, "规划字段长度异常"
        )
        lines.append("### " + x["title"] + "\n\n" + x["mission"])
    if len(r["agents"]) == 1:
        r["agents"].extend(
            agent("w" + str(i), x["title"], "research-worker", "workers", x["mission"])
            for i, x in enumerate(axes, 1)
        )
        r["agents"].extend(
            [
                agent("synthesis", "研究综合", "research-merge", "merge"),
                agent("review", "交叉审查", "cross-review", "review"),
                agent("discovery", "知识发现", "knowledge-discover", "review"),
                agent("article", "专题成文", "article-write", "article"),
            ]
        )
    return "\n\n".join(lines)


def converted(d, body):
    ids = {x["id"]: kb.link(x) for x in d["sources"]}

    def anchor(m):
        target = ids.get(m[1])
        if not target:
            return m[0]
        return target[:-2] + (m[2] or "") + "]]"

    text = re.sub(r"\[\[(R[0-9]+)(#[^\]\n|]+)?\]\]", anchor, body.strip())
    require(text.startswith("# "), "回答须从一级标题开始")
    require(kb.refs(d, text), "缺少可核实的来源")
    return text


def validate(d, r, a, ans):
    if a["id"] == "plan":
        return expand(r, ans)
    if a["id"] != "article":
        return converted(d, ans)
    parts = re.split(r"\n---(?:正文|修订说明)---[ \t]*\n", ans)
    require(len(parts) == (3 if r["previous"] else 2), "文章、大纲或修订分隔符不完整")
    return "\n---正文---\n".join(
        [
            converted(d, parts[0]),
            "\n---修订说明---\n".join(converted(d, x) for x in parts[1:]),
        ]
    )


def attempt(r, a):
    require(re.fullmatch("[a-z0-9]+", a["id"]), "子任务编号无效")
    return managed(JOBS / r["id"] / a["id"] / str(int(a["attempt"])))


def submit(r, a, d):
    a.update(
        status="running",
        attempt=a["attempt"] + 1,
        error="",
        started=time.time(),
        terminal="",
        seconds=0,
    )
    w = attempt(r, a)
    w.mkdir(parents=True, exist_ok=True)
    write_state(w / "prompt", prompt(r, a, d))
    if a["id"] == "plan":
        write_state(w / "schema.json", json.dumps(schema))
    persist(r)
    if stopping(r):
        a.update(status="stopped", error="已停止")
        return
    try:
        a["terminal"] = dispatch(r["id"], a["id"], str(a["attempt"]), a["title"])
        print(a["title"], a["terminal"], flush=True)
    except Exception as err:
        a.update(status="failed", error=str(err)[:350])
    persist(r)


def poll(r, a, d):
    w = attempt(r, a)
    try:
        if (w / "terminal").exists():
            a["terminal"] = (w / "terminal").read_text()
        elapsed = time.time() - a["started"]
        if not (w / "result.json").exists():
            require(
                elapsed < 525 and ((w / "started").exists() or elapsed < 75),
                "未收到 Orca 回执，检查终端后用 resume 重试",
            )
            return
        receipt = json.loads((w / "result.json").read_text())
        a["seconds"] = receipt["seconds"]
        if receipt.get("error") == "已停止":
            a.update(status="stopped", error="已停止")
            persist(r)
            return
        require(receipt["ok"], receipt["error"])
        a["body"] = validate(d, r, a, (w / "answer").read_text())
        path = folder(r) / f"{r['id']}-{a['id']}.md"
        if not path.exists():
            write(path, a["body"] + "\n")
        require(
            path.read_text().strip() == a["body"].strip(), "任务稿存在不同版本，未覆盖"
        )
        a.update(status="done", path=str(path), error="")
        if a["id"] in ("plan", "discovery"):
            kind = "研究计划" if a["id"] == "plan" else "知识发现"
            r["docs"].append(dict(name=kind, kind=kind, path=str(path)))
    except Exception as e:
        a.update(status="failed", error=str(e)[:400])
    print(a["title"], a["status"], a.get("error", ""), flush=True)
    persist(r)


def stopping(r):
    return managed(JOBS / r["id"] / "stop").exists()


def halt(r):
    r.update(status="stopped", error="")
    persist(r)


def process(r, until="article", single=None):
    d = kb.load(r["topic"])
    kb.check(d)
    require(
        r["baseline"] + [x for group in r["saved"].values() for x in group]
        == d["outputs"],
        "前置版本已变化，不重复使用旧结论，请重新规划",
    )
    require(r["sources"] == d["sources"], "资料发生变化，保留该轮快照，另开新批次")
    r.update(status="running", error="")
    persist(r)
    for phase in PHASES:
        if stopping(r):
            return halt(r)
        group = [a for a in r["agents"] if a["phase"] == phase]
        require(group, "缺少前置阶段")
        if single:
            if all(a["status"] == "done" for a in group):
                continue
            group = [a for a in group if a["id"] == single and a["status"] != "done"]
            require(group, "先完成本阶段的前置任务")
        for a in group:
            if stopping(r):
                break
            if a["status"] in ["pending", "failed", "stopped"]:
                submit(r, a, d)
        while any(a["status"] == "running" for a in group):
            for a in group:
                if a["status"] == "running":
                    if stopping(r):
                        (attempt(r, a) / "cancel").touch()
                    poll(r, a, d)
            if any(a["status"] == "running" for a in group):
                time.sleep(0.45)
        if stopping(r) or any(a["status"] == "stopped" for a in group):
            return halt(r)
        require(
            all(a["status"] == "done" for a in group),
            "有任务失败，详见任务状态。排查后执行 ./research resume " + r["id"],
        )
        if (single or phase == until) and phase != "article":
            r["status"] = "pending"
            persist(r)
            return
    if stopping(r):
        return halt(r)
    publish(r)
    r.update(status="done", error="")
    persist(r)


def publish(r):
    # Single writer. Refuse to publish against a changed source set or historic draft.
    with managed(RUN_LOCK).open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        d = kb.load(r["topic"])
        kb.check(d)
        require(
            d["sources"] == r["sources"], "运行期间原始资料已变化，请用新批次重新核对"
        )
        bodies = {a["id"]: a["body"] for a in r["agents"]}
        outline, draft = bodies["article"].split("\n---正文---\n", 1)
        queue = [
            ("synthesize", bodies["synthesis"]),
            ("review", bodies["review"]),
            ("outline", outline),
            ("update" if r["previous"] else "write", draft),
        ]
        existing = r["baseline"] + [x for group in r["saved"].values() for x in group]
        require(
            d["outputs"] == existing,
            "旧稿或版本记录已变化，请检查后另起一轮，未覆盖任何手稿",
        )
        for key, body in queue:
            if key in r["saved"]:
                continue
            before = len(d["outputs"])
            kb.save(d, key, body)
            outputs = d["outputs"][before:]
            r["saved"][key] = outputs
            for item in outputs:
                kind = kb.STAGES[item["stage"]][1]
                r["docs"].append(
                    dict(name=Path(item["path"]).stem, kind=kind, path=item["path"])
                )
            persist(r)
        kb.check(d)
