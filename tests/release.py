"""Exercise a release in a disposable vault with no real config or Orca executable."""

import json, os, re, socket, subprocess, sys, tempfile, time, zipfile
from pathlib import Path
from urllib.request import Request, build_opener, ProxyHandler
from urllib.error import URLError


def check(condition, label):
    if not condition:
        raise RuntimeError(label)


def smoke(archive):
    with tempfile.TemporaryDirectory(prefix="拾页 release ") as tmp:
        root = Path(tmp) / "KnowledgeStation"
        with zipfile.ZipFile(archive) as z:
            for entry in z.infolist():
                check(
                    (Path(tmp) / entry.filename).resolve().is_relative_to(root),
                    "Unexpected archive path",
                )
                path = Path(z.extract(entry, tmp))
                if not entry.is_dir() and (entry.external_attr >> 16) & 0o111:
                    path.chmod(0o755)
        env = dict(
            PATH="/usr/bin:/bin", HOME=tmp, LANG="C.UTF-8", PYTHONDONTWRITEBYTECODE="1"
        )

        def run(*cmd):
            return subprocess.check_output(
                cmd, cwd=root, env=env, timeout=45, text=True
            ).strip()

        check(
            run("./shiye", "version") == (root / "VERSION").read_text().strip(),
            "VERSION",
        )
        for notice in (
            "LICENSE",
            ".agents/skills/obsidian-markdown/LICENSE",
            "src/web/lib/d3.LICENSE",
            "src/web/lib/markdown-it.LICENSE",
            "src/web/lib/lucide-static.LICENSE",
        ):
            check("Copyright" in (root / notice).read_text(), "missing license " + notice)
        for file in [
            "shiye",
            "kb",
            "research",
            "启动Codex",
            "打开研究看板",
            "scripts/restore.sh",
        ]:
            check(os.access(root / file, os.X_OK), file + " is not executable")
            run("bash", "-n", file)
        original = {
            p.relative_to(root): p.read_bytes() for p in root.rglob("*") if p.is_file()
        }
        run("./shiye", "test")
        run("./shiye", "init")
        vault = Path(run("./shiye", "paths", "vault"))
        data = Path(run("./shiye", "paths", "data"))
        home = vault / "工作台.md"
        home.write_text("保留初次使用后的编辑")
        run("./shiye", "init")
        check(home.read_text() == "保留初次使用后的编辑", "init overwrote edits")
        service = Path(run("/usr/bin/python3", "scripts/service.py")).read_text()
        check(
            str(root / "shiye") in service
            and str(vault) in service
            and str(data) in service
            and "@ROOT@" not in service,
            "service template",
        )
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
        url = f"http://127.0.0.1:{port}"
        env["SHIYE_PORT"] = str(port)
        http = build_opener(ProxyHandler({}))
        proc = subprocess.Popen(
            ["./shiye", "start"], cwd=root, env=env, stdout=subprocess.PIPE
        )
        try:
            for _ in range(80):
                try:
                    html = http.open(url, timeout=2).read().decode()
                    break
                except URLError:
                    if proc.poll() is not None:
                        raise RuntimeError("Server exited before startup")
                    time.sleep(0.1)
            else:
                raise RuntimeError("Server startup timed out")
            key = re.search(r'name="station" content="([^"]+)"', html)[1]
            check(key and key != "__KEY__", "station token")
            for path in re.findall(r'(?:src|href)="(/[^"]+)"', html):
                check(http.open(url + path, timeout=3).status == 200, path)

            def api(op, **data):
                req = Request(
                    url + "/api/" + op,
                    json.dumps(data).encode(),
                    headers={"Content-Type": "application/json", "X-Station": key},
                )
                out = json.load(http.open(req, timeout=5))
                return out["data"]

            state = api("state")
            check(
                not state["topics"]
                and not state["runs"]
                and not state["ranking"]
                and not state["libraries"],
                "non-empty vault",
            )
            check(
                not state["ideas"] and not state["options"], "leaked development files"
            )
            check(
                all(
                    f["path"].startswith(("06-Templates/", "07-Guide/"))
                    or f["path"] == "工作台.md"
                    for f in state["files"]
                ),
                "unexpected content in library",
            )
            p = api("note", title="验收素材", body="# 一份材料\n\n新机启动检索试验")
            check(api("search", query="新机启动检索试验")[0]["path"] == p, "search")
            run("./kb", "ingest", "验收", "analysis", p)
            run("./kb", "check", "验收")
            check(api("check") == 1, "topic check")
            run("./research", "render")
            check((data / "exports/研究看板.html").is_file(), "offline dashboard")
            check(not run("./research", "status"), "unexpected history")
            check((data / "state/验收.json").exists(), "missing separate topic state")
            check(
                not (vault / ".station").exists() and not (vault / "src").exists(),
                "mixed vault",
            )
            check(
                original
                == {
                    p.relative_to(root): p.read_bytes()
                    for p in root.rglob("*")
                    if p.is_file()
                },
                "application changed during use",
            )
            check(state["health"]["paths"]["vault"] == str(vault), "wrong web vault")
        finally:
            proc.terminate()
            proc.wait(timeout=8)
        print(
            "PASS · fresh install, loopback API, assets, search, CLI, offline dashboard"
        )


if __name__ == "__main__":
    smoke(Path(sys.argv[1]))
