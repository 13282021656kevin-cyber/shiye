const md = markdownit({ html: false, breaks: true }).disable('image').use(texMath);
const findRef = (s) =>
  D.files.find((f) => !f.external && (f.stem === s || f.path === s || f.path === s + '.md'));
md.renderer.rules.text = (tokens, i, options, env) =>
  esc(tokens[i].content).replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (m, stem, label) => {
    let f = env?.source ? targetOf(env.source, stem.split('#')[0]) : findRef(stem.split('#')[0]);
    return f
      ? `<button class="wiki" ${act('doc', f.path)} data-heading="${esc(stem.split('#').slice(1).join('#'))}">${label || stem}</button>`
      : m;
  });
md.renderer.rules.link_open = (t, i) => {
  const url = t[i].attrGet('href');
  if (/^https?:\/\//i.test(url))
    return '<a rel="noopener noreferrer" target="_blank" href="' + esc(url) + '">';
  if (/^(?:%E9%99%84%E4%BB%B6|附件)\/[a-f0-9]{16}\.(pdf|docx|csv)$/i.test(url))
    return '<a download href="/asset/' + url.split('/')[1] + '">';
  return '<a>';
};
const markdown = (body) => md.render(body.replace(/^---\r?\n[^]*?\r?\n---\r?\n/, ''));
function closeAll() {
  for (let d of document.querySelectorAll('dialog[open]')) d.close();
  docHistory = [];
  modal = null;
}
function closeModal() {
  if (dirty() && !confirm('放弃尚未保存的修改？')) return;
  modal?.close();
  modal = $('#popup').open ? $('#popup') : null;
  if (!modal) docHistory = [];
}
function show(title, html, cl = '', above = false) {
  if (!above && $('#over').open) $('#over').close();
  let d = (modal = above && $('#popup').open ? $('#over') : $('#popup'));
  d.className = cl;
  d.innerHTML = `<div class="dialoghead"><h2>${esc(title)}</h2><div class="grow"></div>${ib('close', '关闭', 'x')}</div><div class="dialogbody">${html}</div>`;
  if (!d.open) d.showModal();
  d.querySelector('[autofocus]')?.focus();
}
const options = (value) =>
  join(
    topics().map(
      (t) =>
        `<option ${value === t.name ? 'selected' : ''} value="${esc(t.name)}">${esc(t.name)} · ${t.sources} 份资料</option>`,
    ),
  );
function form(title, content, submit, cb, cl = '', above = false) {
  show(
    title,
    `<form>${content}<div class="buttons">${btn('close', '取消')}<button class="primary" type="submit">${esc(submit)}</button></div></form>`,
    cl,
    above,
  );
  let f = modal.querySelector('form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = f.querySelector('[type=submit]');
    b.disabled = true;
    try {
      await cb(Object.fromEntries(new FormData(f)), f);
    } catch (e) {
      toast(e.message);
    } finally {
      b.disabled = false;
    }
  };
}
let openDoc = null;
async function readDoc(path, back = false, heading = '') {
  const f = file(path);
  if (!f) throw Error('文档已移动，请刷新');
  const data = await api('doc', { path });
  if (!back && modal?.classList.contains('reader') && openDoc?.path !== path)
    docHistory.push(openDoc.path);
  if (!modal?.classList.contains('reader')) docHistory = [];
  openDoc = { ...f, ...data };
  let refs = files().filter((x) => x.external === f.external && x.refs.includes(f.stem));
  show(
    f.kind + '　/　' + (f.topic || '知识库'),
    `<div class="line readerbar">${docHistory.length ? ib('backdoc', '上一份文档', 'chevron-left') : ''}${ib('star', '收藏', 'star', path, favorite(path) ? 'starred' : '')}${ib('archive', hidden(path) ? '恢复文档' : '移入归档', hidden(path) ? 'archive-restore' : 'archive', path)}<div class="grow"></div>${f.editable ? btn('ingestdoc', '归入专题', 'folder-plus', '', path) : ''}${btn('edit', f.editable ? '编辑' : '另存草稿', 'square-pen', 'primary')}</div><div class="line readExtras">${f.kind === '文章' ? btn('room', '在书房打开', 'book-open', '', path) : ''}${f.size && !hidden(path) ? btn('addClip', tray.includes(path) ? '移出研究夹' : '加入研究夹', 'folder-plus', '', path) : ''}</div><div class="sub path">${esc(sourceName(f))}　·　${f.size} 字</div>${linkInfo(f)}<article class="prose">${sourceMarkdown(data.body, f) || empty('空白笔记')}</article>
 <h3>反向链接 · ${refs.length}</h3>${join(refs.map((x) => btn('doc', x.title, 'link-2', 'linkrow', x.path)))}`,
    'reader',
  );
  if (typeof heading === 'string' && heading) jumpSource(modal, heading);
}
function edit(doc = {}, seed) {
  let draft = doc.path && !doc.editable,
    changing = doc.editable;
  form(
    changing ? '编辑笔记' : draft ? '另存为收件箱草稿' : '新建笔记',
    changing
      ? `<input type="hidden" name="title" value="${esc(doc.stem)}"><div class="line editbar"><span class="sub path">${esc(doc.path)}</span><div class="grow"></div><div class="panetabs"><button type="button" class="primary" data-pane="edit" aria-pressed="true">编辑</button><button type="button" data-pane="preview" aria-pressed="false">预览</button></div></div><div class="panes" data-show="edit"><textarea required name="body" aria-label="正文 · Markdown" autofocus>${esc(seed || doc.body)}</textarea><article class="prose preview" aria-label="预览"></article></div>`
      : `<label>标题<input name="title" required maxlength="75" value="${esc((doc.stem || '') + (draft ? ' · 草稿' : ''))}" autofocus></label><label>正文 · Markdown<textarea required name="body" placeholder="记下一条想法、观察或问题…">${esc(seed || doc.body)}</textarea></label>`,
    '保存笔记',
    async (x) => {
      let p = doc.path;
      if (changing) await api('edit', { ...x, path: p, rev: doc.rev });
      else p = await api('note', x);
      closeAll();
      await sync();
      await readDoc(p);
      toast('已保存至收件箱');
    },
    changing ? 'editor full' : 'editor',
    !!modal,
  );
  if (changing) splitEditor(doc);
}
function splitEditor(doc) {
  const f = modal.querySelector('form'),
    body = f.querySelector('textarea'),
    preview = f.querySelector('.preview'),
    panes = f.querySelector('.panes');
  let timer;
  const paint = () => (preview.innerHTML = sourceMarkdown(body.value, doc) || empty('空白笔记'));
  paint();
  body.addEventListener('input', () => {
    clearTimeout(timer);
    timer = setTimeout(paint, 150);
  });
  for (const b of f.querySelectorAll('[data-pane]'))
    b.onclick = () => {
      panes.dataset.show = b.dataset.pane;
      for (const x of f.querySelectorAll('[data-pane]')) {
        x.setAttribute('aria-pressed', String(x === b));
        x.classList.toggle('primary', x === b);
      }
      if (b.dataset.pane === 'edit') body.focus();
    };
  f.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key === 's') {
      e.preventDefault();
      f.requestSubmit();
    }
  });
}
function search() {
  show(
    '搜索知识库',
    `<div class="line"><input autofocus type="search" id="query" placeholder="输入关键词或一句话"><select id="mode"><option value="">${D.health.model === '关键词' ? '关键词' : '语义 + 全文'}</option><option value="1">精确匹配</option></select></div><div id="hits"></div>`,
    'search',
  );
  let timer;
  const query = () => {
    clearTimeout(timer);
    let id = ++searchId,
      q = $('#query').value.trim(),
      literal = !!$('#mode').value,
      hits = $('#hits');
    hits.innerHTML = empty('正在本机检索…');
    timer = setTimeout(async () => {
      try {
        const list = q
          ? await api('search', { query: q, literal })
          : files()
              .slice(0, 8)
              .map((f) => ({ path: f.path, excerpt: f.summary }));
        if (searchId !== id) return;
        hits.innerHTML =
          join(
            list
              .filter(
                (r, k) =>
                  file(r.path) &&
                  k ===
                    list.findIndex(
                      (x) =>
                        file(x.path)?.rev === file(r.path).rev &&
                        file(x.path)?.external === file(r.path).external,
                    ),
              )
              .map(
                (r) =>
                  `<button ${act('doc', r.path)}><b>${esc((file(r.path).library || '拾页') + ' · ' + file(r.path).title)}</b><small>${q ? (r.literal ? '文字命中' : '语义相似 ' + Math.round(r.score * 100) + '%') : file(r.path).kind}</small><p>${esc(r.excerpt)}</p></button>`,
              ),
          ) || empty('没有符合条件的文档');
      } catch (e) {
        hits.textContent = e.message;
      }
    }, 220);
  };
  $('#query').oninput = $('#mode').onchange = query;
  $('#query').onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) $('#hits button')?.click();
  };
  query();
}
function upload(fs) {
  show(
    '导入资料',
    `<label id="drop">${icon('cloud-upload', 32)}<b>将文件拖到此处，或点击选择</b>MD、TXT、CSV、DOCX 或文本 PDF · 每份不超过 12 MB<input multiple type="file" accept=".md,.markdown,.txt,.csv,.pdf,.docx" hidden id="uploads"></label><div class="sub">原文会保留在收件箱。导入后可核对分类并选择专题。</div><div id="log"></div>`,
  );
  let inbox = modal,
    log = $('#log');
  async function submit(arr) {
    const chosen = [];
    $('#uploads').disabled = true;
    for (const f of arr) {
      try {
        if (f.size > 12 * 1024 ** 2) throw Error('超过 12 MB');
        let data = await new Promise((resolve, reject) => {
          let r = new FileReader();
          r.onload = () => resolve(r.result.split(',')[1]);
          r.onerror = () => reject(Error('无法读取'));
          r.readAsDataURL(f);
        });
        let res = await api('upload', { name: f.name, data });
        chosen.push(res.path);
      } catch (e) {
        log.textContent += f.name + ' · ' + e.message + '\n';
      }
    }
    if (!chosen.length) {
      inbox.querySelector('input').disabled = false;
      return;
    }
    await sync();
    if (inbox.open && log.isConnected) {
      selected = new Set(chosen);
      ingest(topic, log.textContent, true);
    }
  }
  $('#uploads').onchange = (e) => submit(e.target.files);
  if (fs) submit(fs);
}
function ingest(value = '', msg = '', imported = false) {
  let list = files().filter((f) => f.editable && f.size);
  if (!list.length) {
    upload();
    return;
  }
  const sequence = [...selected];
  list.sort(
    (a, b) =>
      (sequence.indexOf(a.path) < 0 ? Infinity : sequence.indexOf(a.path)) -
      (sequence.indexOf(b.path) < 0 ? Infinity : sequence.indexOf(b.path)),
  );
  form(
    imported ? '核对导入资料' : '归入专题',
    `<p class="warn">${esc(msg)}</p>
 <label>专题名称<input list="allTopics" required name="topic" placeholder="输入新专题或选择已有专题" maxlength="45" autofocus value="${esc(value)}"><datalist id="allTopics">${options('')}</datalist></label>
 <div class="line"><b>收件箱</b><small>自动分类，可逐项调整</small></div><div class="checks">${join(list.map((f, k) => `<div class="line"><label title="${esc(f.path)}"><input name="pick" data-path="${esc(f.path)}" type="checkbox" value="${k}" ${selected.has(f.path) ? 'checked' : ''}><span class="cut">${esc(f.title)}</span></label><select name="type${k}" aria-label="资料分类">${kindOptions(f)}</select></div>`))}</div><small>同一专题会按内容去重。入库后保留只读快照。</small>`,
    '确认归入',
    async (x, f) => {
      let data = new FormData(f),
        items = data
          .getAll('pick')
          .map((i) => ({ path: list[i].path, rev: list[i].rev, kind: x['type' + i] }));
      const n = await api('ingest', { topic: x.topic, files: items });
      await sync(false);
      navigate('library', x.topic);
      toast('新增 ' + n + ' 份资料，重复内容已跳过');
    },
  );
  if (imported) {
    modal.querySelector('.buttons button').textContent = '仅保留在收件箱';
    modal
      .querySelector('.buttons button')
      .insertAdjacentHTML('afterend', btn('importTray', '加入研究夹', 'folder-plus'));
  }
}
function newrun(t) {
  if (!D.topics.length) return ingest();
  form(
    '发起研究',
    `<label>专题<select name="topic">${options(t)}</select></label>
 <label>研究问题<textarea name="question" required autofocus minlength="2" maxlength="600" placeholder="希望研究回答什么问题？"></textarea></label>
 ${lengthFields()}<div class="line"><label>并行研究方向<select name="workers">${join([2, 3, 4, 5, 6].map((n) => '<option value="' + n + '">' + n + ' 个方向</option>'))}</select></label><label>运行范围<select name="until"><option value="article">全流程 · 至成文</option><option value="plan">仅规划，等待确认</option><option value="workers">完成分向研究</option><option value="review">完成交叉审查</option></select></label></div>
 <div class="sub">Orca 将启动 Codex，向当前模型提交该专题全部入库快照和相关旧稿，使用你的 Codex 额度。完整流程还包括规划、综合、审查、发现、成文 5 个任务。</div>`,
    '启动研究',
    async (x) => {
      let id = await api('start', x);
      await sync(false);
      navigate('research', id);
    },
  );
}
function settings() {
  form(
    '偏好设置',
    `<div class="info"><div>工作区<b>拾页 · KnowledgeStation</b></div><div>本机 Orca<b>${D.health.orca ? '已连接' : '未连接，请打开 Orca'}</b></div><div>本地检索<b>${D.health.model}</b></div></div>
 <details class="storagePaths"><summary>本机存储位置</summary>
 ${[['app','程序 · Orca 工作区'],['vault','知识库 · Obsidian'],['data','运行数据 · 备份时一并保留']].map(([key, label]) =>
    `<div>${label}<code>${esc(D.health.paths[key])}</code></div>`).join('')}
 </details>
 ${b('vaults', '管理多知识库', 'library-big')}<label>知识发现频率<select name="interval">${join(
   [
     [6, '每 6 小时'],
     [24, '每天'],
     [168, '每周'],
     [0, '仅手动'],
   ].map(
     ([v, n]) => `<option value="${v}" ${v === D.pref.interval ? 'selected' : ''}>${n}</option>`,
   ),
 )}</select></label>
 <p class="sub">定期在本机比对库内笔记，生成关联建议。不会自动发起 Codex 任务。按 Ctrl K 搜索，Esc 关闭弹窗。</p><div class="line">${btn('check', '校验专题文件', 'circle-check')}${file('07-Guide/V4使用指南.md') ? btn('doc', '阅读使用指南', 'book-open', 'plain', '07-Guide/V4使用指南.md') : ''}</div>`,
    '保存设置',
    async (x) => {
      await api('schedule', { interval: +x.interval });
      closeAll();
      await sync();
      toast('设置已保存');
    },
  );
}
function discover() {
  if (ideaMode === 'ranked') return renderRanking();
  if (ideaMode !== 'pairs') return renderIdeas();
  page.innerHTML = `<div class="headline"><h1>发现</h1>${btn('ideaTab', '跨库选题', 'compass', '', 'ranked') + btn('ideaTab', '本地线索', 'list', '', 'leads')}<span>${pairs().length} 条关联建议</span><div class="grow"></div>${ib('settings', '设置扫描频率', 'settings')}${btn('scan', D.health.scan ? '扫描中' : '立即扫描', 'scan-search')}</div>
 <p class="sub">${D.digest.time ? '上次扫描 ' + stamp(D.digest.time * 1000, true) : '尚未扫描'}　·　${D.pref.interval ? '每 ' + D.pref.interval + ' 小时' : '手动扫描'}　·　相似度只用于寻找线索，请核对原文。</p>
 <p class="warn">${esc(D.health.error)}</p>
 ${
   join(
     pairs().map(
       (
         p,
       ) => `<section class="match"><div class="line"><b>${p.cross ? '跨专题线索' : '潜在关联'}</b><small>语义相似度 ${Math.round(p.sim * 100)}%</small><div class="grow"></div>${btn('dismiss', '忽略', '', 'plain', p.id)}${btn('connect', '创建关联笔记', 'link-2', '', p.id)}</div>
 <div class="compare">${join(
   [
     [p.left, p.a],
     [p.right, p.b],
   ].map(
     ([path, excerpt]) =>
       `<button ${act('doc', path)}><b>${esc(file(path).title)}</b><p>${esc(excerpt)}</p></button>`,
   ),
 )}</div></section>`,
     ),
   ) || empty('暂时没有新的关联建议')
 }`;
}
const actions = {
  ...Object.fromEntries(Object.keys(nav).map((k) => [k, (v) => navigate(k, v)])),
  close: closeModal,
  side: () => document.body.classList.toggle(innerWidth <= 800 ? 'expand' : 'collapse'),
  refresh: async () => {
    await sync();
    toast('已读取本机文件');
  },
  doc: (path, button) => readDoc(path, false, button?.dataset?.heading),
  backdoc: () => readDoc(docHistory.pop(), true),
  note: () => edit(),
  edit: () => edit(openDoc),
  search,
  settings,
  upload: () => upload(),
  ingest,
  newrun,
  ingestdoc: (v) => {
    selected = new Set([v]);
    ingest(topic);
  },
  cat: (v) => {
    category = v;
    selected.clear();
    library();
  },
  agent: (v) => {
    agentId = v;
    research();
  },
  single: async (v) => {
    await api('resume', { id: runId, agent: v });
    agentId = v;
    await sync();
  },
  check: async () => {
    let n = await api('check');
    toast(n + ' 个专题的原件、成果和引用全部通过校验');
  },
  resume: async (v) => {
    await api('resume', { id: runId, until: v });
    agentId = '';
    await sync();
  },
  stop: async (v) => {
    await api('stop', { id: runId, agent: v });
    toast(v ? '已请求停止此 Agent，同组其他任务将继续' : '已请求停止整组任务');
  },
  star: async (v) => {
    await api('toggle', { key: 'favorites', value: v });
    await sync();
    if (modal?.classList.contains('reader'))
      modal.querySelector('[data-act=star]').classList.toggle('starred', favorite(v));
  },
  archive: async (v) => {
    await api('toggle', { key: 'hidden', value: v });
    closeAll();
    await sync();
    toast(hidden(v) ? '已归档，可从知识库恢复。原文件仍在本机' : '已恢复');
  },
  scan: async () => {
    toast('正在本机扫描…');
    await api('scan');
    await sync();
    toast('关联建议已更新');
  },
  dismiss: async (v) => {
    await api('toggle', { key: 'dismissed', value: v });
    await sync();
  },
  connect: (v) => {
    let p = pairs().find((x) => x.id === v),
      a = file(p.left).stem,
      b = file(p.right).stem;
    edit(
      { stem: '关联 · ' + short(a, 20) + ' 与 ' + short(b, 20) },
      '## 共同问题\n\n\n\n## 对照原文\n\n- [[' + a + ']]\n- [[' + b + ']]\n\n## 我的判断\n\n',
    );
  },
};
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) {
    if (e.target.closest('.tr') && e.target.tagName !== 'INPUT')
      e.target.closest('.tr').querySelector('.docname')?.click();
    if (
      e.target === modal &&
      e.target.tagName === 'DIALOG' &&
      e.clientX < modal.getBoundingClientRect().left &&
      !modal.querySelector('form')
    )
      closeModal();
    return;
  }
  b.disabled = true;
  try {
    await actions[b.dataset.act](b.dataset.v, b, e);
  } catch (err) {
    toast(err.message);
    console.error(err);
  } finally {
    b.disabled = false;
  }
});
document.addEventListener('change', (e) => {
  if (e.target.hasAttribute('data-pick')) {
    let p = e.target.dataset.pick;
    if (e.target.checked) selected.add(p);
    else selected.delete(p);
    let b = page.querySelector('[data-act=ingest]');
    b.outerHTML = btn(
      'ingest',
      selected.size ? '归入专题 (' + selected.size + ')' : topic ? '添加资料' : '新建专题',
      'folder-plus',
      '',
      topic,
    );
  }
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && modal) {
    e.preventDefault();
    closeModal();
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
    e.preventDefault();
    if (!modal?.querySelector('form')) search();
  }
});
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) e.preventDefault();
});
document.addEventListener('drop', (e) => {
  if (e.dataTransfer.files.length) {
    e.preventDefault();
    if (!modal || ($('#drop') && !$('#uploads').disabled)) upload([...e.dataTransfer.files]);
  }
});
window.onhashchange = route;
async function init() {
  await sync(false);
  route();
  const events = new EventSource('/events?' + token);
  events.onopen = () => {
    connected = true;
    sidebar();
  };
  events.onerror = async () => {
    connected = false;
    sidebar();
    try {
      await api('state');
    } catch (e) {
      if (e.message.includes('重启')) {
        events.close();
        toast(e.message);
      }
    }
  };
  events.onmessage = async (e) => {
    let d = JSON.parse(e.data),
      deepChanged = JSON.stringify(D.health.deep) !== JSON.stringify(d.health.deep),
      newLeads = D.health.leadScan !== d.health.leadScan,
      changed = D.active !== d.active || D.runs[0]?.updated !== d.runs[0]?.updated;
    if (d.runs.length) D.runs = [d.runs[0], ...D.runs.filter((r) => r.id !== d.runs[0].id)];
    D.active = d.active;
    D.health = d.health;
    sidebar();
    if (changed || deepChanged || newLeads || D.digest.time !== d.health.scanned) {
      await sync(false);
      sidebar();
    }
    if (view === 'research' && (!runId || runId === d.runs[0]?.id)) {
      runId ||= d.runs[0]?.id;
      research();
    }
    if (view === 'home' && changed && !D.active) refreshBoard();
    if (
      view === 'discover' &&
      !modal &&
      (deepChanged || changed || newLeads || ideaMode === 'pairs')
    )
      discover();
  };
}
function graph() {
  page.innerHTML =
    '<div class="headline"><h1>知识图谱</h1><span id="mapcount"></span></div><div class="line controls"><select id="scope"><option value="">全部专题</option>' +
    options() +
    '</select><input id="findnode" type="search" placeholder="定位笔记"><label style="flex-direction:row;align-items:center;flex:none"><input type="checkbox" id="semantic" checked>语义关联</label></div><div id="map"></div><div class="legend"></div>';
  const colors = {
    文章: '#2c50bc',
    专题: '#197b70',
    资料: '#c4773c',
    研究: '#8774bd',
    笔记: '#8393a7',
  };
  const type = (f) =>
    ['个人思考', '原始资料'].includes(f.kind)
      ? '资料'
      : ['任务记录', '核查', '大纲'].includes(f.kind)
        ? '研究'
        : colors[f.kind]
          ? f.kind
          : '笔记';
  $('.legend').innerHTML =
    Object.entries(colors)
      .map(([k, v]) => '<span><i style="background:' + v + '"></i>' + k + '</span>')
      .join('') + '　实线为内链，虚线为建议关联。拖动布局，点击阅读。';
  let map = $('#map'),
    sim;
  function draw() {
    sim?.stop();
    let t = $('#scope').value,
      w = map.clientWidth,
      h = map.clientHeight;
    const all = files().filter((f) => !t || f.topic === t),
      nodes = all.slice(0, 500).map((f) => ({ ...f, degree: 0 })),
      by = new Map(nodes.map((f) => [f.path, f])),
      edges = [],
      keys = new Set();
    function edge(a, b, extra = false) {
      let source = by.get(a),
        target = by.get(b),
        key = JSON.stringify([a, b].sort());
      if (!source || !target || source === target || keys.has(key)) return;
      source.degree++;
      target.degree++;
      keys.add(key);
      edges.push({ source, target, extra });
    }
    nodes.forEach((f) => f.refs.forEach((ref) => edge(f.path, findRef(ref)?.path)));
    if ($('#semantic').checked) pairs().forEach((p) => edge(p.left, p.right, true));
    $('#mapcount').textContent =
      (all.length > 500 ? '最近 ' : '') + nodes.length + ' 个节点 · ' + edges.length + ' 条连接';
    map.replaceChildren();
    const svg = d3.select(map).append('svg').attr('width', '100%').attr('height', '100%'),
      g = svg.append('g');
    const zoom = d3
      .zoom()
      .scaleExtent([0.22, 6])
      .on('zoom', (e) => {
        g.attr('transform', e.transform);
        highlight();
      });
    const line = g
      .append('g')
      .selectAll('line')
      .data(edges)
      .join('line')
      .attr('stroke', (d) => (d.extra ? '#d6a56c' : '#c2cfdf'))
      .attr('stroke-dasharray', (d) => (d.extra ? '4 4' : null));
    const node = g
      .selectAll('g.note')
      .data(nodes)
      .join('g')
      .attr('class', 'note')
      .style('cursor', 'pointer');
    const radius = (d) => 4 + Math.min(10, Math.sqrt(d.degree) * 2);
    const circle = node
      .append('circle')
      .attr('r', radius)
      .attr('fill', (d) => colors[type(d)])
      .attr('stroke', 'white')
      .attr('stroke-width', 1.7);
    node.append('title').text((d) => d.title + ' · ' + d.degree + ' 条连接');
    const labels = node
      .append('text')
      .attr('text-anchor', 'middle')
      .attr('y', (d) => radius(d) + 14)
      .attr('font-size', 11)
      .attr('fill', '#434e60')
      .attr('stroke', '#fbfcfe')
      .attr('stroke-width', 3.8)
      .attr('paint-order', 'stroke')
      .text((d) => short(d.title.replace(/^.*?-[Rr]\d+-/, ''), 12));
    function highlight(focus) {
      let q = $('#findnode').value.trim().toLowerCase();
      let selected = new Set(
        focus
          ? [focus]
          : q
            ? nodes.filter((d) => (d.title + d.path).toLowerCase().includes(q))
            : [],
      );
      const near = new Set(selected);
      edges.forEach(({ source: a, target: b }) => {
        if (selected.has(a)) near.add(b);
        if (selected.has(b)) near.add(a);
      });
      let on = q || focus,
        k = d3.zoomTransform(svg.node()).k;
      node.attr('opacity', (d) => (!on || near.has(d) ? 1 : 0.13));
      circle.attr('stroke', (d) => (selected.has(d) ? '#15264b' : 'white'));
      line.attr('opacity', (d) =>
        on ? (selected.has(d.source) || selected.has(d.target) ? 1 : 0.13) : 0.8,
      );
      const keep = new Set(),
        placed = [];
      const weight = (d) =>
        (selected.has(d) ? 500 : 0) +
        (type(d) === '文章' ? 100 : 0) +
        (type(d) === '专题' ? 50 : 0) +
        d.degree;
      for (const d of [...nodes].sort((a, b) => weight(b) - weight(a))) {
        if (
          on ? !near.has(d) : k <= 1.4 && nodes.length >= 26 && d.degree < 5 && type(d) !== '文章'
        )
          continue;
        const y = d.y + radius(d) + 11,
          half = Math.min(13, d.title.length) * 5.8 + 5;
        if (
          !selected.has(d) &&
          nodes.some(
            (b) =>
              b !== d &&
              Math.abs(y - b.y) < radius(b) + 6 &&
              Math.abs(d.x - b.x) < half + radius(b),
          )
        )
          continue;
        if (placed.some((b) => Math.abs(y - b.y) < 18 && Math.abs(d.x - b.x) < half + b.half))
          continue;
        placed.push({ x: d.x, y, half });
        keep.add(d);
      }
      labels.attr('display', (d) => (keep.has(d) ? null : 'none'));
    }
    $('#findnode').oninput = () => highlight();
    node
      .on('mouseenter', (_, d) => highlight(d))
      .on('mouseleave', () => highlight())
      .on('click', (_, d) => readDoc(d.path).catch((e) => toast(e.message)));
    function tick() {
      line
        .attr('x1', (d) => d.source.x)
        .attr('x2', (d) => d.target.x)
        .attr('y1', (d) => d.source.y)
        .attr('y2', (d) => d.target.y);
      node.attr('transform', (d) => 'translate(' + d.x + ',' + d.y + ')');
    }
    const topicsIndex = new Map((t ? [t] : topics().map((x) => x.name)).map((n, i) => [n, i]));
    sim = d3
      .forceSimulation(nodes)
      .force('charge', d3.forceManyBody().strength(-140))
      .force(
        'link',
        d3
          .forceLink(edges)
          .distance(65)
          .strength((d) => (d.extra ? 0.03 : 0.23)),
      )
      .force(
        'collide',
        d3.forceCollide().radius((d) => radius(d) + 20),
      )
      .force(
        'x',
        d3
          .forceX((d) => {
            let idx = topicsIndex.get(d.topic);
            return idx !== undefined ? (w * (idx + 1)) / (topicsIndex.size + 1) : w / 2;
          })
          .strength(0.24),
      )
      .force('y', d3.forceY(h / 2).strength(0.065))
      .on('tick', tick)
      .stop();
    sim.tick(140);
    tick();
    function fit() {
      let [x, X] = d3.extent(nodes, (d) => d.x),
        [y, Y] = d3.extent(nodes, (d) => d.y);
      if (!nodes.length) return;
      let k = Math.min(1.5, w / (X - x + 160), h / (Y - y + 80));
      svg.call(
        zoom.transform,
        d3.zoomIdentity.translate(w / 2 - (k * (x + X)) / 2, h / 2 - (k * (y + Y)) / 2).scale(k),
      );
    }
    svg.call(zoom);
    fit();
    highlight();
    node.call(
      d3
        .drag()
        .on('start', (e, d) => {
          sim.alphaTarget(0.12).restart();
          d.fx = d.x;
          d.fy = d.y;
        })
        .on('drag', (e, d) => {
          d.fx = e.x;
          d.fy = e.y;
        })
        .on('end', () => sim.alphaTarget(0)),
    );
    const tools = d3.select(map).append('div').attr('class', 'tools');
    for (const [i, title, fn] of [
      ['plus', '放大', () => svg.call(zoom.scaleBy, 1.25)],
      ['minus', '缩小', () => svg.call(zoom.scaleBy, 0.8)],
      ['maximize-2', '适合窗口', fit],
    ])
      tools.append('button').attr('class', 'ic').attr('title', title).html(icon(i)).on('click', fn);
  }
  $('#scope').onchange = $('#semantic').onchange = draw;
  let resize = new ResizeObserver(draw);
  resize.observe(map);
  graphStop = () => {
    resize.disconnect();
    sim?.stop();
  };
}

function dirty() {
  return (
    modal?.classList.contains('editor') &&
    [...modal.querySelectorAll('input,textarea')].some((x) => x.value !== x.defaultValue)
  );
}
window.addEventListener('beforeunload', (e) => {
  if (dirty()) {
    e.preventDefault();
    e.returnValue = true;
  }
});
window.addEventListener('focus', async () => {
  if (
    D &&
    !modal &&
    view !== 'room' &&
    view !== 'graph' &&
    !selected.size &&
    !$('#nameFilter')?.value &&
    view !== 'research'
  ) {
    try {
      await sync();
    } catch (e) {
      toast(e.message);
    }
  }
});
