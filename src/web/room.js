// Reader links annotations and editable drafts to a specific immutable article version.
let books = [],
  book = null,
  focusA = false,
  sideA = 'sources',
  activeSource = '',
  zoomA = 0,
  editing = false,
  readerTicket = 0;
let comment = '',
  excerpt = '',
  refsA = [],
  draft = null,
  authorBody = '',
  authorTitle = '',
  cacheKey = '';
function rememberEdits() {
  if (!book || !$('#reading')) return;
  if ($('#comment')) comment = $('#comment').value;
  if ($('#manuscript')) {
    authorBody = $('#manuscript').value;
    authorTitle = $('#authorTitle').value;
  }
  if (comment || excerpt || editing)
    sessionStorage.setItem(
      cacheKey,
      JSON.stringify({ editing, comment, excerpt, authorBody, authorTitle, draft, rev: book.rev }),
    );
  else sessionStorage.removeItem(cacheKey);
}
async function room() {
  const ticket = ++readerTicket;
  rememberEdits();
  books = files().filter((f) => f.kind === '文章');
  let f = books.find((f) => f.path === roomPath) || books[0];
  if (!f) {
    stage.innerHTML = `<div class="noTask"><h2>还没有文章</h2>${b('home', '从素材开始研究', 'folder-open')}</div>`;
    return;
  }
  let result = await api('doc', { path: f.path });
  if (view !== 'room' || ticket !== readerTicket) return;
  const same = book?.path === f.path;
  book = Object.assign(f, result);
  cacheKey = 'ks.read.' + f.path;
  if (!same) {
    sideA = 'sources';
    activeSource = '';
    focusA = false;
  }
  const saved = JSON.parse(sessionStorage.getItem(cacheKey) || '{}');
  editing = !!saved.editing;
  comment = saved.comment || '';
  excerpt = saved.excerpt || '';
  draft = saved.draft || null;
  authorBody = saved.authorBody ?? rawText(f.body);
  authorTitle = saved.authorTitle || f.title;
  if (saved.rev && saved.rev !== f.rev) toast('原稿有改动，保留了本页的编辑副本，请核对后另存');
  refsA = f.refs.map(findRef).filter(Boolean);
  renderA();
}
function rawText(body) {
  return body
    .replace(/^---\r?\n[^]*?\r?\n---\r?\n/, '')
    .trim()
    .replace(/^# [^\n]*\n?/, '')
    .trim();
}
function related(kind) {
  return files().filter((d) => d.kind === kind && d.refs.includes(book.stem));
}
function margin() {
  const ns = related('批注'),
    ds = related('草稿');
  $('#margin').innerHTML =
    `<div class="row mtabs">${join(
      [
        ['sources', '原件', refsA.length],
        ['notes', '批注', ns.length],
        ['drafts', '草稿', ds.length],
      ].map(([v, t, n]) => b('mtab', t + ' ' + n, '', sideA === v ? 'on' : '', v)),
    )}</div>` +
    (sideA === 'sources'
      ? join(
          refsA.map(
            (f, k) =>
              `<section class="source ${f.path === activeSource ? 'marked' : ''}"><div class="row"><small>${pad(k + 1)}</small><b>${e(f.title)}</b><span class="grow"></span>${tool('doc', 'arrow-up-right', '查看原文', f.path)}</div><p>${e(f.summary)}</p></section>`,
          ),
        ) + b('annotate', '记一条批注', 'pen-line', 'writeNote')
      : sideA === 'notes'
        ? `<div class="noteform">${excerpt ? '<blockquote>' + e(excerpt) + '</blockquote>' : ''}<textarea id="comment" placeholder="写下想法或待核实的问题…">${e(comment)}</textarea>${b('saveNote', '保存批注', 'check', 'solid')}</div>` +
          join(
            ns.map(
              (f) =>
                `<section class="source"><div class="row"><small>${stamp(f.modified)}</small><span class="grow"></span>${tool('doc', 'arrow-up-right', '查看批注', f.path)}</div><p>${e(f.summary.split('---')[0])}</p></section>`,
            ),
          )
        : join(
            ds.map(
              (f) =>
                `<section class="source"><b>${e(f.title)}</b><p>${stamp(f.modified, true)}</p>${b('continueDraft', '继续编辑', 'pen-line', '', f.path)}${tool('doc', 'arrow-up-right', '查看草稿', f.path)}</section>`,
            ),
          ) || empty('改稿后在此继续写作'));
  if ($('#comment')) $('#comment').oninput = rememberEdits;
}
function renderA() {
  const body = rawText(book.body),
    size = body.replace(/\[\[.*?\]\]/g, '').length,
    headings = [...body.matchAll(/^## (.+)$/gm)].map((m) => m[1]);
  const task = getrun(book.batch) || D.runs.find((r) => r.docs.some((d) => d.path === book.path));
  const articleHtml = markdown(body).replace(
    /<button class="wiki" data-act="doc" data-v="([^"]+)" data-heading="([^"]*)">.*?<\/button>/g,
    (all, p, heading) => {
      const idx = refsA.findIndex((f) => e(f.path) === p);
      return idx < 0
        ? all
        : `<sup><button title="${e(refsA[idx].title)}" ${act('ref', refsA[idx].path)} data-heading="${heading}">${pad(idx + 1)}</button></sup>`;
    },
  );
  stage.innerHTML = `<div id="reading" class="${focusA ? 'focus' : ''}">
 <header class="row"><button ${act('findessay')}>${i('library-big')} 我的文稿 ${i('chevron-down', 14)}</button>${b('versions', '版本', 'history', 'history4')}${task ? b('research', '研究记录', 'workflow', 'historyLink', task.id) : ''}<span class="grow"></span>
 ${tool('scale', 'type', '切换字号')}${tool('bookStar', favorite(book.path) ? 'bookmark-check' : 'bookmark', '收藏文章')}${tool('exportA', 'download', '导出 Markdown')}<div class="sep"></div>${b('focus', focusA ? '退出专注' : '专注阅读', focusA ? 'shrink' : 'expand', 'bare')}
 ${editing ? b('cancelDraft', '取消') + b('saveDraft', '保存草稿', 'check', 'solid') : b('editA', '改稿', 'pen-line', 'solid')}</header>
 <div class="spread"><aside class="archive"><div class="row caption">文章与版本</div>
 ${join(books.map((x) => `<button class="essay ${x === book ? 'selected' : ''}" ${act('room', x.path)}><small>${e(x.topic)}　/　v${e(x.stem.split('-v').at(-1))} ${favorite(x.path) ? ' · 已收藏' : ''}</small><span>${e(x.title)}</span></button>`))}
 <div class="caption outline">本篇目录</div>${join(headings.map((h, k) => `<button class="jump" ${act('jump', k)}>${e(h)}</button>`))}
 </aside>
 <div class="leaf" style="--size:${[17, 19, 21][zoomA]}px">
 <div class="row byline"><b>${e(book.topic)}</b><span>v${e(book.stem.split('-v').at(-1))}</span><span class="grow"></span><span>${size} 字　·　约 ${Math.ceil(size / 350)} 分钟</span></div>
 ${editing ? `<label>草稿标题<input id="authorTitle" value="${e(authorTitle)}"></label>` : `<h1>${e(book.title)}</h1><canvas id="ink" aria-label="远山、落日和一叶扁舟"></canvas>`}
 ${context4()}<div class="credit row"><span>${editing ? (draft ? '继续编辑草稿' : '另存到收件箱，原稿保留') : e(book.body.match(/created: (.*)/)?.[1] || '') + '　/　' + (book.approved ? '定稿' : book.automatic ? '自动稿 · 待审' : '编辑稿 · 待审')}</span><span class="grow"></span>${b('phoneNotes', '原件与批注', 'panel-right', 'phoneOnly')}${editing ? 'Markdown' : tool('doc', 'arrow-up-right', '查看文件及反向链接', book.path)}</div>
 ${editing ? `<textarea id="manuscript">${e(authorBody)}</textarea>` : `<article id="essay">${articleHtml}</article>`}
 </div><aside id="margin"></aside></div><button id="quoteTool" hidden ${act('annotate')}>${i('highlighter')} 批注选文</button></div>`;
  if (!editing) landscape();
  margin();
  if (editing) $('#authorTitle').oninput = $('#manuscript').oninput = rememberEdits;
  const el = $('#essay');
  if (el)
    el.onmouseup = (ev) => {
      const selection = getSelection();
      if (!selection.rangeCount) return;
      const fragment = selection.getRangeAt(0).cloneContents();
      fragment.querySelectorAll('sup').forEach((el) => el.remove());
      const sel = fragment.textContent.trim().slice(0, 1200),
        tool = $('#quoteTool');
      tool.hidden = !sel;
      if (sel) {
        tool.dataset.quote = sel;
        tool.style.top = Math.max(0, ev.clientY - 51) + 'px';
        tool.style.left = Math.min(innerWidth - 130, ev.clientX) + 'px';
      }
    };
  $('.leaf').onscroll = () => ($('#quoteTool').hidden = true);
}
function revealMargin() {
  if (focusA) {
    focusA = false;
    $('#reading').classList.remove('focus');
    $('[data-act=focus]').innerHTML = i('expand') + '专注阅读';
  }
  $('#margin').classList.add('opened');
  if (innerWidth <= 1080 && !$('#margin .dismiss'))
    $('#margin').insertAdjacentHTML('afterbegin', b('closeMargin', '收起', 'x', 'dismiss'));
}
function clearDraft() {
  editing = false;
  draft = null;
  authorBody = rawText(book.body);
  authorTitle = book.title;
  renderA();
  rememberEdits();
}
Object.assign(actions, {
  findessay: () =>
    show(
      '文章与版本',
      join(
        books.map((f) =>
          b(
            'room',
            f.title + ' · ' + f.stem.split('-').at(-1),
            favorite(f.path) ? 'bookmark-check' : 'book-open',
            'linkrow',
            f.path,
          ),
        ),
      ),
    ),
  mtab: (v) => {
    sideA = v;
    margin();
    revealMargin();
  },
  phoneNotes: revealMargin,
  closeMargin: () => $('#margin').classList.remove('opened'),
  ref: (path, el) => showProof(path, el.dataset.heading),
  bookStar: async () => {
    await api('toggle', { key: 'favorites', value: book.path });
    await sync(false);
    renderA();
    toast(favorite(book.path) ? '已收藏' : '已取消收藏');
  },
  focus: () => {
    const y = $('.leaf').scrollTop;
    focusA = !focusA;
    renderA();
    $('.leaf').scrollTop = y;
  },
  scale: () => {
    zoomA = (zoomA + 1) % 3;
    $('.leaf').style.setProperty('--size', [17, 19, 21][zoomA] + 'px');
  },
  jump: (v) => {
    if (editing) {
      const area = $('#manuscript');
      const hit = [...area.value.matchAll(/^## (.+)$/gm)][+v];
      area.focus();
      if (hit) {
        area.setSelectionRange(hit.index, hit.index + hit[0].length);
        area.scrollTop = (area.scrollHeight * hit.index) / area.value.length;
      }
      return;
    }
    $$('#essay h2')[+v]?.scrollIntoView({ behavior: 'smooth' });
  },
  annotate: (_, el) => {
    excerpt = el.dataset.quote || '';
    $('#quoteTool').hidden = true;
    actions.mtab('notes');
    $('#comment').focus();
    rememberEdits();
  },
  saveNote: async () => {
    const body = $('#comment').value.trim();
    if (!body) return $('#comment').focus();
    const f = book;
    await api('writing', { path: f.path, rev: f.rev, kind: '批注', body, excerpt });
    await sync(false);
    if (f !== book || view !== 'room') return;
    comment = excerpt = '';
    $('#comment').value = '';
    rememberEdits();
    actions.mtab('notes');
    toast('批注已存入 Obsidian 收件箱');
  },
  editA: () => {
    editing = true;
    renderA();
    rememberEdits();
    $('#manuscript').focus();
  },
  cancelDraft: () => {
    if (!confirm('放弃当前未保存的修改？')) return;
    clearDraft();
  },
  continueDraft: async (path) => {
    if (editing && !confirm('切换草稿将放弃未保存的修改，继续吗？')) return;
    const data = await api('doc', { path });
    draft = { path, rev: data.rev };
    authorBody = rawText(data.body)
      .replace(/\n---\n\n原稿 · \[\[.*?\]\]$/, '')
      .trim();
    authorTitle = data.body.match(/^# (.*)/m)?.[1] || book.title;
    actions.editA();
  },
  saveDraft: async () => {
    rememberEdits();
    if (!authorBody.trim() || !authorTitle.trim()) throw Error('请填写标题和正文');
    const f = book;
    const p = await api('writing', {
      path: f.path,
      rev: f.rev,
      kind: '草稿',
      body: '# ' + authorTitle + '\n\n' + authorBody,
      draft: draft?.path,
      draftRev: draft?.rev,
    });
    await sync(false);
    if (f !== book || view !== 'room') return;
    sideA = 'drafts';
    clearDraft();
    revealMargin();
    toast('草稿已存入收件箱，原文保持不变');
  },
  exportA: () =>
    download(
      editing ? authorTitle : book.title,
      editing ? '# ' + authorTitle + '\n\n' + authorBody : book.body,
    ),
});
