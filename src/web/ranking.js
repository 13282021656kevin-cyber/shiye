// Latest verified report is independent of the free, local suggestions.
const dimensions = { impact: '决策影响', gain: '信息增量', test: '可验证性', support: '证据基础' };
const activeRanks = () => D.ranking.topics?.filter((t) => !D.pref.dismissed.includes(t.id)) || [];
const discoverCount = () => (D.ranking.topics ? activeRanks().length : pendingIdeas().length);
const vaultLabel = (f) => f.library || '拾页';
const rankFind = (id) => {
  const t = D.ranking.topics?.find((t) => t.id === id);
  if (!t) throw Error('报告已刷新，请重新选择');
  return t;
};
function rankStats(t) {
  return Object.entries(dimensions)
    .map(
      ([k, n]) =>
        `<div><small>${n}</small><strong>${(t.scores[k] * D.ranking.weights[k]) / 5}<small> / ${D.ranking.weights[k]}</small></strong><div><span style="width:${t.scores[k] * 20}%"></span></div></div>`,
    )
    .join('');
}
function rankView(t, j) {
  const libs = [...new Set(t.sources.map((r) => vaultLabel(file(r.path))))];
  return `<section class="proposal">
   <div class="place">${pad(j + 1)}</div>
   <div class="pitch">
    <div class="kicker">${t.leads.length > 1 ? '合并 ' + t.leads.length + ' 条线索' : t.leads.length ? '单条延伸' : '新发现'}　·　${e(libs.join('　×　'))}</div>
    <h2>${e(t.question)}</h2><p>${e(t.reason)}</p>
    <div class="rankActions">${b('rankDetails', '查看 ' + t.sources.length + ' 份素材', 'book-open', '', t.id)}${b('rankTray', '建立研究夹', 'folder-plus', 'plain', t.id)}${b('dismiss', '忽略', '', 'plain', t.id)}</div>
   </div>
   <div class="rating"><strong>${t.score}</strong><small> / 100</small><div class="bars">${rankStats(t)}</div></div>
 </section>`;
}
function renderRanking() {
  const r = D.ranking,
    job = D.health.deep,
    running = job.state === 'running';
  const list = activeRanks();
  const ignored = (r.topics || []).filter((x) => D.pref.dismissed.includes(x.id));
  const extra = D.options.filter((x) => !r.inputs?.some((p) => p.path === x.path)).length;
  const stats = r.topics
    ? `<div class="rankMeta"><span>${stamp(r.finished * 1000, true)}　·　${r.libraries} 个库　/　${r.inputs.length} 份材料　/　${r.leadCount} 条线索 → ${Object.keys(r.groups || {}).length} 组</span>${b('rankLog', '合并与暂缓记录', 'list', 'plain')}</div>`
    : '';
  page.innerHTML = `<div class="headline rankHead"><h1>发现</h1><div class="grow"></div>${b('vaults', '管理知识库', 'library-big')}${running ? b('deepStop', '停止分析', 'square', 'danger', job.id) : b('deepScope', 'Codex 深度分析', 'compass', 'primary')}</div>
 <div class="strip4">${b('ideaTab', '跨库选题', '', 'chosen4', 'ranked')}${b('ideaTab', '本地线索 · ' + pendingIdeas().length, '', '', 'leads')}${b('ideaTab', '语义关联', '', '', 'pairs')}<div class="grow"></div>${r.topics ? b('exportRank', '导出报告', 'download', 'plain') : ''}${b('rankScale', '评分依据', 'list', 'plain')}</div>
 ${running ? `<p role="status" class="call4">${job.step === 1 ? '1 / 2　语义合并' : '2 / 2　对照证据与排序'}　·　${e(job.phase)}　·　可离开此页，完整结果通过核对后才会替换。</p>` : job.state === 'failed' || job.state === 'stopped' ? `<p class="call4">${job.state === 'failed' ? '上次分析未完成' : '上次分析已停止'}　${e(job.error)}　旧报告已保留。</p>` : ''}
 ${r.stale ? '<p class="call4">上次使用的材料有变动、已归档或已断开。旧推荐已隐藏，请重新选择分析范围。</p>' : ''}
 ${
   r.topics
     ? `<div class="reportHead"><h2>研究优先级</h2>${stats}</div>
 ${extra ? `<p class="sub">还有 ${extra} 份可选材料未纳入本次分析。</p>` : ''}
 ${list.map(rankView).join('') || empty('暂无待研究选题。请查看合并与暂缓记录，或恢复已忽略的选题。')}
 ${ignored.length ? `<details class="entry4"><summary>已忽略的跨库选题 · ${ignored.length}</summary>${ignored.map((t) => b('dismiss', '恢复 · ' + t.question, '', 'linkrow', t.id)).join('')}</details>` : ''}`
     : `<div class="rankIntro"><h2>哪些问题值得接着研究？</h2><p>让 Codex 对照不同库里的原文和你已经写过的文章，合并重复问题，列出值得验证的假设、证据缺口与最小验证步骤。</p><p class="sub">先核对材料再提交。日常本地扫描继续运行，只有主动提交会调用 Codex。</p>${running ? '' : b('deepScope', '选择分析材料', 'folder-open')}</div>`
 }`;
}
function deepScope() {
  const items = D.options,
    prior = D.ranking.inputs;
  if (!items.length) throw Error('请先接入知识库并准备材料');
  let total = 0;
  const list = items
    .map((o, k) => {
      const f = file(o.path);
      const checked = prior
        ? prior.some((x) => x.path === o.path && x.rev === o.rev)
        : k < 40 && total + o.size <= 60000;
      if (checked) total += o.size;
      return `<div class="scopeRow"><label><input type="checkbox" name="source" value="${k}" ${checked ? 'checked' : ''}><span><b>${e(f.title)}</b><small>${e(vaultLabel(f))}　·　${e(o.context ? f.kind + ' / 仅作对照' : category4[f.category] || '笔记')}　·　${o.size} 字符</small></span></label>${b('preview4', '预览', '', 'plain', o.path)}</div>`;
    })
    .join('');
  form(
    'Codex 跨库分析',
    `<p>只提交勾选的笔记正文、标题、材料类型及对应的本地线索。库名使用代号。内容相同的笔记只列一次，旧稿和核查用来判断还有哪些问题没解决。</p>
 <div class="rankMeta"><b id="scopeTotal"></b><div>${b('scopeAll', '全选', '', 'plain', 'all')}${b('scopeAll', '清空', '', 'plain', 'none')}</div></div>
 ${list}<p class="sub">至少两个库、两份非对照笔记，最多 40 份、6 万字符。通过本机 Orca 提交给 Codex，先归组再评估，最多使用两次模型调用。分析记录保存在本机，不修改原库。</p>
 ${prior ? '<label class="accept4"><input type="checkbox" name="force">材料相同时也重新分析，额外使用额度</label>' : ''}`,
    '开始跨库分析',
    async (x, form) => {
      const selection = new FormData(form).getAll('source').map((k) => items[k]);
      const id = await api('deepStart', { selection, force: !!x.force });
      closeAll();
      ideaMode = 'ranked';
      await sync();
      toast(id === 'cached' ? '材料相同，已复用上次报告' : '已提交 Orca，分析完成后自动更新');
    },
    'reader',
  );
  const root = modal;
  function totals() {
    const checked = [...root.querySelectorAll('input[name=source]:checked')].map(
      (el) => items[el.value],
    );
    const libraries = new Set(checked.map((o) => file(o.path).external || 'local')).size;
    const size = checked.reduce((n, o) => n + o.size, 0);
    root.querySelector('#scopeTotal').textContent =
      libraries + ' 个库  /  ' + checked.length + ' 份  /  ' + size + ' 字符';
    root.querySelector('button[type=submit]').disabled =
      libraries < 2 ||
      checked.filter((o) => !o.context).length < 2 ||
      size > 60000 ||
      checked.length > 40;
  }
  root.querySelector('form').onchange = totals;
  actions.scopeAll = (id) => {
    root.querySelectorAll('[name=source]').forEach((el) => (el.checked = id === 'all'));
    totals();
  };
  totals();
}
function rankLog() {
  const r = D.ranking;
  const groups = Object.entries(r.groups || {});
  const rows = groups
    .map(([code, g]) => {
      const selected = r.topics.find((t) => t.groups.includes(code));
      const parked = r.parked.find((t) => t.group === code);
      return `<details><summary>${g.leads.length} 条　${e(g.label)}　·　${selected ? selected.score + ' 分' : '暂缓'}</summary><p>${e(g.basis)}</p><ol>${g.leads.map((q) => '<li>' + e(q) + '</li>').join('')}</ol><p>${selected ? '推荐方向　' + e(selected.question) : '暂缓原因　' + e(parked.reason)}</p></details>`;
    })
    .join('');
  const newIdeas = r.topics.filter((t) => !t.leads.length);
  show(
    '合并与暂缓记录',
    `<div class="rankLog"><p>${r.leadCount} 条原线索归为 ${groups.length} 组，${r.parked.length} 组暂缓。每条线索只归到一处。</p>${rows}
 ${newIdeas.length ? '<h3>从原文新发现</h3>' + newIdeas.map((t) => '<p>' + e(t.question) + '</p>').join('') : ''}
 <h3>本轮材料</h3>` +
      r.inputs
        .map((o) =>
          b(
            'preview4',
            vaultLabel(file(o.path)) + ' · ' + file(o.path).title,
            '',
            'linkrow',
            o.path,
          ),
        )
        .join('') +
      '</div>',
    'reader',
  );
}
function rankDetails(id) {
  const t = rankFind(id);
  show(
    '研究建议 · ' + t.score + ' 分',
    `<article class="rationale"><h2>${e(t.question)}</h2><p>${e(t.reason)}</p><div class="rating"><div class="bars">${rankStats(t)}</div></div><h3>还缺什么证据</h3><p>${e(t.gap)}</p><h3>最小验证</h3><p>${e(t.experiment)}</p>
 ${t.leads.length ? `<details><summary>原线索 · ${t.leads.length}</summary>${t.leads.map((q) => '<p>' + e(q) + '</p>').join('')}</details>` : ''}
 <div class="rankMeta"><h3>相关素材</h3>${b('rankTray', '建立研究夹', 'folder-plus', 'primary', id)}</div>
 ${t.sources
   .map((s) => {
     const f = file(s.path);
     return `<section class="entry4"><small>${e(vaultLabel(f))}　/　${s.context ? '对照 · ' + e(f.kind) : e(category4[f.category] || '笔记')}　·　第 ${s.paragraph} 段</small><h3>${e(f.title)}</h3><p>${e(s.use)}</p><blockquote>${e(s.excerpt)}</blockquote>${b('preview4', '查看全文', 'book-open', 'plain', s.path)}</section>`;
   })
   .join('')}</article>`,
    'reader',
  );
}
Object.assign(actions, {
  deepScope,
  rankDetails,
  rankLog,
  deepStop: async (id) => {
    await api('deepStop', { id });
    await sync();
  },
  rankTray: (id) => reviewIdea(id, { ...rankFind(id), run: D.ranking.id }),
  rankScale: () =>
    show(
      '研究价值如何排序',
      `<p>Codex 为每个维度评 0 至 5 分，拾页按下列权重折算并排序。同分先看信息增量，再看决策影响。</p>
 ${['决策影响 · 35%　能否改变投入、实验或方案选择？', '信息增量 · 30%　旧稿已经回答了多少？', '可验证性 · 20%　能否设计成本可控的区分性检验？', '证据基础 · 15%　原始数据是否充分、彼此独立？'].map((s) => '<p class="entry4">' + s + '</p>').join('')}
 <p>分值用于安排研究顺序，无法代表结论的正确概率。单条笔记在多个库中出现只计算一次。同源论文仍需人工复核。每个推荐必须有来自两个库的可定位引文。</p>`,
    ),
});

actions.exportRank = () => {
  const r = D.ranking;
  const body = [
    '# 跨库研究建议',
    '生成时间 ' +
      new Date(r.finished * 1000).toLocaleString('zh-CN') +
      '　·　' +
      r.libraries +
      ' 个库，' +
      r.inputs.length +
      ' 份材料，' +
      r.leadCount +
      ' 条原线索。',
    '分数表示研究优先级。实验建议尚待验证。',
  ];
  for (const [index, t] of r.topics.entries()) {
    body.push(
      '## ' + (index + 1) + '. ' + t.question + '（' + t.score + ' 分）',
      Object.entries(dimensions)
        .map(([k, v]) => v + ' ' + (t.scores[k] * r.weights[k]) / 5 + '/' + r.weights[k])
        .join('　'),
      t.reason,
      '**证据缺口**　' + t.gap,
      '**最小验证**　' + t.experiment,
      '### 相关素材',
    );
    for (const s of t.sources) {
      const f = file(s.path);
      body.push(
        '- ' +
          vaultLabel(f) +
          ' / ' +
          (f.external ? f.origin : f.path) +
          ' · 第 ' +
          s.paragraph +
          ' 段　' +
          s.use,
      );
    }
    if (t.leads.length) body.push('### 合并前的问题', t.leads.map((q) => '- ' + q).join('\n'));
  }
  if (r.parked.length)
    body.push(
      '## 暂缓研究',
      ...r.parked.map(
        (t) =>
          '### ' +
          t.question +
          '\n\n' +
          t.reason +
          '\n\n' +
          t.leads.map((q) => '- ' + q).join('\n'),
      ),
    );
  download('拾页-跨库选题-' + r.id, body.join('\n\n'));
};
