"""One application, one user vault, one private runtime. No data under the repo."""

from pathlib import Path
from itertools import combinations
import json
import os
import sys

APP = Path(__file__).resolve().parents[1]
HOME = Path.home()
VAULT = Path(os.environ.get("SHIYE_VAULT", HOME / "Documents/Shiye/KnowledgeStation"))
DATA = Path(os.environ.get("SHIYE_DATA", HOME / ".local/share/shiye"))
ROOTS = {"app": APP, "vault": VAULT, "data": DATA}
if ("SHIYE_VAULT" in os.environ) != ("SHIYE_DATA" in os.environ):
    raise SystemExit("请同时指定 SHIYE_VAULT 与 SHIYE_DATA，避免误用另一份数据。")


def overlaps(a, b):
    return a == b or a in b.parents or b in a.parents


def validate():
    for path in ROOTS.values():
        if (
            not path.is_absolute()
            or path.resolve() != path
            or path in (HOME, Path("/"))
        ):
            raise SystemExit(f"请使用独立、无符号链接的绝对目录 {path}")
    if any(overlaps(a, b) for a, b in combinations(ROOTS.values(), 2)):
        raise SystemExit("程序、知识库和运行目录不能相同或互相嵌套。")


validate()


def managed(path):
    """Only for internal state paths. No user-facing note API may use this."""
    p = Path(path)
    if not p.is_relative_to(DATA) or ".." in p.parts or p.resolve() != p:
        raise ValueError(f"无效运行数据路径 {p}")
    return p


BINDING_RECORD = {"format": 1, "vault": str(VAULT)}


BINDING = managed(DATA / "layout.json")
RUN_LOCK = DATA / "run.lock"
RESEARCH = DATA / "research"
EXPORT = DATA / "exports/研究看板.html"


def check_binding():
    if not BINDING.is_file():
        raise SystemExit("请先执行 ./shiye init，旧库请先迁移。")
    if json.loads(BINDING.read_text()) != BINDING_RECORD:
        raise SystemExit("运行数据与知识库不匹配，请检查路径。")
    if not VAULT.is_dir() or not (VAULT / ".obsidian").is_dir():
        raise SystemExit("原知识库不可用，请检查挂载和备份，已停止写入。")


if __name__ == "__main__":
    paths = {**ROOTS, "dashboard": EXPORT}
    if len(sys.argv) == 1:
        print(
            json.dumps(
                {k: str(v) for k, v in paths.items()}, ensure_ascii=False, indent=2
            )
        )
    elif len(sys.argv) == 2 and sys.argv[1] in paths:
        print(paths[sys.argv[1]])
    else:
        sys.exit("用法 ./shiye paths [app|vault|data|dashboard]")
