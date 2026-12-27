"""Orca task worker. Stream only public Codex messages, never internal/tool events."""

from pathlib import Path
import sys, subprocess, os, json, time, re, shutil, signal, queue, threading

from bridge import APP, JOBS


def worker(job, task, attempt):
    if not all(re.fullmatch("[a-zA-Z0-9_-]{1,60}", s) for s in [job, task, attempt]):
        raise ValueError("任务编号无效")
    work = JOBS / job / task / attempt
    if work.resolve() != work or not work.is_dir():
        raise ValueError("任务目录不可用")
    os.umask(0o077)
    t = time.time()
    with (work / "started").open("x") as mark:
        mark.write(str(t))

    def put(name, text):
        tmp = work / (name + ".tmp")
        tmp.write_text(text)
        tmp.replace(work / name)

    proc = None

    def send(method, data, ident=None):
        msg = {"method": method, "params": data}
        if ident is not None:
            msg["id"] = ident
        proc.stdin.write(json.dumps(msg) + "\n")
        proc.stdin.flush()

    q = queue.Queue()

    def events():
        try:
            for raw in proc.stdout:
                try:
                    q.put(json.loads(raw))
                except ValueError:
                    continue
        finally:
            q.put(None)

    error = ""
    print("KnowledgeStation ·", job, task, flush=True)
    tid = turn = None
    messages = {}
    last = ""
    phase = "连接 Codex"
    cancelled = lambda: (work / "cancel").exists()
    try:
        if cancelled():
            raise InterruptedError
        codex = shutil.which("codex") or str(Path.home() / ".bun/bin/codex")
        with open(work / "diagnostic.log", "wb") as log:
            proc = subprocess.Popen(
                [codex, "app-server", "--listen", "stdio://"],
                cwd=APP,
                stdin=subprocess.PIPE,
                stdout=subprocess.PIPE,
                stderr=log,
                start_new_session=True,
                text=True,
                bufsize=1,
            )
        threading.Thread(target=events, daemon=True).start()
        put("phase", phase)
        send(
            "initialize",
            {
                "clientInfo": {
                    "name": "knowledge_station",
                    "version": (APP / "VERSION").read_text().strip(),
                }
            },
            1,
        )
        while True:
            if cancelled() or time.time() - t > 480:
                if tid and turn:
                    try:
                        send("turn/interrupt", {"threadId": tid, "turnId": turn}, 8)
                    except BrokenPipeError:
                        pass
                if cancelled():
                    raise InterruptedError
                raise TimeoutError("执行超过 8 分钟")
            try:
                msg = q.get(timeout=0.25)
            except queue.Empty:
                continue
            if msg is None:
                raise RuntimeError("Codex 连接中断")
            mid = msg.get("id")
            m = msg.get("method")
            p = msg.get("params") or {}
            res = msg.get("result") or {}
            if m and mid is not None:
                proc.stdin.write(
                    json.dumps(
                        dict(
                            id=mid,
                            error=dict(
                                code=-32601, message="Interactive tools disabled"
                            ),
                        )
                    )
                    + "\n"
                )
                proc.stdin.flush()
                continue
            if "error" in msg:
                raise RuntimeError(msg["error"].get("message", "Codex 调用失败")[:260])
            if mid == 1:
                send("initialized", {})
                send(
                    "thread/start",
                    dict(
                        cwd=str(APP),
                        approvalPolicy="never",
                        sandbox="read-only",
                        ephemeral=True,
                    ),
                    2,
                )
            elif mid == 2:
                tid = res["thread"]["id"]
                arg = dict(
                    threadId=tid,
                    input=[
                        dict(
                            type="text",
                            text=(work / "prompt").read_text(),
                            text_elements=[],
                        )
                    ],
                )
                if (work / "schema.json").exists():
                    arg["outputSchema"] = json.loads((work / "schema.json").read_text())
                put("phase", "已提交材料")
                send("turn/start", arg, 3)
            elif mid == 3 or m == "turn/started":
                turn = (res if mid == 3 else p)["turn"]["id"]
                put("phase", "正在分析")
            elif m == "item/agentMessage/delta":
                key = p["itemId"]
                messages[key] = messages.get(key, "") + p["delta"]
                if phase != "生成结果":
                    phase = "生成结果"
                    put("phase", phase)
                put("stream", messages[key])
            elif m == "item/completed" and p["item"]["type"] == "agentMessage":
                last = p["item"].get("text", "")
                put("stream", last)
            elif m == "turn/completed":
                if p["turn"]["status"] != "completed":
                    raise RuntimeError(
                        (p["turn"].get("error") or {}).get("message", "模型未完成")[
                            :240
                        ]
                    )
                if not last.strip():
                    raise ValueError("未收到正文")
                put("answer", last)
                print(last[:4000], flush=True)
                break
    except InterruptedError:
        error = "已停止"
    except Exception as e:
        error = str(e)[:270] or "Codex 未返回有效结果"
    finally:
        if proc is not None:
            try:
                proc.stdin.close()
                proc.wait(timeout=1.5)
            except (subprocess.TimeoutExpired, BrokenPipeError):
                if proc.poll() is None:
                    try:
                        os.killpg(proc.pid, signal.SIGTERM)
                        proc.wait(timeout=3)
                    except subprocess.TimeoutExpired:
                        os.killpg(proc.pid, signal.SIGKILL)
                        proc.wait()
                    except ProcessLookupError:
                        pass
        if cancelled():
            error = "已停止"
        put(
            "result.json",
            json.dumps(
                dict(ok=not error, error=error, seconds=round(time.time() - t, 1)),
                ensure_ascii=False,
            ),
        )
        print(error or "完成", flush=True)


if __name__ == "__main__":
    worker(*sys.argv[1:])
