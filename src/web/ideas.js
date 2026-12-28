let libraryId = '',
  ideaMode = 'ranked',
  ideaFilter = '',
  ideaPage = 6;
const matches4 = (f, q) =>
  q
    .toLowerCase()
    .trim()
    .split(/\s+/)
    .every((s) =>
      [f.title, f.path, f.summary, f.library, f.topic].join(' ').toLowerCase().includes(s),
    );
const category4 = { source: '原始资料', analysis: '论文解读', thought: '个人思考' };
const choice = (f) => (derived(f) ? 'thought' : kinds[f.path] || f.category || 'source');
const kindLabel = (f) => (derived(f) ? '参考意见' : category4[choice(f)]);
const kindOptions = (f) =>
  derived(f)
    ? '<option value="thought">参考意见</option>'
    : Object.entries(category4)
        .map(
          ([id, label]) =>
            `<option value="${id}" ${choice(f) === id ? 'selected' : ''}>${label}</option>`,
        )
        .join('');
function bindKinds(list) {
  list.forEach((f, j) => {
    const el = modal.querySelector('[name=kind' + j + ']');
    el.onchange = () => {
      kinds[f.path] = el.value;
      persistTray();
      trayC();
    };
  });
}
const outlineKey = () => 'ks.outline.' + JSON.stringify(tray.slice().sort());
function outlineWarning() {
  if (!brief || !outlineOrder || JSON.stringify(outlineOrder) === JSON.stringify(tray)) return '';
  const change = (a, b) =>
    a
      .filter((k) => !b.includes(k))
      .map((k) => file(k)?.title || k)
      .join('、');
  let add = change(tray, outlineOrder),
    del = change(outlineOrder, tray);
  return `<div class="call4">手写提纲已保留 · 请核对${add ? '　新增 ' + e(add) : ''}${del ? '　移除 ' + e(del) : ''}${!add && !del ? '素材顺序变化' : ''}</div>`;
}
function stashTray() {
  if (tray.length || question || brief)
    priorTray = { tray, question, brief, trayRevs, kinds, previousBrief, outlineOrder };
}
function trayNotice() {
  return (
    (outlineWarning() ? b('build', '选材有变 · 查看提纲', 'list', 'plain') : '') +
    (priorTray ? b('restoreTray', '恢复上一研究夹', 'history', 'plain') : '')
  );
}
function lengthFields() {
  return `<div class="line length4"><label>写作模式<select name="mode"><option value="deep">深度文章 · 约 3600 字</option><option value="short">简报 · 约 700 字</option><option value="custom">自定篇幅</option></select></label><label hidden>目标字数<input name="length" type="number" min="500" max="8000" value="2500"></label></div><small>篇幅为目标值。需要先审阅论点时，运行至审查阶段后调整提纲再成文。</small>`;
}
document.addEventListener('change', (ev) => {
  if (ev.target.matches('.length4 select')) {
    const input = ev.target.form.querySelector('input[name=length]');
    input.disabled = input.closest('label').hidden = ev.target.value !== 'custom';
  }
});
const pendingIdeas = () => D.ideas.filter((r) => !D.pref.dismissed.includes(r.id));
const sourceName = (f) =>
  f.external ? f.library + ' / ' + f.origin : f.origin ? f.path + '　←　' + f.origin : f.path;
const connectedLibraries = () => D.libraries.filter((x) => x.enabled);
function libraryBar() {
  return `<div class="strip4">${[['', '所有库'], ['local', '拾页'], ...connectedLibraries().map((x) => [x.id, x.name + ' · 只读'])].map(([id, n]) => b('pickLib', n, '', id === libraryId ? 'chosen4' : '', id)).join('')}<div class="grow"></div>${b('gaps', '关联检查', 'link-2')}${b('vaults', '管理知识库', 'library-big')}</div>`;
}
function vaults() {
  show(
    '管理知识库',
    `<div class="call4">外库仅在本机读取。选定资料发起研究时保存独立快照。断开后保留已归档的快照。</div><section class="entry4"><b>拾页</b>　主库 · 可读写</section>` +
      D.libraries
        .map(
          (v) =>
            `<section class="entry4"><div class="line"><b>${e(v.name)}</b><span class="grow"></span>${b('linkVault', v.enabled ? '断开连接' : '只读接入', v.enabled ? 'x' : 'plus', v.enabled ? '' : 'primary', v.id)}</div><p class="path sub">${e(v.path)}</p><small>${v.offline ? '原库不可用' : v.enabled ? '只读　·　' + v.count + ' 份非空笔记　·　' + v.skipped + ' 项未读（权限、格式或大小限制）' : '已在 Obsidian 登记'}</small></section>`,
        )
        .join('') +
      '<p class="sub">在 Obsidian 打开其他本地库，再点击刷新。只读取 2 MB 以内的 Markdown，跳过隐藏目录、符号链接和指令文件。</p>' +
      b('reloadVaults', '刷新库列表', 'refresh-cw'),
  );
}
const gaps = (f) => f.refs.filter((x) => x && !targetOf(f, x));
function linkInfo(f) {
  const links = gaps(f);
  return !links.length
    ? ''
    : `<details class="call4"><summary>本库缺少 ${links.length} 个关联目标 · 按需查找</summary>${links.map((x) => b('seekLink', x, 'search', 'linkrow', linkKey(f, x))).join('')}</details>`;
}
function renderIdeas() {
  const list = (
    ideaMode === 'dismissed'
      ? D.ideas.filter((x) => D.pref.dismissed.includes(x.id))
      : pendingIdeas()
  ).filter((x) => !ideaFilter || x.kind === ideaFilter);
  page.innerHTML = `<div class="headline"><h1>发现</h1><span>${pendingIdeas().length} 个研究线索</span><div class="grow"></div>${b('vaults', '管理知识库', 'library-big')}${b('refresh', '重新发现', 'refresh-cw')}</div>
 <div class="strip4">${[
   ['ranked', '跨库选题'],
   ['leads', '本地线索'],
   ['pairs', '语义关联'],
   ['dismissed', '已忽略'],
 ]
   .map(([id, n]) => b('ideaTab', n, '', ideaMode === id ? 'chosen4' : '', id))
   .join(
     '',
   )}<span class="grow"></span><select id="kind4" aria-label="筛选线索">${['', ...new Set(D.ideas.map((x) => x.kind))].map((k) => `<option value="${e(k)}" ${k === ideaFilter ? 'selected' : ''}>${e(k || '全部线索')}</option>`).join('')}</select></div>
 <p class="sub">依据笔记提问和新旧材料，在本机推荐。线索需要核实，不会自动启动研究。</p>
 <div class="ideas4">${
   list
     .slice(0, ideaPage)
     .map((x, k) => {
       const f = file(x.origin);
       return `<section class="idea4"><div class="line"><small>${pad(k + 1)}　/　${e(x.kind)}</small> <span class="grow"></span>${b('dismiss', ideaMode === 'dismissed' ? '恢复' : '忽略', '', 'plain', x.id)}</div>
 <h2>${e(x.question)}</h2>${x.excerpt ? `<div class="call4">待对照　${e(short(x.related[0].excerpt, 72))}</div>` : ''}
 <p>${e(f.library || '拾页')}　·　${e(short(f.title, 46))}</p>
 <div class="line">${b('idea', '核对 ' + (x.related.length + 1) + ' 份材料', 'folder-open', 'primary', x.id)}${x.prior ? b('room', '对照旧稿', 'book-open', 'plain', x.prior) : ''}</div></section>`;
     })
     .join('') || empty('暂无此类线索。接入外库或补充带问题的笔记后刷新。')
 }</div>${list.length > ideaPage ? b('moreIdeas', '查看更多线索', 'chevron-down') : ''}`;
  $('#kind4').onchange = (ev) => {
    ideaFilter = ev.target.value;
    ideaPage = 6;
    renderIdeas();
  };
}
function reviewIdea(id, ranked = null) {
  const x = ranked || D.ideas.find((x) => x.id === id);
  const items = ranked
    ? x.sources
    : [{ path: x.origin, excerpt: x.excerpt || file(x.origin).summary }, ...x.related];
  form(
    '从线索开始',
    `<label>研究问题<textarea name="q" required maxlength="600">${e(x.question)}</textarea></label>
 ${ranked ? '<label class="accept4"><input type="checkbox" name="withPlan" checked>带入证据缺口与最小验证建议作为待核查提纲</label>' : ''}
 <small>只加入勾选内容。${tray.length ? '当前研究夹会暂存，可恢复。' : ''}</small>
 ${items
   .map((r, i) => {
     const f = file(r.path);
     return `<section class="entry4"><div class="line"><input type="checkbox" name="pick" value="${i}" aria-label="选择第 ${i + 1} 项" ${(ranked ? !r.context : !i) ? 'checked' : ''}><b>${e(f.title)}</b></div><small class="path">${e(sourceName(f))}</small><p>${e(r.excerpt)}</p><div class="line">${b('preview4', '预览全文', 'book-open', 'plain', f.path)}<small>${ranked ? e(r.use) : i ? '关联词 ' + e(r.terms.join(' · ') || '正文相近') : '问题出处'}</small><span class="grow"></span><select name="kind${i}" aria-label="分类">${kindOptions(f)}</select></div></section>`;
   })
   .join('')}`,
    '建立研究夹',
    async (z, form) => {
      const ids = new FormData(form).getAll('pick');
      if (!ids.length) throw Error('请至少选择一份材料');
      if (ranked && D.ranking.id !== ranked.run) throw Error('报告已变化，请重新核对');
      stashTray();
      tray = ids.map((n) => items[n].path);
      question = z.q;
      brief = previousBrief = '';
      if (ranked && z.withPlan) {
        brief =
          '## 待核查的证据缺口\n' +
          ranked.gap +
          '\n\n## 验证设想（尚未执行）\n' +
          ranked.experiment;
      }
      outlineOrder = brief ? [...tray] : null;
      trayRevs = {};
      kinds = {};
      ids.forEach((n) => (kinds[items[n].path] = z['kind' + n]));
      changedTray();
      mobileTray = true;
      hiddenTray = false;
      navigate('home');
    },
    'reader',
  );
}
Object.assign(actions, {
  classify: () => {
    const list = readyTray();
    show(
      '核对分类',
      list
        .map(
          (f, k) =>
            `<section class="entry4"><div class="line"><b>${k + 1}. ${e(f.title)}</b><select name="kind${k}" aria-label="分类">${kindOptions(f)}</select></div><small class="path">${e(sourceName(f))}</small></section>`,
        )
        .join('') +
        '<p>分类随研究夹自动保存。论文解读作为二手资料标记。</p>' +
        b('close', '完成', 'check', 'primary'),
    );
    bindKinds(list);
  },
  regen: () => {
    const t = modal.querySelector('textarea');
    const updated = readyTray()
      .map((f, k) => '## ' + (k + 1) + '. ' + f.title + '\n\n' + snippet(f) + '\n\n待核实')
      .join('\n\n')
      .slice(0, 6000);
    const lines = (s) => s.split('\n').filter((line) => line.trim());
    const old = lines(t.value),
      next = lines(updated);
    const delta = old
      .filter((x) => !next.includes(x))
      .map((x) => '- ' + x)
      .concat(next.filter((x) => !old.includes(x)).map((x) => '+ ' + x))
      .join('\n');
    show(
      '重排提纲预览',
      '<div class="diff4">' +
        changeHtml(delta || '仅顺序或间距调整') +
        '</div><details><summary>重排后全文</summary><pre>' +
        e(updated) +
        '</pre></details><div class="buttons">' +
        b('close', '保留原文') +
        b('applyOutline', '使用新提纲', 'list', 'primary') +
        '</div>',
      'reader',
      true,
    );
    actions.applyOutline = () => {
      closeModal();
      t.dataset.before = t.value;
      t.value = updated;
      t.oninput();
    };
  },
  undoOutline: () => {
    const t = modal.querySelector('textarea');
    if (!t.dataset.before) throw Error('暂无上一版');
    [t.value, t.dataset.before] = [t.dataset.before, t.value];
    t.oninput();
  },
  restoreTray: () => {
    const snap = priorTray;
    priorTray = null;
    stashTray();
    ({ tray, brief, question, kinds, trayRevs, outlineOrder, previousBrief } = snap);
    changedTray();
    refreshBoard();
  },
  vaults,
  reloadVaults: async () => {
    await sync();
    vaults();
  },
  linkVault: async (id) => {
    await api('library', { id, enabled: !D.libraries.find((x) => x.id === id).enabled });
    libraryId = '';
    await sync();
    vaults();
  },
  pickLib: (id) => {
    libraryId = id;
    navigate('library');
  },
  preview4: async (path) => {
    let d = await api('doc', { path });
    show(
      file(path).title,
      '<article class="prose">' + sourceMarkdown(d.body, file(path)) + '</article>',
      'reader',
      true,
    );
  },
  idea: (id) => reviewIdea(id),
  ideaTab: (id) => {
    ideaMode = id;
    ideaFilter = '';
    discover();
  },
  moreIdeas: () => {
    ideaPage += 6;
    renderIdeas();
  },
  revisePlan: (id) => {
    const r = getrun(id);
    form(
      '成文前调整',
      `<p>${e(r.question)}</p><details><summary>查看已完成的审查与研究</summary>${r.agents
        .filter((a) => a.status === 'done')
        .map((a) => '<article class="prose">' + markdown(a.body) + '</article>')
        .join(
          '',
        )}</details><label>作者提纲与核查要求<textarea name="brief" maxlength="6000">${e(r.brief)}</textarea></label><small>重用已完成的任务，继续运行至成文。会使用 Codex 额度。</small>`,
      '确认提纲并继续',
      async (z) => {
        await api('resume', { ...z, id, until: 'article' });
        closeAll();
        agentId = '';
        await sync();
      },
      'editor',
    );
  },
});

function duplicateWarning(group) {
  const dup = group.filter((f, i) => group.findIndex((g) => g.rev === f.rev) !== i);
  const papers = new Map();
  for (const f of group) {
    for (const id of new Set(
      (f.summary + ' ' + f.title).match(/[A-Za-z][A-Za-z0-9-]{5,}|\d{4}\.\d{4,5}/gi) || [],
    )) {
      const k = id.toLowerCase();
      if (/^(model|models|worlds|research|generation|survey|arxiv|control|version)$/.test(k))
        continue;
      papers.set(k, (papers.get(k) || 0) + 1);
    }
  }
  const shared = [...papers].filter(([, n]) => n > 1).map(([k]) => k);
  return (
    (dup.length
      ? '<div class="call4">相同内容 ' + dup.length + ' 份，仅保留排在前面的分类与快照。</div>'
      : '') +
    (shared.length
      ? '<div class="call4">可能同源 · ' + e(shared.join('、')) + '。请勿重复计证。</div>'
      : '')
  );
}
