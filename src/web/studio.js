const stage = $('#stage'),
  $$ = (s) => [...document.querySelectorAll(s)],
  i = icon,
  b = btn,
  e = esc,
  pad = count;
const tool = (a, ic, n, v = '', cl = '') => ib(a, n, ic, v, 'icon ' + cl);
let roomPath = '',
  resizeC,
  replay = null,
  inspect = 'out';
const modes = { home: 'c', room: 'a', research: 'b' };
const mark = `<svg viewBox="0 0 36 36" width="32" height="32">${join(Array.from({ length: 6 }, (_, k) => `<rect x="15" y="1" width="6" height="34" transform="rotate(${k * 30} 18 18)" fill="#f15a2c"/>`))}</svg>`;
let headerSignature = '';
function sidebar() {
  const sig = [view, discoverCount(), D.active, D.health.orca, connected].join('|');
  if (headerSignature === sig) return;
  headerSignature = sig;
  const ok = connected && D.health.orca;
  $('#navBar').innerHTML =
    `<button class="wordmark" ${act('home')}>${mark}<b>拾页</b><small class="vmark">V4</small></button><div class="navtabs">${join(['home', 'research', 'room', 'library', 'graph', 'discover'].map((k) => b(k, k === 'discover' && discoverCount() ? '发现 · ' + discoverCount() : nav[k][0], nav[k][1], view === k ? 'on' : '')))}</div>
 <div class="grow"></div><button class="orcalink" ${act(D.active ? 'research' : 'settings', D.active)} title="${D.active ? '查看运行中的研究' : '偏好设置'}"><span class="led ${ok ? '' : 'off'}"></span>${!connected ? '重连中' : D.active ? '研究中' : ok ? 'Orca 已连接' : 'Orca 未连接'}</button>
 ${tool('search', 'search', '全文与语义搜索 · Ctrl K')}${tool('refresh', 'refresh-cw', '刷新本机笔记')}${tool('settings', 'settings', '偏好设置')}`;
}
function render() {
  if (!D) return;
  resizeC?.disconnect();
  graphStop?.();
  graphStop = null;
  sidebar();
  document.title = nav[view][0] + ' · 拾页 KnowledgeStation';
  const current = modes[view];
  stage.hidden = !current;
  $('main').hidden = !!current;
  stage.className = current || '';
  if (current) {
    page.innerHTML = '';
    if (view === 'home') home();
    if (view === 'room')
      room().catch((error) => {
        if (view === 'room') stage.innerHTML = empty(error.message);
      });
    if (view === 'research') research();
  } else {
    stage.replaceChildren();
    $('#bar').innerHTML =
      `${nav[view][0]}<div class="grow"></div>${b('note', '随手记', 'square-pen', 'plain')}${b('upload', '导入资料', 'upload')}${b('newrun', '研究已有专题', 'play', 'primary', topic)}`;
    ({ library, discover, graph })[view]();
  }
}
function download(name, body) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/markdown;charset=utf-8' }));
  a.download = name + '.md';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
}
document.addEventListener('keydown', (ev) => {
  if (modal || ev.isComposing || ev.target.matches('input,textarea,select')) return;
  if (view === 'home' && ev.key === '/') {
    ev.preventDefault();
    $('.searchC input')?.focus();
  }
  if (ev.key === 'Escape') {
    if (view === 'home' && mobileTray) actions.hideTray();
    if (view === 'room' && $('#margin.opened')) actions.closeMargin();
    else if (view === 'room' && focusA) actions.focus();
  }
});
