#!/usr/bin/env python3
"""Build only from a clean, reviewed Git commit, never from live vault files."""

from pathlib import Path
import hashlib
import os
import re
import subprocess
import sys
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
os.chdir(ROOT)


def git(*args):
    # Git encodes ZIP member dates in local time. Pin the archive clock so
    # builders in different time zones emit the same bytes for this commit.
    return subprocess.check_output(["git", *args], env={**os.environ, "TZ": "UTC0"})


def check_files(paths):
    allowed = {
        ".gitignore",
        "AGENTS.md",
        "README.md",
        "LICENSE",
        "CHANGELOG.md",
        "VERSION",
        "shiye",
        "kb",
        "research",
        "启动Codex",
        "打开研究看板",
        "scripts/migrate.py",
        "deploy/obsidian/app.json",
        "deploy/obsidian/templates.json",
        "deploy/home.md",
        "deploy/knowledge-station.service.in",
        "deploy/vault/06-Templates/个人想法.md",
        "deploy/vault/06-Templates/来源记录.md",
        "deploy/vault/07-Guide/使用手册.md",
        "deploy/vault/07-Guide/协作手册.md",
        "deploy/vault/07-Guide/项目与许可.md",
        "deploy/vault/07-Guide/V4使用指南.md",
    }
    for name in paths:
        if name in allowed:
            continue
        if not re.fullmatch(
            r"(?:src/(?:server/|research/)?[\w-]+\.py|src/research/studio\.html|src/web/(?:lib/)?[\w.-]+\.(?:LICENSE|html|js|css|svg)|(?:tests|scripts)/[\w-]+\.(?:py|sh)|\.agents/skills/[\w-]+/(?:SKILL\.md|agents/openai\.yaml|LICENSE|references/[\w-]+\.md))",
            name,
        ):
            raise SystemExit(f"文件不属于发布清单，请先审查 {name}")


def build():
    if git("status", "--porcelain", "--untracked-files=all"):
        raise SystemExit("请先检查并提交程序变更。发行包只从 HEAD 创建。")
    rev = git("rev-parse", "HEAD").decode().strip()
    version = git("show", rev + ":VERSION").decode().strip()
    if not git("show", rev + ":LICENSE").startswith(b"MIT License"):
        raise SystemExit("请检查项目许可证")
    if not re.fullmatch(r"\d+\.\d+\.\d+(?:-[a-z0-9.]+)?", version):
        raise SystemExit("版本号格式有误")
    names = (
        git("ls-tree", "-r", "--name-only", "-z", rev).decode().rstrip("\0").split("\0")
    )
    check_files(names)
    dest = ROOT / "dist"
    if dest.is_symlink():
        raise SystemExit("dist 不可为符号链接")
    dest.mkdir(exist_ok=True)
    output = dest / f"Shiye-{version}.zip"
    with tempfile.TemporaryDirectory(dir=dest) as tmp:
        archive = Path(tmp) / output.name
        git(
            "archive",
            "--format=zip",
            "--prefix=KnowledgeStation/",
            "-o",
            str(archive),
            rev,
        )
        with zipfile.ZipFile(archive) as z:
            if z.testzip() or {
                n.filename[len("KnowledgeStation/") :]
                for n in z.infolist()
                if not n.is_dir()
            } != set(names):
                raise SystemExit("压缩包清单校验失败")
            for item in z.infolist():
                if item.is_dir():
                    continue
                if (item.external_attr >> 16) & 0o170000 == 0o120000:
                    raise SystemExit("发布包含符号链接")
                text = z.read(item).decode("utf-8")
                if re.search(
                    r"/(?:home|Users)/[^/ \n]+/|-----BEGIN (?:OPENSSH |RSA )?PRIVATE KEY-----|\bsk-[a-zA-Z0-9_-]{35,}",
                    text,
                ):
                    raise SystemExit("发现疑似本机路径或敏感字段 " + item.filename)
        subprocess.run([sys.executable, "tests/release.py", str(archive)], check=True)
        sha = hashlib.sha256(archive.read_bytes()).hexdigest()
        archive.replace(output)
        output.with_suffix(".zip.sha256").write_text(f"{sha}  {output.name}\n")
        print(f"{output.name}  {sha}\nGit {rev} · {len(names)} files")


if __name__ == "__main__":
    build()
