"""KnowledgeStation loopback-only service."""

from pathlib import Path
import fcntl, json, os, re, threading, time
from vault import (
    LOCK,
    V,
    apply,
    catalog,
    curated,
    digest,
    kb,
    local,
    markdown,
    newnote,
    pref,
    readrun,
    require,
    revise,
    runs,
    settings,
    stamp,
    states,
    upload,
    writing,
)
from bridge import COORDINATOR, orca
from layout import APP, VAULT, DATA, RUN_LOCK, managed
import engine, semantic, secrets, library4 as lib, deepscan
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from urllib.parse import urlsplit, unquote
import mimetypes

os.umask(0o077)
PORT = int(os.environ.get("SHIYE_PORT", "8787"))
require(1 <= PORT <= 65535, "端口超出范围")
HOST = f"127.0.0.1:{PORT}"
ORIGIN = "http://" + HOST
KEY = secrets.token_hex(24)
WEB = V.parent / "web"
active = ""
health = {"orca": None, "scan": False, "error": ""}


def schedule():
    while True:
        try:
            try:
                result = orca("worktree", "show", "--worktree", "path:" + str(APP))
                health["orca"] = str(APP) in json.dumps(result, ensure_ascii=False)
            except Exception:
                health["orca"] = False
            h = pref()["interval"]
            if h and time.time() - health.get("leadScan", 0) > h * 3600:
                with LOCK:
                    leads(visible())
                    health["leadScan"] = time.time()
            if (
                h
                and semantic.net
                and time.time() - semantic.snapshot()["time"] > h * 3600
            ):
                discover()
        except Exception as e:
            health["error"] = str(e)[:150]
        time.sleep(30)


def visible():
    with LOCK:
        hidden = set(pref()["hidden"])
        return [f for f in catalog()[0] + lib.sources()[0] if f["path"] not in hidden]


def discover():
    with LOCK:
        require(semantic.net, "语义模型尚未加载")
        if health["scan"]:
            return
        health.update(scan=True, error="")
    try:
        group = visible()
        return semantic.scan([f for f in group if not f.get("external")])
    finally:
        health.update(scan=False)


def execute(r, until, lock, single):
    global active
    try:
        engine.process(r, until, single)
    except Exception as ex:
        r.update(status="failed", error=str(ex)[:500])
        engine.persist(r)
    finally:
        with LOCK:
            active = ""
            lock.close()


def launch(x, resume):
    global active
    require(not active, "已有研究进行中，请完成或停止后再试")
    lock = managed(COORDINATOR).open("a")
    try:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("已在其他窗口调度研究")
        until = x.get("until", "article")
        require(until in engine.PHASES, "阶段无效")
        single = x.get("agent") if resume else None
        if resume:
            r = readrun(x["id"])
            require(r["status"] != "done", "研究已完成")
            if single:
                pending = [a for a in r["agents"] if a["status"] != "done"]
                require(
                    not any(a["status"] == "running" for a in pending),
                    "请先恢复当前研究",
                )
                require(
                    pending
                    and any(
                        a["id"] == single and a["phase"] == pending[0]["phase"]
                        for a in pending
                    ),
                    "此任务未就绪",
                )
            if "brief" in x:
                require(
                    not any(
                        a["id"] == "article" and a["status"] == "done"
                        for a in r["agents"]
                    ),
                    "已成文",
                )
                require(len(x["brief"]) <= 6000, "提纲最多 6000 字")
                r.setdefault("briefHistory", []).append(r.get("brief", ""))
                r["brief"] = x["brief"]
            managed(engine.JOBS / r["id"] / "stop").unlink(missing_ok=True)
        else:
            mode = x.get("mode", "short")
            require(mode in ["short", "deep", "custom"], "请选择篇幅")
            target = {"short": 700, "deep": 3600}.get(mode) or int(x["length"])
            require(500 <= target <= 8000, "自定篇幅为 500 至 8000 字")
            brief = x.get("brief", "").strip()
            require(len(brief) <= 6000, "提纲最多 6000 字")
            if "selection" in x:
                require(
                    2 <= len(x["question"].strip()) <= 600
                    and 2 <= int(x["workers"]) <= 6,
                    "请确认研究问题和分工数量",
                )
                result = orca("worktree", "show", "--worktree", "path:" + str(APP))
                require(
                    str(APP) in json.dumps(result, ensure_ascii=False),
                    "请先在 Orca 打开拾页程序目录",
                )
                with managed(RUN_LOCK).open("a") as fd:
                    fcntl.flock(fd, fcntl.LOCK_EX)
                    curated(x["topic"], x["selection"])
                    r = engine.init(
                        x["topic"],
                        x["question"],
                        int(x["workers"]),
                        brief=brief,
                        mode=mode,
                        target=target,
                    )
            else:
                r = engine.init(
                    x["topic"],
                    x["question"],
                    int(x["workers"]),
                    brief=brief,
                    mode=mode,
                    target=target,
                )
        active = r["id"]
        threading.Thread(
            target=execute, args=(r, until, lock, single), daemon=True
        ).start()
        return active
    except Exception:
        active = ""
        lock.close()
        raise


def stop(x):
    r = readrun(x["id"])
    require(r["status"] == "running" or r["id"] == active, "此轮已暂停或结束")
    key = x.get("agent")
    if not key:
        flag = managed(engine.JOBS / r["id"] / "stop")
        flag.parent.mkdir(parents=True, exist_ok=True)
        flag.touch()
    seen = False
    for a in r["agents"]:
        if a["status"] == "running" and (not key or a["id"] == key):
            (engine.attempt(r, a) / "cancel").touch()
            seen = True
    require(not key or seen, "该任务已结束")


def live(events=False):
    # Send only the latest batch in live events. The browser fetches the full catalog at phase boundaries.
    if events:
        path = max(engine.RUNS.glob("*.json"), key=stamp, default=None)
        items = [readrun(path.stem)] if path else []
    else:
        items = runs()
    for r in items:
        r["sourcePaths"] = [x["path"] for x in r["sources"]]
        for k in ["sources", "saved", "baseline"]:
            r.pop(k, None)
        for a in r["agents"]:
            if a["status"] == "running":
                folder = engine.attempt(r, a)
                for key in ("phase", "stream"):
                    p = managed(folder / key)
                    if p.exists():
                        a["progress" if key == "phase" else "live"] = p.read_text()[
                            :100000
                        ]
                if (folder / "cancel").exists():
                    a["progress"] = "正在停止"
    return dict(
        active=active,
        runs=items,
        health=dict(
            health,
            **semantic.messages,
            deep=deepscan.progress(),
            model=semantic.MODEL,
            paths=dict(app=str(APP), vault=str(VAULT), data=str(DATA)),
            scanned=semantic.snapshot()["time"],
        ),
    )


_ideas = (None, [])


def leads(files):
    global _ideas
    key = tuple((f["path"], f["rev"], f["kind"]) for f in files)
    if key != _ideas[0]:
        _ideas = (key, lib.suggestions(files))
    return _ideas[1]


def api(name, x):
    if name == "search":
        return semantic.search(x["query"], visible(), bool(x.get("literal")))
    if name == "scan":
        return discover()
    with LOCK:
        if name == "state":
            f, t = catalog()
            lib.lineage(f)
            extra, libs = lib.sources()
            f += extra
            hidden = set(pref()["hidden"])
            shown = [i for i in f if i["path"] not in hidden]
            ideas = leads(shown)
            return dict(
                files=f,
                libraries=libs,
                ideas=ideas,
                ranking=deepscan.saved(shown),
                options=deepscan.candidates(shown),
                topics=t,
                pref=pref(),
                digest=semantic.snapshot(),
                **live(),
            )
        if name == "deepStart":
            require(not active, "已有研究在运行")
            group = visible()
            payload = deepscan.prepare(group, leads(group), x["selection"])
            return deepscan.start(payload, visible, x.get("force") is True)
        if name == "deepStop":
            return deepscan.cancel(x["id"])
        if name == "library":
            lib.switch(x["id"], x["enabled"] is True)
            semantic.index = {}
            return
        if name == "diff":
            return lib.compare(x["a"], x["b"])
        if name in ("promote", "approve"):
            require(
                not active or readrun(active)["topic"] != x["topic"],
                "请等待当前专题研究完成",
            )
            return lib.promote(x) if name == "promote" else lib.approve(x)
        if name == "check":
            for state in states():
                kb.check(state)
            return len(states())
        if name == "doc":
            if x["path"].startswith(lib.EXT):
                b = lib.external(x["path"])
                return dict(body=b.decode("utf-8-sig"), rev=digest(b))
            p = markdown(x["path"])
            b = p.read_bytes()
            return dict(body=b.decode("utf-8-sig", "replace"), rev=digest(b))
        if name == "writing":
            return writing(x)
        if name == "note":
            return newnote(x["title"], x["body"])
        if name == "edit":
            return revise(x["path"], x["body"], x["rev"])
        if name == "upload":
            return upload(x["name"], x["data"])
        if name == "ingest":
            if active:
                require(
                    readrun(active)["topic"] != x["topic"], "该专题研究中，请结束后归入"
                )
            return apply(x["topic"], x["files"])
        if name == "toggle":
            k = x["key"]
            v = x["value"]
            require(
                k in ["favorites", "hidden", "dismissed"] and isinstance(v, str),
                "操作无效",
            )
            arr = pref()[k]
            if v in arr:
                arr.remove(v)
            else:
                arr.append(v)
            return settings(**{k: arr})
        if name == "schedule":
            require(x["interval"] in [0, 6, 24, 168], "不支持的间隔")
            return settings(interval=x["interval"])
        if name in ("start", "resume"):
            return launch(x, name == "resume")
        if name == "stop":
            return stop(x)
        raise ValueError("未知操作")


def pack(data):
    return json.dumps(data, ensure_ascii=False, separators=(",", ":")).encode()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def headers_for(self, kind, n=None, status=200):
        self.send_response(status)
        self.send_header("Content-Type", kind)
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header(
            "Content-Security-Policy",
            "default-src 'self'; style-src 'self' 'unsafe-inline'; base-uri 'none'; object-src 'none'; frame-ancestors 'none'; form-action 'none'",
        )
        if n is not None:
            self.send_header("Content-Length", str(n))
        self.end_headers()

    def reply(self, b, kind="application/json; charset=utf-8", code=200):
        self.headers_for(kind, len(b), code)
        self.wfile.write(b)

    def allowed(self):
        return (
            self.headers.get("Host") == HOST
            and self.headers.get("Origin", ORIGIN) == ORIGIN
            and self.headers.get("Sec-Fetch-Site", "none") in ("none", "same-origin")
        )

    def do_POST(self):
        if (
            not self.allowed()
            or self.headers.get("X-Station") != KEY
            or self.headers.get_content_type() != "application/json"
        ):
            return self.reply(b"{}", code=403)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            require(0 < n <= 18 * 1024**2, "请求过大")
            data = json.loads(self.rfile.read(n))
            result = api(self.path.removeprefix("/api/"), data)
            self.reply(pack({"data": result}))
        except Exception as e:
            self.reply(pack({"error": str(e)[:600]}), code=400)

    def do_GET(self):
        if self.headers.get("Host") != HOST:
            return self.reply(b"", code=403)
        url = urlsplit(self.path)
        if url.path == "/events":
            if not self.allowed() or url.query != KEY:
                return self.reply(b"", code=403)
            self.headers_for("text/event-stream")
            old = None
            try:
                i = 0
                while True:
                    data = pack(live(True))
                    if data != old:
                        self.wfile.write(b"data: " + data + b"\n\n")
                        old = data
                    elif i % 20 == 0:
                        self.wfile.write(b": ok\n\n")
                    self.wfile.flush()
                    time.sleep(0.5 if active else 1.5)
                    i += 1
            except (OSError, ValueError):
                pass
            return
        if url.path.startswith("/asset/") and self.allowed():
            p = unquote(url.path[7:])
            if re.fullmatch("[a-f0-9]{16}[.](pdf|csv|docx)", p):
                path = local(Path("00-Inbox/附件") / p)
                if path.is_file():
                    return self.reply(path.read_bytes(), "application/octet-stream")
        p = WEB / ("index.html" if url.path == "/" else url.path[1:])
        if (
            p.resolve() != p
            or WEB not in p.parents
            or p.suffix not in [".html", ".js", ".css", ".svg"]
            or not p.is_file()
        ):
            return self.reply(b"", code=404)
        b = p.read_bytes()
        if p.suffix == ".html":
            b = b.replace(b"__KEY__", KEY.encode())
        self.reply(b, mimetypes.guess_type(p.name)[0] + "; charset=utf-8")


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    deepscan.recover()
    threading.Thread(target=schedule, daemon=True).start()
    print(ORIGIN)
    server.serve_forever()
