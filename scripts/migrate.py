"""Copy a stopped, trusted V4 installation into two new, independent roots."""

import argparse
import contextlib
import fcntl
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from layout import VAULT, DATA, APP, BINDING_RECORD, overlaps
from bootstrap import FOLDERS


def verify(condition, reason):
    if not condition:
        raise SystemExit(reason)


def inventory(path):
    result = {}
    for p in [path, *path.rglob("*")]:
        verify(not p.is_symlink(), f"拒绝迁移符号链接 {p}")
        if p.is_dir():
            result[str(p.relative_to(path))] = None
        else:
            verify(p.is_file(), f"请单独处理特殊文件 {p}")
            with p.open("rb") as f:
                result[str(p.relative_to(path))] = hashlib.file_digest(
                    f, "sha256"
                ).hexdigest()
    return result


def migrate(old, runtime):
    station = old / ".station"
    verify(old.is_dir() and old.resolve() == old, "请提供旧程序的实际绝对路径")
    verify(
        all(not overlaps(old, p) for p in (APP, VAULT, DATA)),
        "旧库必须与三个新目录独立",
    )
    for p in (VAULT, DATA):
        verify(not p.exists(), f"目标已存在，拒绝覆盖 {p}")
    verify(
        (station / "state").is_dir() and (old / "00-Inbox").is_dir(),
        "未找到旧版专题数据",
    )
    verify(
        not station.is_symlink() and not (station / "v2").is_symlink(),
        "旧状态目录含链接",
    )
    mapping = {}
    for name in (*FOLDERS, ".obsidian"):
        if (old / name).is_dir():
            mapping[old / name] = VAULT / name
    for p in old.iterdir():
        if p.name not in (
            "AGENTS.md",
            "README.md",
            "CHANGELOG.md",
        ) and p.suffix.lower() in (".md", ".txt", ".canvas", ".base"):
            mapping[p] = VAULT / p.name
    for name, dest in (
        ("state", "state"),
        ("local", "local"),
        ("v2/runs", "research/runs"),
        ("v2/jobs", "research/jobs"),
        ("runtime", "runtime"),
    ):
        if name == "runtime" and not runtime:
            continue
        if (station / name).is_dir():
            mapping[station / name] = DATA / dest
    if (old / "研究看板.html").exists():
        mapping[old / "研究看板.html"] = DATA / "exports/研究看板.html"
    with contextlib.ExitStack() as ctx:
        for name in ("v2/coordinator.lock", "run.lock"):
            p = station / name
            if p.exists():
                verify(not p.is_symlink(), "锁文件异常")
                fcntl.flock(
                    ctx.enter_context(p.open("rb")), fcntl.LOCK_EX | fcntl.LOCK_NB
                )
        for p in (station / "v2/runs").glob("*.json"):
            verify(
                json.loads(p.read_text())["status"] != "running",
                "仍有研究运行，请先结束",
            )
        job = station / "local/discovery-job.json"
        if job.exists():
            verify(
                json.loads(job.read_text()).get("state") != "running",
                "请先完成深度分析",
            )
        stages = {}
        for dest in (VAULT, DATA):
            dest.parent.mkdir(parents=True, exist_ok=True)
            stages[dest] = (
                Path(
                    ctx.enter_context(
                        tempfile.TemporaryDirectory(
                            dir=dest.parent, prefix=".shiye-migration-"
                        )
                    )
                )
                / "new"
            )
            stages[dest].mkdir(mode=0o700)
        records = {}
        for path, target in mapping.items():
            base = VAULT if target.is_relative_to(VAULT) else DATA
            tmp = stages[base] / target.relative_to(base)
            tmp.parent.mkdir(parents=True, exist_ok=True)
            before = inventory(path)
            if path.is_dir():
                shutil.copytree(path, tmp, symlinks=True)
            else:
                shutil.copy2(path, tmp, follow_symlinks=False)
            verify(inventory(tmp) == before, f"复制校验失败 {path}")
            records[path] = before
        for path, saved in records.items():
            verify(inventory(path) == saved, f"复制期间文件已变更 {path}")
        # Validate in a separate process with the same layout and integrity
        # checks as a live vault. An invalid snapshot must never become active.
        subprocess.run(
            [sys.executable, "-B", str(Path(__file__).resolve()), "--check-staged"],
            env=dict(
                os.environ, SHIYE_VAULT=str(stages[VAULT]), SHIYE_DATA=str(stages[DATA])
            ),
            cwd=APP,
            check=True,
        )
        counts = {
            str(p.relative_to(old)): sum(v is not None for v in files.values())
            for p, files in records.items()
        }
        (stages[DATA] / "migration.json").write_text(
            json.dumps(counts, ensure_ascii=False, indent=2)
        )
        (stages[DATA] / "layout.json").write_text(
            json.dumps(BINDING_RECORD, ensure_ascii=False)
        )
        for dest in stages:
            verify(not dest.exists(), f"迁移期间目标已出现 {dest}")
        stages[VAULT].rename(VAULT)
        try:
            stages[DATA].rename(DATA)
        except OSError:
            # Leave the validated copy untouched in case the destination went offline.
            print(
                "运行目录切换失败。请保留原库和新主库，使用新路径重试。",
                file=sys.stderr,
            )
            raise
    print(f"已逐文件核对 {sum(counts.values())} 个文件。旧库未修改。")
    print("知识库", VAULT, "\n运行数据", DATA)
    print("其他自定义文件夹和第三方插件依赖请对照旧库检查。")


if __name__ == "__main__":
    os.umask(0o077)
    if sys.argv[1:] == ["--check-staged"]:
        from bootstrap import initialize

        verify(
            all(
                p.name == "new" and p.parent.name.startswith(".shiye-migration-")
                for p in (VAULT, DATA)
            ),
            "仅允许核对迁移暂存目录",
        )
        initialize(migrated=True)
        import kb

        for path in kb.STATE.glob("*.json"):
            kb.check(kb.load(path.stem))
        sys.exit(0)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("old", type=Path)
    parser.add_argument(
        "--with-runtime",
        action="store_true",
        help="仅在同一台机器上复用可信的模型和 Python 依赖",
    )
    args = parser.parse_args()
    migrate(args.old.absolute(), args.with_runtime)
