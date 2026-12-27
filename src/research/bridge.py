from pathlib import Path
import sys, subprocess, json, shlex, shutil

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from layout import APP, DATA, VAULT, RESEARCH, managed, check_binding

check_binding()
JOBS = managed(RESEARCH / "jobs")
RUNS = managed(RESEARCH / "runs")
COORDINATOR = managed(RESEARCH / "coordinator.lock")


def orca(*args):
    exe = shutil.which("orca-ide") or str(Path.home() / ".local/bin/orca-ide")
    p = subprocess.run(
        [exe, *args, "--environment", "local", "--json"],
        text=True,
        capture_output=True,
        timeout=35,
    )
    try:
        response = json.loads(p.stdout)
    except ValueError:
        raise RuntimeError(
            "无法读取 Orca 本机状态，请确认应用已打开。" + p.stderr[:150]
        )
    if not response.get("ok"):
        raise RuntimeError("Orca: " + str(response.get("error"))[:270])
    return response["result"]


def dispatch(job, task, attempt, title):
    work = JOBS / job / task / attempt
    command = shlex.join(
        [
            "/usr/bin/env",
            f"SHIYE_VAULT={VAULT}",
            f"SHIYE_DATA={DATA}",
            "/usr/bin/python3",
            "-B",
            str(HERE / "runner.py"),
            job,
            task,
            attempt,
        ]
    )
    r = orca(
        "terminal",
        "create",
        "--worktree",
        "path:" + str(APP),
        "--title",
        "KS · " + title,
        "--command",
        command,
    )
    handle = r["terminal"]["handle"]
    (work / "terminal").write_text(handle)
    return handle
