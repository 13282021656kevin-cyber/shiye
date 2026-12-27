import os, sys, json, fcntl
from engine import PHASES, init, persist, process, readrun
from bridge import APP, VAULT, DATA, managed, JOBS, RUNS, COORDINATOR, orca
from kb import require
import argparse
from panel import render


def main():
    os.umask(0o077)
    p = argparse.ArgumentParser(
        description="Orca 本地研究工作站 · 从已入库的专题发起研究"
    )
    sub = p.add_subparsers(dest="action", required=True)
    for k in ["run", "plan", "resume", "status", "doctor", "render"]:
        s = sub.add_parser(k)
        if k in ["plan", "run"]:
            s.add_argument("topic")
            s.add_argument("question")
            s.add_argument("--workers", type=int, choices=range(2, 7), default=3)
        if k == "resume":
            s.add_argument("key")
            s.add_argument("--until", choices=PHASES, default="article")
    a = p.parse_args()
    if a.action == "status":
        for path in sorted(RUNS.glob("*.json")):
            r = readrun(path.stem)
            print(r["id"], r["topic"], r["status"], r["error"])
            for j in r["agents"]:
                print(
                    j["id"],
                    j["status"],
                    j["title"],
                    j["seconds"],
                    j["terminal"],
                    j["error"],
                )
        return
    if a.action == "doctor":
        import shutil

        for exe in ["codex", "orca-ide"]:
            print(exe, shutil.which(exe) or "未找到，请确认 PATH")
        print("程序", APP, "\n知识库", VAULT, "\n运行数据", DATA)
        result = orca("worktree", "show", "--worktree", "path:" + str(APP))
        require(
            str(APP) in json.dumps(result, ensure_ascii=False),
            "Orca 没有注册此主工作目录",
        )
        print("本机 Orca 已连接到程序工作区")
        return
    managed(COORDINATOR.parent).mkdir(parents=True, exist_ok=True)
    with managed(COORDINATOR).open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("已有调度器在工作，可用 ./research status 查看")
        if a.action == "render":
            return render()
        if a.action == "resume":
            r = readrun(a.key)
            if r["status"] == "done":
                print("该轮已完成，不重复调用")
                return
        else:
            r = init(a.topic, a.question, a.workers)
        if a.action == "resume":
            managed(JOBS / r["id"] / "stop").unlink(missing_ok=True)
        try:
            process(r, "plan" if a.action == "plan" else getattr(a, "until", "article"))
        except (Exception, KeyboardInterrupt) as e:
            r.update(
                status="failed",
                error=str(e)[:400] or "调度中断，请用 resume 收取已有回执",
            )
            persist(r)
            raise
        print("状态", r["status"], "·", r["id"], "· 研究看板.html")


try:
    main()
except (ValueError, RuntimeError, KeyError, OSError) as e:
    sys.exit(str(e))
