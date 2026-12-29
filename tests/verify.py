"""Offline regression suite. Uses a disposable empty vault and deterministic Orca stub."""

import base64
import json
from pathlib import Path
import sys
import tempfile
import shutil
import subprocess
import os
import io
import zipfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parent
tmp = tempfile.TemporaryDirectory()
base_path = Path(tmp.name)
root = base_path / "测试库"
os.environ.update(SHIYE_VAULT=str(root), SHIYE_DATA=str(base_path / "运行 数据"))
sys.path.insert(0, str(HERE.parent / "src"))
sys.path.insert(0, str(HERE.parent / "src/server"))
import bootstrap

bootstrap.initialize()
import vault, engine

assert vault.ROOT == root


def send(name, text):
    return vault.upload(name, base64.b64encode(text.encode()).decode())


class Test(unittest.TestCase):
    def test_edit(self):
        p = send("test.txt", "第一版")
        self.assertEqual(send("test.txt", "第一版"), p)
        vault.revise(p["path"], "新内容", p["rev"])
        self.assertRaises(ValueError, vault.revise, p["path"], "并发修改", p["rev"])
        self.assertEqual(vault.read(p["path"]), "新内容")
        self.assertEqual(
            (vault.LOCAL / "revisions" / (p["rev"] + ".bak")).read_text(), "第一版"
        )

    @unittest.skipUnless(shutil.which("node"), "需要 Node.js")
    def test_math_renders_as_mathml(self):
        web = HERE.parent / "src/web"
        script = """
const [web, ...samples] = process.argv.slice(1);
const markdownit = require(web + '/lib/markdown.js');
globalThis.katex = require(web + '/lib/katex.min.js');
const md = markdownit({ html: false, breaks: true }).disable('image').use(require(web + '/math.js'));
console.log(JSON.stringify(samples.map((s) => md.render(s))));
"""
        samples = [
            "误差 $\\delta_t = r_t$。",
            "$$\n\\sum_l (\\gamma\\lambda)^l\n$$",
            "价格 $5 到 $10",
            "写作 \\$x\\$",
        ]
        inline, block, money, escaped = json.loads(
            subprocess.run(
                ["node", "-e", script, str(web), *samples],
                capture_output=True,
                text=True,
                check=True,
            ).stdout
        )
        self.assertIn("<math", inline)
        self.assertNotIn("$", inline)
        self.assertIn('<div class="math">', block)
        self.assertIn('display="block"', block)
        self.assertEqual(money, "<p>价格 $5 到 $10</p>\n")
        self.assertEqual(escaped, "<p>写作 $x$</p>\n")

    def test_card_summary_skips_headings(self):
        note = root / "00-Inbox/提要.md"
        note.write_text(
            "# 提要\n\n## 这一篇想回答什么\n\n步长怎么定。\n\n## 大纲\n### 1. 直觉\n- 一步走太远会崩\n",
            encoding="utf-8",
        )
        try:
            card = next(f for f in vault.catalog()[0] if f["path"] == "00-Inbox/提要.md")
            self.assertEqual(card["summary"], "步长怎么定。 - 一步走太远会崩")
        finally:
            note.unlink()

    def test_formats(self):
        self.assertEqual(send("随想.md", "我想试试")["kind"], "thought")
        self.assertEqual(send("数据.csv", "x,y\n1,2")["kind"], "source")
        b = io.BytesIO()
        with zipfile.ZipFile(b, "w") as z:
            z.writestr("word/document.xml", "<doc><p><t>正文</t></p></doc>")
        self.assertEqual(vault.extract("文档.docx", b.getvalue()), "正文")
        self.assertRaises(ValueError, vault.extract, "空.md", b" ")
        self.assertRaises(ValueError, vault.extract, "不可导入.exe", b"wrong")

    def test_storage_boundary(self):
        from layout import DATA, APP, managed

        for p in (DATA / "local/a.md", APP / "README.md"):
            self.assertRaises(ValueError, vault.markdown, p)
        self.assertRaises(ValueError, managed, root / "00-Inbox/a.md")
        self.assertRaises(ValueError, managed, DATA / "local/../file")
        alias = DATA / "untrusted"
        alias.symlink_to(root)
        self.assertRaises(ValueError, managed, alias / "x.json")
        self.assertFalse((root / ".station").exists())
        self.assertFalse((root / "src").exists())

    def test_legacy_migration(self):
        with tempfile.TemporaryDirectory() as tmp:
            parent = Path(tmp)
            old = parent / "old"
            (old / "00-Inbox").mkdir(parents=True)
            (old / "00-Inbox/a.md").write_text("材料")
            (old / "自建.canvas").write_text("{}")
            (old / "工作台.md").write_text("手改")
            (old / "06-Templates").mkdir()
            (old / "06-Templates/个人想法.md").write_text("私人模板")
            (old / ".station/state").mkdir(parents=True)
            (old / ".station/local").mkdir()
            (old / ".station/local/prefs.json").write_text("{}")
            (old / ".station/v2/jobs").mkdir(parents=True)
            (old / ".station/v2/jobs/receipt").write_text("回执")
            (old / "src").mkdir()
            (old / "src/test.py").write_text("never copy")
            v, d = parent / "新主库", parent / "运行 数据"

            def cli(*args, dest=v, store=d):
                return subprocess.run(
                    [str(HERE.parent / "shiye"), *args],
                    env=dict(os.environ, SHIYE_VAULT=str(dest), SHIYE_DATA=str(store)),
                    capture_output=True,
                    text=True,
                    timeout=10,
                )

            self.assertNotEqual(cli("init", store=v / "nested").returncode, 0)
            self.assertNotEqual(cli("init", dest=HERE.parent / "nested").returncode, 0)
            link = old / "00-Inbox/link"
            link.symlink_to(old / "src")
            self.assertNotEqual(cli("migrate", old).returncode, 0)
            self.assertFalse(v.exists() or d.exists())
            link.unlink()
            corrupt = old / ".station/state/损坏.json"
            corrupt.write_text("{}")
            self.assertNotEqual(cli("migrate", old).returncode, 0)
            self.assertFalse(v.exists() or d.exists())
            corrupt.unlink()
            migrated = cli("migrate", old)
            self.assertEqual(migrated.returncode, 0, migrated.stderr)
            self.assertNotEqual(cli("migrate", old).returncode, 0)
            self.assertEqual(cli("init").returncode, 0)
            self.assertNotEqual(cli("init", dest=parent / "错配").returncode, 0)
            self.assertEqual((v / "工作台.md").read_text(), "手改")
            self.assertEqual((v / "06-Templates/个人想法.md").read_text(), "私人模板")
            self.assertTrue((v / "自建.canvas").is_file())
            self.assertTrue((old / "00-Inbox/a.md").is_file())
            self.assertFalse((v / "src").exists() or (v / ".station").exists())
            self.assertEqual((d / "research/jobs/receipt").read_text(), "回执")
            self.assertEqual((d / "local/prefs.json").read_text(), "{}")

    def test_bounds(self):
        for path in (
            "../a.md",
            ".station/a.md",
            "AGENTS.md",
            "00-Inbox/../a.md",
            "test.js",
        ):
            self.assertRaises(ValueError, vault.markdown, path)
        Path("shortcut").symlink_to(root)
        self.assertRaises(ValueError, vault.markdown, "shortcut/a.md")
        self.assertRaises(ValueError, vault.checked, "01-Sources/a.md")

    def test_tray(self):
        a = send("随想A.txt", "思考")
        b = send("原文B.txt", "数字")
        other = send("不选.txt", "私人内容不可混入")
        self.assertRaises(ValueError, vault.curated, "选择", [a, dict(b, rev="old")])
        self.assertEqual(vault.kb.load("选择")["sources"], [])
        vault.curated("选择", [a, b, a])
        d = vault.kb.load("选择")
        self.assertEqual([r["origin"] for r in d["sources"]], [a["path"], b["path"]])
        self.assertRaises(ValueError, vault.curated, "选择", [other])
        r = engine.init("选择", "验证范围", 2, brief="核对数字")
        prompt = engine.prompt(r, r["agents"][0], d)
        self.assertIn("核对数字", prompt)
        self.assertNotIn("私人内容不可混入", prompt)
        self.assertLess(prompt.index("思考"), prompt.index("原文B"))

    def test_writing(self):
        p = send("笔记写入.md", "样例来源")
        vault.curated("草稿测试", [p])
        d = vault.kb.load("草稿测试")
        vault.kb.save(d, "write", "# 正文\n\n" + vault.kb.link(d["sources"][0]))
        origin = d["outputs"][0]
        x = dict(
            path=origin["path"],
            rev=origin["sha256"],
            kind="草稿",
            body="# 我的稿件\n\n第一版",
        )
        path = vault.writing(x)
        self.assertTrue(path.startswith("00-Inbox/书房草稿/"))
        change = dict(
            x,
            body="# 修订\n\n第二版",
            draft=path,
            draftRev=vault.digest(Path(path).read_bytes()),
        )
        self.assertEqual(vault.writing(change), path)
        self.assertRaises(ValueError, vault.writing, change)
        note = vault.writing(dict(x, kind="批注", excerpt="重点", body="核实来源"))
        self.assertIn("> 重点", vault.read(note))
        for f in vault.catalog()[0]:
            if f["path"] in (path, note):
                self.assertEqual(f["topic"], "草稿测试")
                self.assertIn(Path(origin["path"]).stem, f["refs"])
        vault.kb.check(d)

    def test_agents(self):
        p = send("记录.md", "样例记录")
        self.assertEqual(vault.apply("测试", [p]), 1)
        self.assertEqual(vault.apply("测试", [p]), 0)

        def fake(rid, key, attempt, title):
            path = engine.JOBS / rid / key / attempt
            title = "# " + title + "\n\n[[R001]]"
            if key == "plan":
                title = json.dumps(
                    {
                        "approach": "测试",
                        "axes": [{"title": n, "mission": n} for n in ["甲", "乙"]],
                    }
                )
            if key == "article":
                title += "\n---正文---\n# 正文\n\n[[R001]]"
            (path / "answer").write_text(title)
            (path / "result.json").write_text(
                json.dumps(dict(ok=True, error="", seconds=1))
            )
            return "stub"

        with patch.object(engine, "dispatch", fake):
            r = engine.init("测试", "问题", 2)
            engine.process(r, "plan")
            self.assertEqual(r["status"], "pending")
            engine.process(r, single="w2")
            self.assertEqual(
                [x["status"] for x in r["agents"][1:3]], ["pending", "done"]
            )
            (engine.JOBS / r["id"] / "stop").touch()
            engine.process(r)
            self.assertEqual(r["status"], "stopped")
            (engine.JOBS / r["id"] / "stop").unlink()
            engine.process(r)
            self.assertEqual(r["status"], "done")
            self.assertTrue(all(x["attempt"] == 1 for x in r["agents"]))
            self.assertEqual(len(vault.kb.load("测试")["outputs"]), 4)

    def test_ro_library(self):
        import library4 as lib

        base = base_path / "fixture"
        (base / ".obsidian").mkdir(parents=True)
        registered = root / "registered.json"
        registered.write_text(json.dumps({"vaults": {"key": dict(path=str(base))}}))
        raw = base / "q.md"
        raw.write_text(
            "---\ntitle: 原始问题如何验证？\n---\n# 记录\n## 数字\n训练时间的分母"
        )
        (base / ".secret.md").write_text("hidden")
        (base / "link.md").symlink_to(raw)
        with patch.object(lib, "REGISTRY", registered):
            p = "@vault/key/q.md"
            self.assertRaises(ValueError, lib.external, p)
            lib.switch("key", True)
            notes, libs = lib.sources()
            self.assertEqual(len(notes), 1)
            self.assertEqual(notes[0]["title"], "原始问题如何验证？")
            self.assertEqual(lib.external(p), raw.read_bytes())
            for path in ["../a.md", "link.md", ".secret.md", "/tmp/other.md"]:
                self.assertRaises(ValueError, lib.external, "@vault/key/" + path)
            self.assertRaises(ValueError, vault.checked, p)
            selection = [dict(notes[0], kind="analysis")]
            vault.curated("外库选材", selection)
            d = vault.kb.load("外库选材")
            self.assertEqual(d["sources"][0]["origin"], p)
            original = raw.read_bytes()
            raw.write_text("# 已变更")
            self.assertRaises(ValueError, vault.curated, "过期", selection)
            lib.switch("key", False)
            self.assertRaises(ValueError, lib.external, p)
            self.assertEqual(Path(d["sources"][0]["path"]).read_bytes(), original)
            vault.kb.check(d)

    def test_versions(self):
        import library4 as lib

        s = send("原表.md", "# 原件\n## 表一\n42")
        vault.curated("升版", [s])
        d = vault.kb.load("升版")
        text = engine.converted(d, "# 初始\n内容 [[R001#表一]]")
        self.assertRaises(ValueError, engine.converted, d, "# 初始\n[[R001#缺页]]")
        vault.kb.save(d, "write", text)
        prev = d["outputs"][0]
        x = dict(
            topic="升版",
            rev=prev["sha256"],
            path=prev["path"],
            body=text + "\n修订",
            reason="补充问题",
            checked=True,
        )
        self.assertRaises(ValueError, lib.promote, dict(x, checked=False))
        self.assertRaises(ValueError, lib.promote, dict(x, body="# 丢失引用"))
        self.assertRaises(ValueError, lib.promote, dict(x, body=text))
        nxt = lib.promote(x)
        self.assertRaises(ValueError, lib.promote, x)
        self.assertIn("+修订", lib.compare(x["path"], nxt))
        lib.approve(dict(x, path=nxt, rev=vault.digest(Path(nxt).read_bytes())))
        files, _ = vault.catalog()
        lib.lineage(files)
        f = next(item for item in files if item["path"] == nxt)
        self.assertTrue(f["approved"])
        self.assertEqual(f["previous"], prev["path"])
        self.assertTrue(f["delta"])
        vault.kb.check(vault.kb.load("升版"))

    def test_review_signal(self):
        import library4 as lib

        self.assertEqual(
            lib.statement("通过。** 训练时间减少 15%，仍须复算。"),
            "训练时间减少 15%，仍须复算",
        )
        self.assertEqual(lib.statement("通过。"), "")
        self.assertIn(
            "待查", lib.statement("背景假设和实验安排。原始结果的分母待查。", True)
        )

    def test_copies_are_not_new_evidence(self):
        import library4 as lib

        raw = send(
            "旧实验.md",
            "# 复查样本的总量能否解释成功率变化？\n复查样本的总量随实验发生变化。",
        )
        extra = send(
            "旧对照.md", "# 复查样本的总量与成功率变化\n复查样本的总量和分母的差异。"
        )
        group = [
            dict(f, modified=10)
            for f in vault.catalog()[0]
            if f["path"] in [raw["path"], extra["path"]]
        ]
        article = dict(
            group[0],
            kind="文章",
            path="article.md",
            rev="other",
            modified=20,
            refs=[f["stem"] for f in group],
        )
        copies = [
            dict(f, kind="论文解读", path="new/" + f["path"], modified=30)
            for f in group
        ]
        leads = lib.suggestions(group + copies + [article])
        self.assertTrue(leads)
        self.assertTrue(all(x["kind"] != "新材料复查" for x in leads))
        group[0]["modified"] = 40
        self.assertTrue(
            any(x["kind"] == "新材料复查" for x in lib.suggestions(group + [article]))
        )

    def test_idea_and_depth(self):
        import library4 as lib

        idea = send(
            "想法记录.md",
            "# 怎样验证机械臂抓取成功率？\n机械臂抓取成功率的分母能否复查？",
        )
        source = send(
            "训练数据.md",
            "# 机械臂抓取成功率\n抓取成功率受到位置变化影响。训练时间与抓取成功率的差异要分开看。",
        )
        docs = [
            f for f in vault.catalog()[0] if f["path"] in [idea["path"], source["path"]]
        ]
        suggestions = lib.suggestions(docs)
        self.assertTrue(
            any(
                r["origin"] == idea["path"]
                and r["related"][0]["path"] == source["path"]
                for r in suggestions
            )
        )
        vault.curated("深度", [idea, dict(source, kind="analysis")])
        d = vault.kb.load("深度")
        for mode, target in [("short", 700), ("custom", 2700), ("deep", 3600)]:
            r = engine.init("深度", "验证来源", 2, mode=mode, target=target)
            msg = engine.prompt(
                r, engine.agent("article", "文章", "article-write", "article"), d
            )
            self.assertIn(str(target) + " 字", msg)
            self.assertEqual("至少达到目标" in msg, target >= 2000)


class RankingTests(unittest.TestCase):
    def setUp(self):
        import deepscan as ds

        self.ds = ds
        self.one = "@vault/real/note.md"
        self.two = "00-Inbox/evidence.md"
        self.inputs = [
            dict(path=self.one, rev="a", context=False),
            dict(path=self.two, rev="b", context=False),
        ]
        self.payload = dict(
            inputs=self.inputs,
            leads={x: dict(question=x) for x in ["Q1", "Q2", "Q3"]},
            groups={
                "G1": dict(label="A", members=["Q1", "Q2"], basis="same"),
                "G2": dict(label="B", members=["Q3"], basis="different"),
            },
            refs={
                "D1.1": dict(path=self.one, excerpt="first"),
                "D2.1": dict(path=self.two, excerpt="second"),
            },
            libraries=2,
            chars=200,
            fingerprint="xx",
        )
        self.test_topic = dict(
            question="问题A",
            reason="决定",
            gap="缺口",
            experiment="复核",
            leads=["G1"],
            scores=dict(impact=4, gain=3, test=5, support=2),
            sources=[dict(ref=s, use="来源") for s in self.payload["refs"]],
        )
        self.answer = dict(
            topics=[self.test_topic], parked=[dict(lead="G2", reason="旧稿已覆盖")]
        )

    def test_partition(self):
        g = list(self.payload["groups"].values())
        self.assertEqual(
            self.ds.groups_for(self.payload, dict(groups=g)), self.payload["groups"]
        )
        for other in [g[:1], g + g, [dict(g[0], members=["Q4"])]]:
            self.assertRaises(
                ValueError, self.ds.groups_for, self.payload, dict(groups=other)
            )
        for other in [[], [dict(lead="G1", reason="重复")]]:
            self.assertRaises(
                ValueError,
                self.ds.validate,
                self.payload,
                dict(self.answer, parked=other),
            )

    def test_ranking(self):
        newer = dict(
            self.test_topic,
            question="问题B",
            leads=[],
            scores=dict.fromkeys(self.ds.WEIGHTS, 5),
        )
        report = self.ds.validate(
            self.payload, dict(self.answer, topics=[self.test_topic, newer])
        )
        self.assertEqual([x["score"] for x in report["topics"]], [100, 72])
        self.assertEqual(report["topics"][1]["leads"], ["Q1", "Q2"])
        self.assertEqual(report["parked"][0]["leads"], ["Q3"])
        for score in [-1, 6, True]:
            self.test_topic["scores"]["gain"] = score
            self.assertRaises(ValueError, self.ds.validate, self.payload, self.answer)

    def test_reference_validation(self):
        self.payload["inputs"][1]["context"] = True
        self.assertRaises(ValueError, self.ds.validate, self.payload, self.answer)
        self.payload["inputs"][1]["context"] = False
        for ref in ["made-up", "D1.1"]:
            self.test_topic["sources"][1]["ref"] = ref
            self.assertRaises(ValueError, self.ds.validate, self.payload, self.answer)
        self.test_topic["sources"][1]["ref"] = "D2.1"
        self.payload["refs"]["D2.1"]["path"] = "@vault/real/other.md"
        self.assertRaises(ValueError, self.ds.validate, self.payload, self.answer)

    def test_unchanged_and_disconnected(self):
        ds = self.ds
        with patch.object(ds, "REPORT", vault.LOCAL / "testreport.json"):
            report = ds.validate(self.payload, self.answer)
            ds.write_state(ds.REPORT, ds.dumps(report))
            with patch.object(ds.engine, "dispatch") as dispatch:
                self.assertEqual(ds.start(self.payload, lambda: self.inputs), "cached")
                dispatch.assert_not_called()
            self.assertEqual(ds.saved(self.inputs[:1]), dict(stale=True))
            self.assertEqual(
                ds.saved([dict(f, rev="new") for f in self.inputs]), dict(stale=True)
            )

    def test_pipeline_and_failure_retention(self):
        ds = self.ds

        def process(job_id, mode):
            job = dict(id=job_id, state="running", step=1)
            ds.setup(job, "核对线索", ds.CLUSTERS)
            steps = []

            def dispatch(run, stage, attempt, title):
                steps.append(stage)
                folder = ds.folder_for(job)
                if stage == "cluster":
                    result = dict(groups=list(self.payload["groups"].values()))
                    if mode == "stop":
                        ds.cancel(run)
                else:
                    result = self.answer if mode == "ok" else dict(topics=[], parked=[])
                ds.write_state(folder / "answer", ds.dumps(result))
                ds.write_state(
                    folder / "result.json", ds.dumps(dict(ok=True, seconds=1.2))
                )

            with patch.object(ds.engine, "dispatch", dispatch):
                ds.execute(
                    job,
                    dict(self.payload, prompt="研究价值"),
                    (vault.LOCAL / "lock").open("a"),
                    lambda: self.inputs,
                )
            return ds.progress()["state"], steps

        with (
            patch.object(ds, "REPORT", vault.LOCAL / "report.json"),
            patch.object(ds, "JOB", vault.LOCAL / "job.json"),
        ):
            self.assertEqual(
                process("deep-0000000000000001", "ok"),
                ("done", ["cluster", "discover"]),
            )
            original = ds.REPORT.read_bytes()
            self.assertEqual(
                process("deep-0000000000000002", "stop"), ("stopped", ["cluster"])
            )
            self.assertEqual(
                process("deep-0000000000000003", "invalid"),
                ("failed", ["cluster", "discover"]),
            )
            self.assertEqual(ds.REPORT.read_bytes(), original)

    def test_scope_duplicates(self):
        note = dict(
            path=self.one,
            rev="a",
            category="source",
            topic="",
            size=90,
            stem="x",
            summary="实测",
            modified=1,
            external="real",
            kind="外库",
        )
        files = [
            note,
            dict(note, path=self.two, external=None, kind="收件箱"),
            dict(note, stem="README", rev="doc"),
            dict(note, rev="z", topic="测试", summary="教学用虚构材料"),
        ]
        self.assertEqual([r["path"] for r in self.ds.candidates(files)], [self.one])
        self.assertRaises(ValueError, self.ds.prepare, files, [], self.inputs[:1])


if __name__ == "__main__":
    try:
        unittest.main()
    finally:
        os.chdir(HERE)
        tmp.cleanup()
