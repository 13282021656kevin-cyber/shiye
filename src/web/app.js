'use strict';
const $ = (s) => document.querySelector(s),
  page = $('#page'),
  token = $('meta[name=station]').content;
const esc = (s) =>
  String(s ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const icon = (name, n = 17) =>
  `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.75" aria-hidden="true">${icons[name] || icons['file-text']}</svg>`;
const act = (a, v = '') => `data-act="${a}" data-v="${esc(v)}"`;
const btn = (a, label, ic = '', cl = '', v = '') =>
  `<button type="button" class="${cl}" ${act(a, v)}>${ic ? icon(ic) : ''}${esc(label)}</button>`;
const ib = (a, label, ic, v = '', cl = '') =>
  `<button type="button" class="ic ${cl}" title="${esc(label)}" aria-label="${esc(label)}" ${act(a, v)}>${icon(ic)}</button>`;
const join = (arr) => arr.join(''),
  count = (n) => String(n).padStart(2, '0');
const short = (s, n = 28) => (s.length > n ? s.slice(0, n) + '…' : s);
function stamp(t, full = false) {
  const d = new Date(t);
  return (
    (full ? d.getFullYear() + ' / ' : '') +
    count(d.getMonth() + 1) +
    ' / ' +
    count(d.getDate()) +
    '　' +
    count(d.getHours()) +
    ':' +
    count(d.getMinutes())
  );
}
const empty = (s) => `<div class="empty">${esc(s)}</div>`;
const file = (p) => D.files.find((f) => f.path === p);
const favorite = (p) => D.pref.favorites.includes(p),
  hidden = (p) => D.pref.hidden.includes(p);
const files = () => D.files.filter((f) => !hidden(f.path));
const pairs = () =>
  D.digest.pairs.filter(
    (p) =>
      !D.pref.dismissed.includes(p.id) && [p.left, p.right].every((x) => file(x) && !hidden(x)),
  );
const topics = () =>
  [...D.topics].sort(
    (a, b) =>
      files().find((f) => f.topic === b.name)?.modified -
      files().find((f) => f.topic === a.name)?.modified,
  );
const getrun = (id) => D.runs.find((r) => r.id === id);
const nav = {
  room: ['书房', 'book-open'],
  home: ['素材桌', 'panels-top-left'],
  library: ['知识库', 'library-big'],
  research: ['调度室', 'workflow'],
  graph: ['知识图谱', 'waypoints'],
  discover: ['发现', 'compass'],
};
const status = {
  running: '运行中',
  done: '已完成',
  stopped: '已停止',
  failed: '需处理',
  pending: '待启动',
};
let D,
  view = 'home',
  topic = '',
  category = '',
  selected = new Set(),
  runId = '',
  agentId = '',
  connected = false,
  toastTimer,
  graphStop,
  modal,
  docHistory = [],
  searchId = 0;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.showPopover();
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.hidePopover(), 3600);
}
async function api(name, data = {}) {
  const r = await fetch('/api/' + name, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Station': token },
    body: JSON.stringify(data),
  });
  if (r.status === 403) throw Error('服务已重启，请刷新页面后再试');
  const x = await r.json();
  if (!r.ok) throw Error(x.error || '请求失败');
  return x.data;
}
async function sync(paint = true) {
  D = await api('state');
  if (paint) render();
}
function navigate(target, value = '') {
  closeAll();
  document.body.classList.remove('expand');
  let hash = '#' + target + (value ? '/' + encodeURIComponent(value) : '');
  if (location.hash === hash) route();
  else location.hash = hash;
}
function route() {
  if (!D) return;
  rememberEdits();

  let [v, t] = location.hash.slice(1).split('/');
  view = Object.hasOwn(nav, v) ? v : 'home';
  const key = decodeURIComponent(t || '');
  topic = view === 'library' ? key : '';
  runId = view === 'research' ? key : '';
  if (view === 'research' && !runId) runId = D.active || D.runs[0]?.id || '';
  roomPath = view === 'room' ? key : '';
  playing = false;
  replay = null;
  agentId = '';
  inspect = 'out';
  wide = false;
  zoom = 1;
  category = '';
  selected.clear();
  closeAll();
  $('#scroll').scrollTop = 0;
  render();
}
const ficon = (f) =>
  ({
    文章: 'book-open',
    专题: 'book-marked',
    大纲: 'list',
    个人思考: 'sticky-note',
    原始资料: 'files',
    核查: 'clipboard-list',
    收件箱: 'inbox',
    任务记录: 'flask-conical',
  })[f.kind] || 'file-text';
function docs(list, select = false) {
  return `<div class="table">${
    join(
      list.map(
        (
          f,
        ) => `<div class="tr">${select && f.editable ? `<input aria-label="选择 ${esc(f.stem)}" type="checkbox" data-pick="${esc(f.path)}" ${selected.has(f.path) ? 'checked' : ''}>` : ''}
 <button class="docname" title="${esc(f.path)}" ${act('doc', f.path)}>${icon(ficon(f), 17)}<span class="cut">${esc(f.title)}</span></button><span class="kind">${esc(f.kind)}${f.stem.match(/-v\d+$/)?.[0].replace('-', ' ') || ''}</span><span class="belong cut">${esc(f.library || f.topic || '—')}</span><time>${stamp(f.modified)}</time>${ib('star', favorite(f.path) ? '取消收藏' : '收藏', 'star', f.path, favorite(f.path) ? 'starred' : 'dim')}</div>`,
      ),
    ) || empty('这里暂时没有文档')
  }</div>`;
}
function library() {
  let list = topic
    ? files().filter((f) => f.topic === topic)
    : files().filter(
        (f) => !libraryId || (libraryId === 'local' ? !f.external : f.external === libraryId),
      );
  let cats = ['全部', '收件箱', '资料', '成果', '任务记录', '收藏', '已归档'];
  let shown =
    category === '已归档'
      ? D.files.filter((f) => hidden(f.path) && (!topic || f.topic === topic))
      : list.filter(
          (f) =>
            !category ||
            category === '全部' ||
            category === f.kind ||
            (category === '收藏' && favorite(f.path)) ||
            (category === '资料' &&
              ['原始资料', '个人思考', '论文解读', '外库'].includes(f.kind)) ||
            (category === '成果' && ['大纲', '文章', '专题', '核查', '修订说明'].includes(f.kind)),
        );
  page.innerHTML = `<div class="headline"><h1>${esc(topic || '知识库')}</h1><span>${shown.length} 份文档</span><div class="grow"></div>${btn('ingest', selected.size ? '归入专题 (' + selected.size + ')' : topic ? '添加资料' : '新建专题', 'folder-plus', '', topic)}</div>
 ${libraryBar()}<div class="tabs">${join(cats.map((c) => btn('cat', c, '', (category || '全部') === c ? 'active' : '', c)))}</div>
 <div class="line controls"><select id="topicFilter"><option value="">全部专题</option>${options(topic)}</select><input type="search" id="nameFilter" placeholder="筛选标题或路径"><div class="grow"></div>${btn('search', '全文搜索', 'search', 'plain')}</div>
 <div id="libList">${docs(shown, true)}</div>`;
  $('#topicFilter').onchange = (e) => navigate('library', e.target.value);
  $('#nameFilter').oninput = (e) =>
    ($('#libList').innerHTML = docs(
      shown.filter((f) => matches4(f, e.target.value)),
      true,
    ));
}
function runTable(list) {
  return `<div class="table jobs">${join(list.map((r) => `<button class="tr" ${act('research', r.id)}><span class="jobtitle cut">${esc(r.question)}</span><span class="cut belong">${esc(r.topic)}</span><span class="badge ${r.status}">${status[r.status]}</span><time>${r.agents.filter((a) => a.status === 'done').length} / ${r.workers + 5} 完成</time>${icon('chevron-right', 15)}</button>`)) || empty('点击「发起研究」，让 Orca 调度第一组任务')}</div>`;
}
const phases = ['plan', 'workers', 'merge', 'review', 'article'];
