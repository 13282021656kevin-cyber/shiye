"""Local Chinese embeddings, document-level hybrid retrieval and a scheduled research digest."""

import json, re, threading, time
from vault import LOCAL, digest, readjson, write_state
from layout import DATA, managed
import sqlite3
from library4 import read_any as read

try:
    import numpy as np, onnxruntime as ort
    from tokenizers import Tokenizer

    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 3
    opts.inter_op_num_threads = 1
    net = ort.InferenceSession(
        str(DATA / "runtime/model/bge.onnx"),
        sess_options=opts,
        providers=["CPUExecutionProvider"],
    )
    tk = Tokenizer.from_file(str(DATA / "runtime/model/tokenizer.json"))
    tk.enable_padding()
    tk.enable_truncation(max_length=512)
except Exception as exc:
    if (DATA / "runtime/model/bge.onnx").exists():
        print("语义模型加载失败，使用关键词检索", exc)
    net = None
MODEL = "BGE-small-zh" if net else "关键词"
worklock = threading.Lock()
index = {}
messages = {"busy": False, "indexed": 0}


def encode(arr):
    batch = tk.encode_batch(arr)
    x = {
        k: np.array([getattr(b, attr) for b in batch], dtype=np.int64)
        for k, attr in [
            ("input_ids", "ids"),
            ("attention_mask", "attention_mask"),
            ("token_type_ids", "type_ids"),
        ]
    }
    vec = net.run(None, x)[0][:, 0]
    return vec / np.maximum(1e-9, np.linalg.norm(vec, axis=1, keepdims=True))


def clean(s):
    return re.sub(
        r"\s+", " ", re.sub(r"\[\[.*?\]\]|^---\n.*?\n---\n", "", s, flags=re.S)
    ).strip()


def refresh(files):
    global index
    if net is None:
        return
    with worklock:
        if {f["path"]: f["rev"] for f in files if f["size"]} == {
            p: v[0] for p, v in index.items()
        }:
            return
        messages.update(busy=True)
        try:
            db = sqlite3.connect(managed(LOCAL / "vectors.sqlite"))
            db.execute("create table if not exists bge(id text primary key, vec blob)")
            keep = {}
            pending = {}
            mapped = {}
            persistent = set()
            for f in files:
                p = f["path"]
                key = f["rev"]
                if not f["size"]:
                    continue
                if p in index and key == index[p][0]:
                    keep[p] = index[p]
                    continue
                text = clean(read(p)) or f["title"]
                chunks = [
                    text[i : i + 380] for i in range(0, max(1, len(text) - 35), 335)
                ]
                seq = [digest((f["title"] + "\n" + txt).encode()) for txt in chunks]
                mapped[p] = (key, chunks, seq)
                if not f.get("external"):
                    persistent.update(seq)
                for k, x in zip(seq, chunks):
                    if k not in pending:
                        pending[k] = f["title"][:60] + " " + x
            vectors = {}
            missing = []
            for k in pending:
                row = db.execute("select vec from bge where id=?", (k,)).fetchone()
                if row:
                    vectors[k] = np.frombuffer(row[0], dtype=np.float32)
                else:
                    missing.append(k)
            for n in range(0, len(missing), 8):
                part = missing[n : n + 8]
                for k, v in zip(part, encode([pending[i] for i in part])):
                    vectors[k] = v
                    if k in persistent:
                        db.execute(
                            "insert or replace into bge values (?,?)", (k, v.tobytes())
                        )
                db.commit()
            for p, (key, chunks, seq) in mapped.items():
                mat = np.stack([vectors[k] for k in seq])
                mean = mat.mean(0)
                mean /= np.linalg.norm(mean) + 1e-8
                keep[p] = (key, chunks, mat, mean)
            index = keep
            messages.update(indexed=len(index))
            db.close()
        finally:
            messages.update(busy=False)


def search(q, files, literal=False):
    q = q.strip()[:250]
    if not q:
        return []
    use = not literal and net is not None
    if use:
        refresh(files)
    vectors = index
    emb = encode(["为这个句子生成表示以用于检索相关文章：" + q])[0] if use else None
    out = []
    for f in files:
        p = f["path"]
        text = read(p)
        a = text.lower().find(q.lower())
        title = q.lower() in (f["title"] + " " + f["stem"]).lower()
        tokens = q.lower().split()
        multi = (
            len(tokens) > 1
            and all(t in (f["title"] + " " + text).lower() for t in tokens)
            and not literal
        )
        if multi and a < 0:
            a = text.lower().find(tokens[0])
        title = title or multi
        sim = 0
        body = text[max(0, a - 40) : max(0, a - 40) + 140]
        if use and p in vectors:
            vec = vectors[p]
            scores = vec[2] @ emb
            i = int(scores.argmax())
            sim = float(scores[i])
            if a < 0:
                body = vec[1][i][:140]
        if title or a >= 0 or (use and sim > 0.36):
            out.append(
                dict(
                    path=p,
                    score=round(sim, 4),
                    literal=a >= 0 or title,
                    excerpt=clean(body),
                    rank=sim + 0.28 * title + 0.14 * (a >= 0),
                )
            )
    return sorted(out, key=lambda x: -x["rank"])[:80]


DIGEST = LOCAL / "discovery.json"


def snapshot():
    return readjson(DIGEST, {"time": 0, "pairs": []})


def scan(files):
    refresh(files)
    vectors = index
    pool = []
    seen = set()
    for f in sorted(files, key=lambda f: f["kind"] == "收件箱"):
        if (
            f["kind"]
            in ["任务记录", "模板", "手册", "索引", "大纲", "修订说明", "核查"]
            or f["size"] < 30
            or f["rev"] in seen
            or f["stem"] == "工作台"
        ):
            continue
        seen.add(f["rev"])
        if f["path"] in vectors:
            pool.append(f)
    pairs = []
    if pool:
        means = np.stack([vectors[f["path"]][3] for f in pool])
        for i, l in enumerate(pool):
            scores = means[:i] @ means[i]
            for j in np.argsort(-scores)[:18]:
                r = pool[j]
                sim = float(scores[j])
                if (
                    r["stem"] in l["refs"]
                    or l["stem"] in r["refs"]
                    or not 0.43 < sim < 0.975
                ):
                    continue
                if (
                    l["kind"] == r["kind"]
                    and l["topic"] == r["topic"]
                    and l["kind"] in ["文章", "专题"]
                ):
                    continue
                a = vectors[l["path"]]
                b = vectors[r["path"]]
                ix = (
                    a[2] @ b[2].T
                    if len(a[1]) * len(b[1]) < 15000
                    else a[2][:30] @ b[2][:30].T
                )
                u, v = np.unravel_index(ix.argmax(), ix.shape)
                pair = dict(
                    id=digest("|".join(sorted([l["rev"], r["rev"]])).encode())[:18],
                    left=l["path"],
                    right=r["path"],
                    sim=round(sim, 3),
                    a=a[1][u][:180],
                    b=b[1][v][:180],
                    cross=bool(l["topic"] != r["topic"]),
                )
                pairs.append(pair)
    pairs.sort(key=lambda x: -x["sim"] - 0.13 * x["cross"])
    chosen = []
    freq = {}
    for pair in pairs:
        paths = [pair["left"], pair["right"]]
        if any(freq.get(p, 0) >= 3 for p in paths):
            continue
        chosen.append(pair)
        for p in paths:
            freq[p] = freq.get(p, 0) + 1
        if len(chosen) >= 32:
            break
    write_state(
        DIGEST,
        json.dumps(dict(time=time.time(), pairs=chosen), ensure_ascii=False),
        True,
    )
    return len(chosen)
