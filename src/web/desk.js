// The tray stores only the selected file paths, question and optional outline in this browser.
const storeKey = 'ks.tray.1';
function stored() {
  try {
    return JSON.parse(localStorage.getItem(storeKey)) || {};
  } catch {
    return {};
  }
}
let {
  tray = [],
  question = '',
  brief = '',
  trayRevs = {},
  kinds = {},
  outlineOrder = null,
  previousBrief = '',
  priorTray = null,
  lastOrder = [],
} = stored();
let clipOrder = [],
  listC = false,
  queryC = '',
  filterC = '全部',
  scopeC = '',
  hiddenTray = false,
  mobileTray = false,
  dragId = '';
const supported = [
  '原始资料',
  '论文解读',
  '外库',
  '个人思考',
  '收件箱',
  '文章',
  '专题',
  '核查',
  '草稿',
  '批注',
  '笔记',
  '大纲',
  '修订说明',
];
function persistTray() {
  localStorage.setItem(
    storeKey,
    JSON.stringify({
      tray,
      question,
      brief,
      trayRevs,
      kinds,
      outlineOrder,
      previousBrief,
      priorTray,
      lastOrder,
    }),
  );
}
function changedTray() {
  if (brief && !outlineOrder)
    outlineOrder = lastOrder.length ? [...lastOrder] : Object.keys(trayRevs);
  lastOrder = [...tray];
  trayRevs = Object.fromEntries(tray.map((id) => [id, trayRevs[id] || file(id)?.rev]));
  persistTray();
}
function clips() {
  let list = files().filter((f) => supported.includes(f.kind) && f.size && f.stem !== '工作台');
  const snapshots = new Set(
    list.filter((f) => ['原始资料', '个人思考', '论文解读'].includes(f.kind)).map((f) => f.rev),
  );
  if (filterC !== '收件箱') list = list.filter((f) => f.kind !== '收件箱' || !snapshots.has(f.rev));
  let deck = list.map((f) => ({
    ...f,
    id: f.path,
    t: f.library || f.topic || '未归类',
    type: { 原始资料: '原件', 个人思考: '随想', 论文解读: '解读' }[f.kind] || f.kind,
  }));
  let pins = ['文章', '随想', '原件'].map((k) => deck.find((d) => d.type === k)).filter(Boolean);
  return [...pins, ...deck.filter((d) => !pins.includes(d))];
}
function snippet(d) {
  return short(
    d.summary
      .replace(/^\s*(虚构样例。|练习数据 · 虚构|虚构试点。)/, '')
      .replace(/\b[\w-]*R\d{3}-\S+/g, '')
      .trim(),
    103,
  );
}
function tile(d) {
  const picked = tray.includes(d.id),
    memo = ['随想', '批注'].includes(d.type),
    pull = d.type === '核查',
    art = d === clipOrder.find((f) => f.type === '文章'),
    film = d.type === '原件' && /视频|访谈/.test(d.summary + d.title);
  let contents = `<h3>${e(d.title)}</h3><p>${e(snippet(d))}</p>`,
    cl = '';
  if (art) {
    cl = 'inkCard';
    contents = bookArt() + contents;
  } else if (memo) {
    cl = 'memo';
    contents = `<div class="tape"></div><small>${i('pen-line', 14)}　${e(short(d.title, 19))}</small><p>${e(short(snippet(d), 83))}</p>`;
  } else if (pull) {
    cl = 'pull';
    contents = `<strong>“</strong><p>${e(d.title)}</p><small>${e(short(snippet(d), 62))}</small>`;
  } else if (film) {
    cl = 'film';
    contents =
      `<div aria-hidden="true" class="frames">${join([0, 1, 2].map((j) => `<svg viewBox="0 0 80 60"><rect width="80" height="60" fill="${['#dfdec7', '#ebc49e', '#c2d0ce'][j]}"/><circle cx="${20 + j * 18}" cy="21" r="11" fill="#f85c32"/><path d="M-5 60L22 ${30 - j * 5}l20 18L70 21l20 25v22H-5" fill="#4a6662"/><path d="M0 70L52 ${40 - j * 5}l40 17v14" fill="#21322f"/></svg>`))}</div>` +
      contents;
  } else if (d.type === '原件')
    contents = `<div class="sourceflag">${i('files', 16)} 原始记录</div>` + contents;
  if (listC) contents = `<h3>${e(d.title)}</h3>`;
  return `<div class="tile ${cl} ${picked ? 'picked' : ''}" draggable="true" data-clip="${e(d.id)}"><button class="openTile" ${act(d.type === '文章' ? 'room' : 'doc', d.id)}>${contents}</button>
 <div class="metaC row"><small class="cut">${e(d.t)}</small> · ${d.type}<div class="grow"></div>${tool('addClip', picked ? 'check' : 'plus', picked ? '移出研究夹' : '加入研究夹', d.id)}</div></div>`;
}
function trayC() {
  if (!$('.tray')) return;
  $('.tray').innerHTML =
    `<div class="row trayTop">${folderC()}<h2>研究夹</h2><small>${tray.length}</small><div class="grow"></div>${tray.length ? tool('clearTray', 'rotate-ccw', '清空研究夹') : ''}${tool('hideTray', 'panel-right', '收起研究夹')}</div>
 <label>研究问题<textarea id="question" maxlength="600" placeholder="你想弄清楚什么？">${e(question)}</textarea></label>
 <div class="trayCap">已选素材　·　拖动排序 ${b('classify', '核对分类', '', 'trayLink')}</div><div id="picked">${join(
   tray.map((id, k) => {
     const f = file(id),
       changed = !f || hidden(id) || trayRevs[id] !== f.rev;
     return `<div class="itemC row" draggable="true" data-picked="${e(id)}">${i('grip-vertical', 15)}<button ${act('doc', id)}><b>${e(f?.title || id)}</b><small class="${changed ? 'warn' : ''}">${changed ? '已变化，请移除后重新选择' : e(f.library || f.topic || '未归类') + ' / ' + kindLabel(f)}</small></button>${k ? tool('moveC', 'arrow-up', '上移', id, 'moveC') : ''}${tool('remove', 'x', '移除', id)}</div>`;
   }),
 )}<button class="dropzone" ${act('pickMore')}>${i('plus', 16)}拖入素材或点此选择</button></div>
 <div class="build">${trayNotice()}<button ${act('build')} ${tray.length ? '' : 'disabled'}>${i('list-ordered')}${brief ? '编辑提纲' : '整理成提纲'}</button><button class="solid" ${act('launchTray')} ${tray.length ? '' : 'disabled'}>发起研究 ${i('arrow-right', 18)}</button>${b('newrun', '研究已有专题', 'folder-open')}</div>`;
  $('#question').oninput = (ev) => {
    question = ev.target.value;
    persistTray();
  };
}
function refreshBoard() {
  if (!$('.board')) return;
  clipOrder = clips();
  arrange();
  trayC();
}
function home() {
  stage.innerHTML = `<div class="boxC ${hiddenTray ? 'collapsed' : ''} ${mobileTray ? 'mobileTray' : ''}"><div class="desk"><div class="sheets">
 <div class="row cTitle"><h1>素材桌</h1><small id="totalC"></small><div class="grow"></div>
 <label class="searchC row">${i('search', 16)}<input type="search" placeholder="筛选素材…" value="${e(queryC)}"><kbd>/</kbd></label>
 ${b('upload', '导入资料', 'upload', 'outlineBtn')}${b('note', '随手记', 'plus', 'solid')}${tool('showTray', 'folder-open', '展开研究夹', '', 'reopen')}</div>
 <div class="row filtersC">${join(['全部', '外库', '收件箱', '原件', '解读', '随想', '文章', '核查', '草稿', '批注'].map((t) => b('filterC', t, '', filterC === t ? 'selected' : '', t)))}<div class="grow"></div><select id="filterTopic" aria-label="筛选专题"><option value="">所有专题</option>${options(scopeC)}</select>${tool('viewC', listC ? 'layout-grid' : 'list', listC ? '瀑布流' : '列表')}</div>
 <div class="board"></div></div><div class="tray"></div></div></div>`;
  refreshBoard();
  $('#filterTopic').onchange = (ev) => {
    scopeC = ev.target.value;
    arrange();
  };
  $('.searchC input').oninput = (ev) => {
    queryC = ev.target.value;
    arrange();
  };
  resizeC?.disconnect();
  let w = $('.board').clientWidth;
  resizeC = new ResizeObserver(() => {
    if ($('.board') && w !== $('.board').clientWidth) {
      w = $('.board').clientWidth;
      arrange();
    }
  });
  resizeC.observe($('.board'));
  document.fonts.ready.then(() => {
    if ($('.board')) arrange();
  });
}
function readyTray() {
  if (!tray.length || tray.some((p) => !file(p) || hidden(p) || file(p).rev !== trayRevs[p]))
    throw Error('部分素材有变化，请移除后重新选择');
  return tray.map(file);
}
const derived = (f) =>
  ['文章', '大纲', '任务记录', '核查', '修订说明', '专题', '草稿', '批注'].includes(f.kind);
function launchTray() {
  const list = readyTray();
  form(
    '从研究夹发起研究',
    `<label>新专题名称<input name="topic" maxlength="45" required autofocus placeholder="本次研究的独立专题"></label>
 <label>研究问题<textarea name="question" required minlength="2" maxlength="600">${e(question)}</textarea></label>
 ${lengthFields()}<div class="line"><label>并行方向<select name="workers">${join([2, 3, 4, 5, 6].map((n) => '<option>' + n + '</option>'))}</select></label><label>运行至<select name="until"><option value="article">完整成文</option><option value="plan">仅规划</option><option value="workers">分向研究</option><option value="merge">综合</option><option value="review">审查与发现</option></select></label></div>
 ${outlineWarning()}${outlineWarning() ? '<label class="line"><input type="checkbox" required>我已核对提纲，确认可以随当前材料提交</label>' : ''}${duplicateWarning(list)}<b>本次提交 · ${list.length} 份素材</b><div class="checks">${join(list.map((f, k) => `<div class="line"><span class="cut" title="${e(sourceName(f))}">${k + 1}. ${e(f.title)}</span><div class="grow"></div><select name="kind${k}" aria-label="分类">${kindOptions(f)}</select></div>`))}</div>
 ${brief ? `<details><summary>包含作者提纲 · ${brief.length} 字</summary><pre>${e(brief)}</pre></details>` : ''}
 <small>只会将上列资料归入新专题，相同内容去重。Orca 会把专题材料、问题和提纲交给 Codex，使用你的模型额度。生成稿和批注仅供参考。</small>`,
    '启动研究',
    async (x) => {
      question = x.question;
      persistTray();
      let id = await api('start', {
        ...x,
        brief,
        selection: list.map((f, k) => ({ path: f.path, rev: f.rev, kind: x['kind' + k] })),
      });
      await sync(false);
      navigate('research', id);
    },
    'runForm',
  );
  bindKinds(list);
}
Object.assign(actions, {
  filterC: (v) => {
    filterC = v;
    home();
    $('.filtersC .selected')?.scrollIntoView({ inline: 'nearest', block: 'nearest' });
  },
  viewC: () => {
    listC = !listC;
    arrange();
  },
  hideTray: () => {
    hiddenTray = true;
    mobileTray = false;
    $('.boxC').classList.add('collapsed');
    $('.boxC').classList.remove('mobileTray');
  },
  showTray: () => {
    hiddenTray = false;
    mobileTray = true;
    $('.boxC').classList.remove('collapsed');
    $('.boxC').classList.add('mobileTray');
  },
  addClip: (id) => {
    if (tray.includes(id)) {
      closeAll();
      actions.remove(id);
      toast('已移出研究夹');
      return;
    }
    if (!file(id)?.size || hidden(id)) throw Error('素材不可用');
    closeAll();
    tray.push(id);
    changedTray();
    refreshBoard();
    toast('已加入研究夹 · ' + tray.length + ' 份');
  },
  importTray: () => {
    let checked = [...modal.querySelectorAll('.checks input')].filter((x) => x.checked);
    if (!checked.length) throw Error('请勾选要加入的素材');
    for (let x of checked) {
      const p = x.dataset.path;
      if (!tray.includes(p)) tray.push(p);
      kinds[p] = modal.querySelector('[name=type' + x.value + ']').value;
    }
    mobileTray = true;
    hiddenTray = false;
    changedTray();
    selected.clear();
    closeAll();
    navigate('home');
    toast('已加入研究夹');
  },
  clearTray: () => {
    if (confirm('清空已选清单、问题和提纲？原文件将保留。')) {
      stashTray();
      outlineOrder = null;
      kinds = {};
      tray = [];
      question = brief = previousBrief = '';
      changedTray();
      refreshBoard();
    }
  },
  remove: (id) => {
    tray = tray.filter((p) => p !== id);
    changedTray();
    refreshBoard();
  },
  moveC: (id) => orderC(id, tray[tray.indexOf(id) - 1]),
  pickMore: () =>
    show(
      '选择素材',
      join(
        clipOrder
          .filter((d) => !tray.includes(d.id))
          .map((d) => b('addClip', d.title, 'plus', 'linkrow', d.id)),
      ) || empty('已加入全部素材'),
    ),
  launchTray,
  build: () => {
    let text =
      brief ||
      readyTray()
        .map((d, j) => '## ' + (j + 1) + '. ' + d.title + '\n\n' + snippet(d) + '\n\n待核实：')
        .join('\n\n');
    form(
      '作者提纲',
      `${outlineWarning()}<div class="line">${b('regen', '按当前材料重排提纲', 'list')}${b('undoOutline', '撤销上次改写', 'rotate-ccw')}</div><small>手写内容自动暂存。保存后会作为写作要求交给 Agent。</small><textarea name="outline" maxlength="6000" rows="13">${e(text)}</textarea>${b('exportOutline', '下载 Markdown', 'download', 'plain')}`,
      '保存提纲',
      async (x) => {
        if (brief !== x.outline.trim()) previousBrief = brief;
        brief = x.outline.trim();
        outlineOrder = [...tray];
        localStorage.removeItem(outlineKey());
        persistTray();
        closeAll();
        trayC();
        toast('已更新研究夹');
      },
      'editor',
    );
    const area = modal.querySelector('textarea');
    area.value = localStorage.getItem(outlineKey()) ?? text;
    area.oninput = () => localStorage.setItem(outlineKey(), area.value);
    area.dataset.before = previousBrief;
  },
  exportOutline: () =>
    download('研究提纲', '# ' + question + '\n\n' + modal.querySelector('textarea').value),
});
