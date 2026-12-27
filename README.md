# 拾页 · Shiye

**4.1.0**　·　Ubuntu 24.04　·　Python 3.12　·　[MIT 许可](LICENSE)

拾页把剪藏、个人记录和外部知识库中的笔记整理成专题。用网页选材、发现共同问题，交给 Orca 和 Codex 分工研究，再回到书房核查出处、改稿和保留版本。

[首次运行](#首次运行) · [升级已有库](#升级已有库) · [根目录全览](#根目录全览) · [使用指南](deploy/vault/07-Guide/V4使用指南.md) · [知识整理](deploy/vault/07-Guide/使用手册.md) · [研究调度](deploy/vault/07-Guide/协作手册.md) · [更新记录](CHANGELOG.md) · [第三方许可](deploy/vault/07-Guide/项目与许可.md)

## 三个独立目录

| 位置 | 默认路径 | 用哪个程序打开 | 升级时怎么处理 |
|---|---|---|---|
| 程序 | 解压得到的 `KnowledgeStation/` | Orca、Codex、编辑器 | 只升级程序文件，保留自定义技能 |
| 知识库 | `~/Documents/Shiye/KnowledgeStation/` | Obsidian | 保留全部笔记、附件、白板和 .obsidian |
| 运行数据 | `~/.local/share/shiye/` | 拾页自动读写 | 与知识库一起备份和恢复 |

在网页的「偏好设置 → 本机存储位置」查看实际路径，也可以在程序目录执行 `./shiye paths`。两个目录最后一级可能同名，请以完整路径为准。Orca 打开含 `shiye` 启动器的程序目录，Obsidian 打开含 `00-Inbox` 的知识库。

## 首次运行

目标环境为 Ubuntu 桌面和系统 Python 3.12。解压时保留 Unix 可执行权限。**已有混合式旧库请先读下节，先迁移再启动**。可从 [GitHub Releases](https://github.com/13282021656kevin-cyber/shiye/releases) 取得发行包，或直接克隆本仓库。新用户进入程序目录后运行以下命令。

```sh
./shiye start
```

打开 [本机工作台](http://127.0.0.1:8787/)。前台运行时保持终端开启，Ctrl+C 停止。若已安装用户服务，直接使用网页。初次启动在新主库创建空内容目录、内置模板、手册与首页，保留已有文件。原有的其他 Obsidian 库可在「知识库 → 管理知识库」只读接入。

- **基础功能**　使用系统 Python 标准库即可启动。没有本地模型时使用关键词检索。PDF 文本提取需要 pdftotext，扫描件需先转写。
- **研究功能**　安装并登录 Codex，在 Orca 打开程序目录，确认本机可用 orca-ide。若 Orca 要求 Git 工作区，可在解压后的程序目录运行 `git init`。运行 `./shiye doctor` 核对路径。提交研究或深度分析前先检查所选内容、隐私与模型额度。
- **可选语义检索与自启**　需要 pip、curl 与 systemd 用户会话。先停止前台实例，再运行 `./scripts/restore.sh`。它会联网安装指定版本的依赖、核对 BGE 模型摘要并注册用户服务。更换程序位置时需重新生成服务并在 Orca 打开新目录。

### 自定义路径

如需自定义，请在首次安装或迁移前同时指定两个绝对路径。三个目录不得相同、嵌套或经过符号链接。所有终端使用同一组设置。用户服务生成时会记录这组路径，调度器会把它传给 Orca 任务。

```sh
export SHIYE_VAULT="$HOME/Documents/独立主库"
export SHIYE_DATA="$HOME/.local/share/shiye-work"
./shiye paths
```

同一份运行数据绑定一个主库。若路径不符或原库离线，服务会拒绝启动。不要将主库改指已接入的外库。

## 升级已有库

### 从旧版混合目录迁移

1. 结束研究、停止深度分析、关闭 Obsidian 并停止旧服务。完整复制旧目录及隐藏文件到独立备份位置，确认副本可读。保留外库原件、旧配置与自定义技能。
2. 独立解压新程序。确认 `./shiye paths` 给出的新主库与运行目录**尚不存在**。先运行迁移命令，避免提前初始化空库。需要在同一主机复用可信旧模型与 Python 包时，另加 `--with-runtime`。
3. 迁移按 SHA-256 核对源文件与副本，检查专题原件、版本与引用。原库保留不动。遇到错误先保留原件和失败副本，使用两个未占用路径重试。
4. 在 Obsidian 打开迁移后的主库，在 Orca 打开新程序。核对外库登记、历史批次和专题文件，再切换用户服务。旧版 `.station/v3/server.py` 服务入口已移除，需从程序目录重新生成服务。若旧服务仍在注册，先确认它的来源并停用它。

```sh
./shiye migrate "/旧版完整副本的绝对路径"
./shiye start
```

| 旧版内容 | 新位置 |
|---|---|
| `00-Inbox/` 到 `08-Research/`、`.obsidian/`、根目录的个人 Markdown、TXT、Canvas 和 Base 文件 | 知识库，保留相对路径及旧版本 |
| `.station/state/` 与 `.station/local/` | 运行目录的 `state/` 与 `local/` |
| `.station/v2/runs/` 与 `.station/v2/jobs/` | 运行目录的 `research/runs/` 与 `research/jobs/` |
| `.station/runtime/` | 指定 `--with-runtime` 时复制到运行目录的 `runtime/` |
| `研究看板.html` | 运行目录的 `exports/研究看板.html`，通过 `./打开研究看板` 打开 |

额外自建目录、根目录其他附件、定制技能、旧服务、Git 历史和锁文件不自动复制。请对照备份逐项处理。旧首页中的相对看板链接需要改为工作台链接。已有指南和模板保留个人版本，新版原件在程序的 `deploy/vault/` 下。

### 已分离的版本

停止研究和服务，成对备份主库与运行数据，再升级程序。保持主库和运行路径不变，重启后到「偏好设置」校验专题。回退时先保存切换后产生的新内容，再恢复同一时间点的程序、主库与运行数据。切勿用 Git 清理命令处理旧混合目录。

## 根目录全览

### 程序目录

| 根目录项 | 职责 |
|---|---|
| `shiye` | 统一入口，支持 `start`、`init`、`paths`、`migrate`、`test`、`doctor` 和 `version` |
| `kb` | 归档、检查、比较变更、保存版本与重建索引。材料路径相对主库 |
| `research` | 规划、启动、恢复、查看状态、诊断和生成离线看板 |
| `启动Codex` | 从程序目录启动交互式 Codex，并将主库和运行目录加入可写范围 |
| `打开研究看板` | 打开本机离线快照，缺失时生成。刷新快照用 `./research render` |
| `src/` | 应用源码，`layout.py` 统一管理路径、绑定和目录边界 |
| `deploy/` | Obsidian 默认设置、首页、初始手册与模板、systemd 用户服务模板 |
| `scripts/` | `migrate.py` 迁移，`restore.sh` 安装，`service.py` 生成用户服务，`release.py` 构建发行包 |
| `tests/` | `verify.py` 隔离回归，`release.py` 解压启动、接口和程序目录完整性验证 |
| `.agents/` | 项目技能、配置和格式参考 |
| `AGENTS.md` | Codex 工作范围、证据处理与研究分工规则 |
| `README.md` | 使用、升级和维护说明 |
| `CHANGELOG.md` | 各版本变更与升级提示 |
| `LICENSE` | 拾页原创代码和文档的 MIT 许可证 |
| `VERSION` | 程序版本，与专题文章版本独立 |
| `.gitignore` | 限制默认提交范围，打包另行检查清单 |
| `.git/` | 开发仓库的历史、分支和索引，不进发行包 |
| `dist/` | 构建输出的 ZIP 和 SHA-256 文件，不递归打包 |
| `.ruff_cache/` | 开发工具可选缓存，不进发行包 |

### 知识库

| 位置 | 用途 |
|---|---|
| `00-Inbox/` | 原始记录、剪藏、附件、书房草稿和批注，可继续编辑 |
| `01-Sources/` | 外部资料快照，供核对原文 |
| `02-Thoughts/` | 个人思考快照，与外部证据分开 |
| `03-Wiki/` | 综合笔记、专题导航、资料与版本索引 |
| `04-Articles/` | 大纲、文章正文与历次修订 |
| `05-Reviews/` | 证据核查、反例和修订说明 |
| `06-Templates/` | 内置和自定义的 Obsidian 笔记模板 |
| `07-Guide/` | 使用与协作手册，迁移时保留旧记录 |
| `08-Research/` | 按批次归档的研究过程与自动维护的研究进度页 |
| `工作台.md` | Obsidian 首页 |
| `*.canvas`、`*.base` | 用户白板和数据库视图，连同引用的笔记、附件一起保留 |
| `.obsidian/` | 插件、工作区和用户设置 |

### 运行数据

| 位置 | 用途与备份 |
|---|---|
| `layout.json` | 主库绑定信息，跟随运行目录备份 |
| `state/` | 专题来源、内容摘要和版本关系，必须与主库配套保留 |
| `research/runs/` | 分阶段的研究批次、进度与成果关联 |
| `research/jobs/` | Agent 输入、日志与回执，可能含私人原文，恢复中断任务时保留 |
| `local/` | 偏好、外库连接、修订记录、语义发现与跨库选题报告。向量缓存 `vectors.sqlite` 可重建 |
| `runtime/` | 本地模型和依赖，可重装。只使用可信来源的依赖 |
| `service/` | 按实际路径生成的用户服务，搬迁后重新生成 |
| `exports/` | 离线研究看板，可能包含私人原文，分享前核对 |
| `migration.json` | 迁移成功后生成的各来源文件数量 |
| `run.lock`、`research/coordinator.lock` | 写入和研究调度互斥锁，运行时不要删除 |

浏览器里暂存的选材、问题和链接别名不会随库目录复制。换机前先保存需要保留的内容。外库仅只读接入，原件需单独备份。

### 从功能定位源码

| 想改的功能 | 主要文件和分工 |
|---|---|
| 首次启动、归档与版本 | `src/bootstrap.py` 补齐缺失目录与默认文件，`src/kb.py` 管理材料快照、专题索引、版本和完整性校验。 |
| 网页请求与进度推送 | `src/server/server.py` 提供 HTTP 接口和 SSE 事件流，`vault.py` 负责本库文件浏览、导入与编辑。 |
| 多库、检索与主动发现 | `src/server/` 内的 `library4.py` 管理只读外库、本地选题和版本比较，`semantic.py` 负责检索，`deepscan.py` 组织 Codex 跨库分析、选题合并、排序与结果校验。 |
| 研究任务与 Agent | `src/research/` 内的 `main.py` 接收命令，`plan.py` 和 `prompts.py` 准备计划与任务材料，`engine.py` 推进各阶段，`bridge.py` 对接 Orca，`runner.py` 调用 Codex 并记录回执。 |
| 离线看板 | `src/research/panel.py` 使用 `studio.html` 模板生成看板并更新研究进度页。 |
| 工作台界面 | `src/web/` 下的 `index.html` 和 `start.js` 启动前端，`app.js`、`studio.js`、`views.js` 处理数据、导航与视图，`desk.js`、`board.js` 管理选材与看板。 |
| 选题、调度与书房 | 同在 `src/web/` 下。选题与关联看 `ideas.js`、`links.js`、`ranking.js`，研究进度看 `control.js`、`nodes.js`，阅读、批注和版本对比看 `room.js`、`v4.js`。 |
| 视觉资源与前端依赖 | `src/web/` 中的样式表、SVG、`icons.js` 和 `illustrations.js` 控制视觉表现，`lib/` 保存前端依赖和许可。 |

### 项目技能

`.agents/skills/` 下每个技能由各自的 `SKILL.md` 说明工作步骤。选择规则见 [AGENTS.md](AGENTS.md)。

- **知识与写作**　`knowledge-ingest` 入库，`knowledge-synthesize` 综合，`knowledge-review` 核查，`article-write` 写作，`article-update` 修订。
- **研究协作**　`research-plan` 拆题，`research-orchestrate` 调度，`research-worker` 分析，`research-merge` 汇总，`cross-review` 独立复核，`knowledge-discover` 提出跨材料假设。
- **笔记格式**　`obsidian-markdown` 提供 Obsidian 链接、嵌入与标注等写法参考。

## 开源与第三方组件

拾页的原创代码与文档采用 [MIT 许可证](LICENSE)。分发时请随附版权和许可声明。第三方组件保留各自的许可，详见 [参考项目与许可](deploy/vault/07-Guide/项目与许可.md)。本仓库不包含用户笔记、运行记录、模型权重、登录凭据或外部应用。

## 构建发行包

使用带 Git 历史的开发目录，核对 VERSION、CHANGELOG.md 和待提交文件，在本机完成提交后执行以下命令。

```sh
./shiye test
/usr/bin/python3 scripts/release.py
(cd dist && sha256sum -c *.zip.sha256)
```

构建工具要求工作树干净，只打包固定提交中的许可清单文件。它在隔离的临时目录启动本机随机端口，检查空库、静态资源、API、检索、归档和离线看板。验证成功后生成 ZIP 与 SHA-256 文件。测试不调用真实模型。发布前仍须人工检查内容、授权与目标平台。不要将整个工作目录或旧 Git 历史直接作为发行包上传。
