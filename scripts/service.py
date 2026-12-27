"""Render the user service into local state, never into version-controlled files."""

from pathlib import Path
import os
import tempfile
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "src"))
from layout import APP as ROOT, VAULT, DATA, check_binding


def render():
    check_binding()
    if any(c in "".join(map(str, (ROOT, VAULT, DATA))) for c in '"%$\\\n\r'):
        raise SystemExit("项目路径含有 systemd 特殊字符，请换到简单路径。")
    path = DATA / "service/knowledge-station.service"
    if path.resolve() != path:
        raise SystemExit("拒绝写入链接路径")
    path.parent.mkdir(parents=True, exist_ok=True)
    unit = (ROOT / "deploy/knowledge-station.service.in").read_text()
    with tempfile.NamedTemporaryFile(mode="w", dir=path.parent, delete=False) as f:
        f.write(
            unit.replace("@ROOT@", str(ROOT))
            .replace("@VAULT@", str(VAULT))
            .replace("@DATA@", str(DATA))
        )
    os.replace(f.name, path)
    return path


if __name__ == "__main__":
    print(render())
