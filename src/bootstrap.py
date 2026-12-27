"""Provision missing files only. An old, populated installation requires migration."""

import json
import os
from layout import APP, VAULT, DATA, BINDING, BINDING_RECORD, managed, check_binding

FOLDERS = (
    "00-Inbox",
    "01-Sources",
    "02-Thoughts",
    "03-Wiki",
    "04-Articles",
    "05-Reviews",
    "06-Templates",
    "07-Guide",
    "08-Research",
)
SEEDS = {
    "06-Templates": ("个人想法.md", "来源记录.md"),
    "07-Guide": ("V4使用指南.md", "使用手册.md", "协作手册.md", "项目与许可.md"),
}


def create(path, content):
    if path.resolve() != path:
        raise ValueError(f"拒绝写入链接路径 {path}")
    try:
        with path.open("xb") as target:
            target.write(content)
    except FileExistsError:
        if not path.is_file():
            raise


def initialize(*, migrated=False):
    os.umask(0o077)
    if (APP / ".station/state").exists() or (VAULT / ".station").exists():
        raise SystemExit(
            "检测到旧式混合目录。请先备份，并用独立程序执行 ./shiye migrate。"
        )
    if BINDING.exists():
        check_binding()
    elif not migrated and any(p.exists() and any(p.iterdir()) for p in (VAULT, DATA)):
        raise SystemExit("新安装需要空目录。请先迁移旧库或恢复配套的 layout.json。")
    for base, names in (
        (VAULT, FOLDERS),
        (
            DATA,
            ("state", "research/runs", "research/jobs", "local", "exports", "runtime"),
        ),
    ):
        for name in names:
            path = base / name
            if path.resolve() != path:
                raise ValueError(f"请核对目录 {path}")
            path.mkdir(mode=0o700, parents=True, exist_ok=True)
    obsidian = VAULT / ".obsidian"
    if obsidian.resolve() != obsidian:
        raise ValueError("拒绝链接的 Obsidian 配置")
    if not obsidian.exists():
        obsidian.mkdir()
        for name in ("app.json", "templates.json"):
            create(obsidian / name, (APP / "deploy/obsidian" / name).read_bytes())
    for folder, names in SEEDS.items():
        for name in names:
            target = VAULT / folder / name
            if not target.exists():
                create(target, (APP / "deploy/vault" / folder / name).read_bytes())
    create(VAULT / "工作台.md", (APP / "deploy/home.md").read_bytes())
    create(
        managed(BINDING),
        json.dumps(BINDING_RECORD, ensure_ascii=False).encode(),
    )
    check_binding()


if __name__ == "__main__":
    initialize()
