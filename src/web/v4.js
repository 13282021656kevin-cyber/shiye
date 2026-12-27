const versionsOf = (topic) =>
  files()
    .filter((f) => f.kind === '文章' && f.topic === topic)
    .sort((x, y) => version(y) - version(x));
const version = (f) => Number(f?.stem.match(/-v(\d+)$/)?.[1] || 0);
const latestFor = (topic) => versionsOf(topic)[0];
const historyNotes = () =>
  files().filter(
    (f) =>
      f.kind === '批注' &&
      f.topic === book.topic &&
      !f.refs.includes(book.stem) &&
      versionsOf(book.topic).some((g) => version(g) < version(book) && f.refs.includes(g.stem)),
  );
function context4() {
  return `<div class="editor4">${editing ? b('reviewEdit', '核对并生成新版', 'clipboard-list', '') + b('sectionEdit', '分节编辑', 'list') + b('insertProof', '插入引文', 'link-2') : (book.previous ? b('diffPrev', '对比上一版', 'git-merge') : '') + (historyNotes().length ? b('oldNotes', '早期批注 ' + historyNotes().length, 'pen-line') : '') + (book.delta ? b('doc', '修订说明', 'file-text', '', book.delta) : '') + b('audit', '核对引文', 'clipboard-list')}</div>`;
}
function jumpSource(root, heading) {
  const target = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')].find(
    (el) => el.textContent.trim() === heading,
  );
  if (target) {
    target.classList.add('anchor4');
    target.scrollIntoView({ block: 'start' });
  }
}
async function showProof(path, heading) {
  const current = book;
  activeSource = path;
  actions.mtab('sources');
  const container = $('#margin .marked');
  if (!container) return;
  const f = file(path),
    d = await api('doc', { path });
  if (book !== current || !container.isConnected) return;
  const lines = d.body.split(/\r?\n/);
  const start = heading
    ? lines.findIndex((s) => s.replace(/^#{1,6}\s+/, '').trim() === heading && /^#{1,6}\s/.test(s))
    : -1;
  let end = lines.length;
  if (start >= 0) {
    const level = lines[start].match(/^#+/)[0].length;
    for (let k = start + 1; k < lines.length; k++)
      if ((lines[k].match(/^(#{1,6})\s/)?.[1].length || 7) <= level) {
        end = k;
        break;
      }
  }
  container.innerHTML = `<div class="line"><b>${e(f.title)}</b>${tool('doc', 'arrow-up-right', '查看原文', path)}</div><small>${start >= 0 ? '引用小节' : heading ? '未匹配标题 · 完整原文' : '文件级引用 · 完整原文'}</small><article class="prose proof4">${markdown(lines.slice(Math.max(0, start), end).join('\n'))}</article>`;
  container.querySelector('button').dataset.heading = heading || '';
  container.scrollIntoView({ block: 'start' });
}
const currentBody = () => '# ' + authorTitle.trim() + '\n\n' + authorBody.trim();
const payload4 = () => ({ topic: book.topic, path: book.path, rev: book.rev });
function changeHtml(s) {
  return s
    .split('\n')
    .map(
      (l) =>
        `<div class="${l.startsWith('+') ? 'plus4' : l.startsWith('-') ? 'minus4' : ''}">${e(l)}</div>`,
    )
    .join('');
}
const runForBook = () => getrun(book.batch);
function auditHtml(text) {
  let links = [...text.matchAll(/\[\[([^\]|]+)(?:\|[^\]]+)?\]\]/g)],
    chapters = text.split(/^## /m);
  return (
    `<p class="call4">${links.length} 处引文 · ${new Set(links.map((m) => m[1].split('#')[0])).size} 个目标　|　保存时会检查来源和小标题。请人工确认论点与引用相符。</p>` +
    chapters
      .map(
        (s) =>
          `<details class="entry4"><summary>${e(s.split('\n')[0])}　·　${(s.match(/\[\[/g) || []).length} 处引用</summary><article class="prose">${markdown(s)}</article></details>`,
      )
      .join('') +
    (runForBook()
      ? '<details class="entry4"><summary>查看本轮交叉审查</summary><article class="prose">' +
        markdown(runForBook().agents.find((a) => a.id === 'review')?.body || '') +
        '</article></details>'
      : '')
  );
}
function editorialReview() {
  rememberEdits();
  if (!authorTitle.trim() || !authorBody.trim()) throw Error('标题和正文不能为空');
  if (book.path !== latestFor(book.topic)?.path)
    throw Error('已有新版，请先另存草稿，再到最新版本合并修改');
  const text = currentBody(),
    initial = '# ' + book.title + '\n\n' + rawText(book.body);
  if (initial === text) throw Error('正文尚未改动');
  const lines = (s) => s.split('\n').filter(Boolean);
  const old = lines(initial),
    cur = lines(text);
  const diff = old
    .filter((s) => !cur.includes(s))
    .map((s) => '- ' + s)
    .concat(cur.filter((s) => !old.includes(s)).map((s) => '+ ' + s))
    .join('\n');
  const base = payload4();
  form(
    '核对后生成新版',
    auditHtml(text) +
      '<details open class="entry4"><summary>段落增删预览</summary><div class="diff4">' +
      changeHtml(diff || '仅顺序或间距调整') +
      '</div></details><label>修订说明<textarea name="reason" required maxlength="1000" placeholder="哪些判断改变了，为什么？"></textarea></label><label class="accept4"><input type="checkbox" name="checked" required> 已核对关键数据、原文与结论边界</label>',
    '保存为新版本',
    async (x) => {
      const next = await api('promote', {
        ...base,
        body: text,
        reason: x.reason,
        checked: !!x.checked,
      });
      await sync(false);
      closeAll();
      clearDraft();
      navigate('room', next);
      toast('已保存新版和修订说明，保留原稿');
    },
    'reader',
  );
}
Object.assign(actions, {
  reviewEdit: editorialReview,
  audit: () =>
    show('逐节核对', auditHtml('# ' + book.title + '\n\n' + rawText(book.body)), 'reader'),
  oldNotes: () =>
    show(
      '早期批注 · 只读回看',
      historyNotes()
        .map(
          (f) =>
            `<div class="entry4"><small>${e(f.refs.at(-1))}</small><p>${e(f.summary)}</p>${b('doc', '查看批注', 'pen-line', '', f.path)}</div>`,
        )
        .join(''),
    ),
  versions: () =>
    show(
      '文章版本',
      versionsOf(book.topic)
        .map(
          (f) =>
            `<div class="entry4"><div class="line"><b>v${pad(version(f))} · ${f.approved ? '定稿' : f.automatic ? '自动稿' : '编辑稿'}</b><span>${stamp(f.modified, true)}</span></div><h3>${e(f.title)}</h3><div class="line">${f.path !== book.path ? b('room', '打开', 'book-open', '', f.path) + b('diffPrev', '与当前版比较', 'git-merge', '', f.path) : '<small>当前阅读</small>'}${f.batch ? b('research', '研究记录', 'workflow', '', f.batch) : ''}${f.delta ? b('doc', '修订说明', 'file-text', '', f.delta) : ''}${f === versionsOf(f.topic)[0] && !f.approved ? b('accept4', '确认定稿', 'check', 'primary', f.path) : ''}</div></div>`,
        )
        .join(''),
      'reader',
    ),
  accept4: async (path) => {
    const f = file(path);
    if (
      !confirm(
        '确认将 ' + f.title + '（v' + pad(version(f)) + '）在拾页标记为定稿？保留原稿和所有历史。',
      )
    )
      return;
    await api('approve', { path, topic: f.topic, rev: f.rev, checked: true });
    closeAll();
    await sync();
  },
  diffPrev: async (id) => {
    const a = id || book.previous;
    const d = await api('diff', { a, b: book.path });
    show(
      '版本对比 · v' + pad(version(file(a))) + ' → v' + pad(version(book)),
      '<div class="diff4">' + changeHtml(d) + '</div>',
      'reader',
    );
  },
  sectionEdit: () => {
    rememberEdits();
    const parts = authorBody.split(/(?=^## )/m);
    const label = (s) => (s.startsWith('## ') ? s.split('\n')[0].slice(3) : '引言');
    form(
      '分节编辑',
      `<label>当前章节<select name="chapter">${parts.map((s, i) => `<option value="${i}">${e(label(s))}</option>`).join('')}</select></label>
        ${parts.map((s, i) => `<div data-section="${i}" ${i ? 'hidden' : ''}><textarea name="section${i}" aria-label="${e(label(s))}">${e(s)}</textarea></div>`).join('')}
        <small>切换章节会保留本次修改。应用后写回编辑器，可继续保存草稿或生成新版。</small>`,
      '应用修改',
      async (z) => {
        const updated = parts.map((s, i) =>
          z['section' + i] === s ? s : z['section' + i].trim() + '\n\n',
        );
        if (updated.some((s) => !s.trim())) throw Error('章节不能为空，请检查各节内容');
        authorBody = updated.join('').trim();
        closeAll();
        renderA();
        rememberEdits();
      },
      'editor',
    );
    const chapter = modal.querySelector('[name=chapter]');
    chapter.onchange = () =>
      modal.querySelectorAll('[data-section]').forEach((el) => {
        el.hidden = el.dataset.section !== chapter.value;
      });
  },
  insertProof: async () => {
    const area = $('#manuscript'),
      pos = area.selectionStart;
    const group = files().filter(
      (f) => f.topic === book.topic && ['论文解读', '个人思考', '原始资料'].includes(f.kind),
    );
    const blocks = await Promise.all(
      group.map(async (f) => {
        const raw = (await api('doc', { path: f.path })).body;
        const heads = [...raw.matchAll(/^#{1,6}\s+(.+)$/gm)]
          .map((x) => x[1].trim())
          .filter((h) => !/[|\[\]]/.test(h));
        return `<details class="entry4"><summary>${e(f.title)}</summary>${['', ...heads].map((h) => b('insertRef', h || '引用整份资料', 'link-2', 'linkrow', '[[' + f.stem + (h ? '#' + h : '') + ']]')).join('')}</details>`;
      }),
    );
    show('插入原件或小节', blocks.join(''));
    actions.insertRef = (ref) => {
      closeAll();
      area.setRangeText(ref, pos, pos, 'end');
      area.focus();
      rememberEdits();
    };
  },
});
