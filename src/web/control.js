const glyphs = ['workflow', 'flask-conical', 'git-merge', 'scan-eye', 'pen-line'];
const phaseLabels = ['规划', '并行研究', '综合', '审查与发现', '成文'];
const mm = (t) => pad(Math.floor(t / 60)) + ':' + pad(Math.floor(t % 60));
let zoom = 1,
  wide = false,
  playing = false,
  speed = 4,
  seconds = 0,
  prevPhase = '';
function nodes(r) {
  let agents = [...r.agents];
  if (agents.length === 1) {
    for (let j = 1; j <= r.workers; j++)
      agents.push({ id: 'w' + j, title: '研究方向 ' + j, phase: 'workers', status: 'pending' });
    for (let [id, title, phase] of [
      ['synthesis', '研究综合', 'merge'],
      ['review', '交叉审查', 'review'],
      ['discovery', '知识发现', 'review'],
      ['article', '专题成文', 'article'],
    ])
      agents.push({ id, title, phase, status: 'pending' });
  }
  let elapsed = 0,
    steps = [];
  for (let [k, p] of phases.entries()) {
    let group = agents.filter((a) => a.phase === p);
    let base = Math.min(...group.filter((a) => a.started).map((a) => a.started));
    const list = group.map((a, j) => {
      let dur =
        a.status === 'running' ? Math.max(0, Date.now() / 1000 - a.started) : a.seconds || 0;
      // Pause and retry gaps are omitted. The longest parallel direction sets the stage duration.
      let start = elapsed + (a.started && a.started - base < 3 ? a.started - base : 0);
      return { ...a, k, j, n: group.length, dur, start, end: start + dur };
    });
    steps.push(...list);
    elapsed = Math.max(elapsed, ...list.map((a) => a.end));
  }
  seconds = elapsed;
  return steps;
}
const statusClass = (s) =>
  ({ running: 'live', done: 'done', stopped: 'halted', failed: 'halted' })[s] || 'wait';
function research() {
  const r = getrun(runId);
  if (!r) {
    stage.innerHTML = `<div class="noTask"><h2>还没有研究记录</h2>${b('home', '选择素材', 'folder-open')}${b('newrun', '研究已有专题', 'play')}</div>`;
    return;
  }
  const steps = nodes(r),
    finished = r.status === 'done',
    active = D.active === r.id,
    live = r.status === 'running' || active;
  const next = steps.find((s) => s.status !== 'done'),
    doc = r.docs.find((x) => x.kind === '文章'),
    newer = latestFor(r.topic);
  const old = $('#deck'),
    schema = [
      r.id,
      r.status,
      r.agents.length,
      active,
      D.active,
      wide,
      r.docs.length,
      newer?.path,
    ].join('-');
  if (!old || old.dataset.schema !== schema) {
    stage.innerHTML = `<div id="deck" class="${wide ? 'wide' : ''}" data-schema="${esc(schema)}">
  <header class="row"><button class="project" ${act('chooseRun')}>${i('history')}${e(r.topic)}${i('chevron-down', 15)}</button>
  <small>${e(r.created)}</small><div class="grow"></div><span class="batchState">${r.status === 'pending' && r.agents.some((a) => a.status === 'done') ? '等待继续' : status[r.status]}</span>
  ${live ? b('stop', '停止整组', 'square', 'stopBtn') : ''}
  ${!finished && !D.active ? (next && next.phase !== 'article' ? b('resume', '运行下一阶段', 'play', '', next.phase) : '') + b('resume', '继续至成文', 'play', 'runButton', 'article') : ''}
  ${!finished && !D.active ? b('revisePlan', '调整提纲', 'list', '', r.id) : ''}${finished && newer && newer.path !== doc?.path ? b('room', '最新修订', 'book-open', '', newer.path) : ''}${finished ? b('replay', '回放', 'play', '') + b('room', newer && newer.path !== doc?.path ? '本轮原稿' : '进入书房', 'book-open', 'runButton', doc?.path || '') : ''}
  ${tool('newrun', 'plus', '研究已有专题', r.topic)}</header>
  <div class="deckgrid"><div class="monitor"><div class="graph"><div class="row graphcap"><small>${r.workers} 个研究方向 · ${r.target || 700} 字</small><span id="progress"></span><div class="grow"></div>${tool('wide', wide ? 'shrink' : 'expand', '切换全宽画布')}</div>
  <h1>${e(r.question)}</h1><div class="wiring">${diagram(steps)}</div>
  <div class="row graphfoot"><span><i></i>完成</span><span><i></i>执行中</span><span><i></i>等待</span><div class="grow"></div>${b('autoFollow', '跟随进度', 'activity')}${tool('zoom', 'minus', '缩小', -1)}${b('zoom', '100%', '', 'zoom', 0)}${tool('zoom', 'plus', '放大', 1)}</div></div>
  <div class="timeline"><div class="row tracksLabel">${i('chart-gantt')}<b>执行时间线</b><small>按阶段累计 · 不含等待</small><div class="grow"></div><span id="elapsed"></span>${finished ? b('speed', speed + '×', '', 'speed') : ''}</div>
  <div class="trackgrid"><div class="ys">${join(phaseLabels.map((t) => '<div>' + t + '</div>'))}</div>
  <div class="tracks"><div class="ruler"></div>${join(phases.map((p, k) => `<div class="channel">${join(steps.filter((s) => s.phase === p).map((s) => `<button ${act('unit', s.id)} data-track="${s.id}" style="top:${(s.j / s.n) * 100}%;height:calc(${100 / s.n}% - 2px)"></button>`))}</div>`))}
  <div id="needle"></div>${finished ? '<input type="range" id="scrub" min="0" step=".05" aria-label="回放进度">' : ''}</div></div></div></div>
  <div id="inspector"></div></div></div>`;
    $('#deck').dataset.schema = schema;
    if (finished)
      $('#scrub').oninput = (ev) => {
        playing = false;
        replay = +ev.target.value;
        agentId = '';
        paintB();
      };
    $('.wiring').onkeydown = (ev) => {
      if (ev.key === 'Enter' && ev.target.dataset.unit) actions.unit(ev.target.dataset.unit);
    };
    scaleB();
  }
  paintB(true);
}
function scaleB() {
  $('#wires').style.minWidth = (innerWidth < 900 ? 685 : 620) * zoom + 'px';
  $('#wires').style.width = zoom * 100 + '%';
  $('.zoom').textContent = Math.round(zoom * 100) + '%';
}
function paintB(force = false) {
  const r = getrun(runId);
  if (view !== 'research' || !r || !$('#deck')) return;
  const steps = nodes(r),
    past = r.status === 'done' && replay != null,
    frame = past ? Math.min(seconds, replay) : seconds,
    total = Math.max(1, seconds);
  let countDone = 0;
  for (const s of steps) {
    const st = past
      ? frame >= s.end
        ? 'done'
        : frame > s.start
          ? 'running'
          : 'pending'
      : s.status;
    s.shown = st;
    const cl = statusClass(st),
      el = $('[data-unit="' + s.id + '"]'),
      bar = $('[data-track="' + s.id + '"]');
    if (st === 'done') countDone++;
    el.setAttribute('class', 'unit ' + cl);
    el.querySelector('.stat').textContent = status[st];
    el.querySelector('.secs').textContent =
      st === 'pending'
        ? '—'
        : (past ? Math.min(s.dur, Math.max(0, frame - s.start)) : s.dur).toFixed(1) + 's';
    const frac =
      st === 'done' ? 1 : past ? Math.min(1, Math.max(0, (frame - s.start) / (s.dur || 1))) : 0;
    el.querySelector('.lit').style.clipPath =
      'inset(0 ' + (128 - Math.round(frac * 32) * 4) + 'px 0 0) fill-box';
    bar.title = s.title + ' · ' + s.dur.toFixed(1) + ' s';
    bar.className = cl;
    bar.style.left = (s.start / total) * 100 + '%';
    bar.style.width = (s.dur / total) * 100 + '%';
    $$('[data-link="' + s.id + '"]').forEach((l) => l.setAttribute('class', 'wire ' + cl));
  }
  const current =
    steps.find((s) => s.id === agentId) ||
    steps.find((s) => s.shown === 'running') ||
    steps.find((s) => ['stopped', 'failed'].includes(s.shown)) ||
    steps.filter((s) => s.shown === 'done').at(-1) ||
    steps[0];
  $('[data-unit="' + current.id + '"]').classList.add('chosen');
  $('#progress').textContent = countDone + ' / ' + steps.length + ' 已完成';
  $('#elapsed').textContent = mm(frame) + (past ? ' / ' + mm(seconds) : '');
  $('#needle').style.left = Math.min(100, (frame / total) * 100) + '%';
  $('.ruler').innerHTML = join(
    Array.from({ length: 6 }, (_, j) => '<span>' + mm((j * total) / 5) + '</span>'),
  );
  if ($('#scrub')) {
    $('#scrub').max = seconds;
    $('#scrub').value = frame;
    $('[data-act=replay]').innerHTML =
      i(playing ? 'pause' : 'play', 15) + (playing ? '暂停' : '回放');
  }
  const s = current,
    box = $('#inspector');
  const key = [r.id, s.id, s.shown, inspect, past].join('-');
  if (!force && box.dataset.key === key) return;
  let prev = box.querySelector('.insBody'),
    y = prev?.scrollTop || 0,
    tail = prev && prev.scrollHeight - y - prev.clientHeight < 40;
  const keep = box.dataset.key === key;
  box.dataset.key = key;
  const canRun =
    !D.active &&
    r.status !== 'running' &&
    s.status !== 'done' &&
    s.phase === steps.find((x) => x.status !== 'done')?.phase;
  const inputs = steps.filter((x) => x.k === s.k - 1);
  let output = s.body || '';
  if (s.id === 'article')
    output = output.split('\n---正文---\n').at(-1).split('\n---修订说明---\n')[0];
  const pane =
    inspect === 'in'
      ? `<div class="inputs"><small>任务说明</small><p>${e(s.mission || s.title)}</p>${r.brief ? '<details><summary>作者提纲</summary><pre>' + e(r.brief) + '</pre></details>' : ''}
 <small>上一阶段</small>${join(inputs.map((a) => b('unit', a.title, 'git-merge', 'entry', a.id))) || '从原始资料开始'}
 <small>本轮快照</small>${join((r.sourcePaths || []).map((p) => b('doc', file(p)?.title || p, 'file-text', 'entry', p)))}</div>`
      : inspect === 'docs'
        ? join(
            r.docs.map((d) =>
              b(
                d.kind === '文章' ? 'room' : 'doc',
                d.kind + ' · ' + (file(d.path)?.title || d.name),
                'book-open',
                'entry',
                d.path,
              ),
            ),
          ) || empty('等待产出')
        : `<div class="row stateB ${statusClass(s.shown)}">${i('activity', 15)}${e(past ? '历史回放 · ' + status[s.shown] : s.progress || status[s.status])}</div>
 ${s.error ? '<p class="warning">' + e(s.error) + '</p>' : ''}
 <div class="copy">${output && s.shown === 'done' ? markdown(output) : s.live ? '<pre>' + e(s.live) + '</pre>' : e(past ? '拖动时间线至该节点完成后查看正文。' : s.mission || '等待任务输出…')}</div>`;
  box.innerHTML = `<div class="row capB">节点详情<div class="grow"></div>${s.status === 'running' ? b('stop', '停止此 Agent', 'square', 'stopBtn', s.id) : canRun ? b('single', '启动此 Agent', 'play', 'runButton', s.id) : s.path ? tool('doc', 'arrow-up-right', '打开任务记录', s.path) : ''}</div>
 <div class="row agentName"><div class="symbol">${i(glyphs[s.k], 22)}</div><div><h2>${e(s.title)}</h2><small>AGENT / ${s.id.toUpperCase()} · 第 ${s.attempt || 0} 次</small></div></div>
 <div class="row tabsB">${join(
   [
     ['out', '输出'],
     ['in', '输入与依赖'],
     ['docs', '成果'],
   ].map(([key, t]) => b('inspect', t, '', inspect === key ? 'on' : '', key)),
 )}</div>
 <div class="insBody">${r.error ? '<p class="warning">' + e(r.error.split('排查后')[0]) + '</p>' : ''}${pane}</div>`;
  let body = box.querySelector('.insBody');
  if (keep) body.scrollTop = tail && s.live ? body.scrollHeight : y;
}
Object.assign(actions, {
  unit: (id) => {
    agentId = id;
    inspect = 'out';
    if (wide) {
      wide = false;
      research();
    } else paintB(true);
    if (innerWidth < 900) $('#inspector').scrollIntoView({ behavior: 'smooth' });
  },
  inspect: (key) => {
    inspect = key;
    paintB(true);
  },
  autoFollow: () => {
    replay = null;
    playing = false;
    agentId = '';
    inspect = 'out';
    paintB(true);
  },
  speed: (_, el) => {
    speed = { 1: 2, 2: 4, 4: 8, 8: 1 }[speed];
    el.textContent = speed + '×';
  },
  replay: () => {
    if (!playing && (replay == null || replay >= seconds)) replay = 0;
    agentId = '';
    playing = !playing;
    paintB(true);
  },
  wide: () => {
    wide = !wide;
    research();
  },
  zoom: (v) => {
    zoom = +v ? Math.min(1.9, Math.max(0.65, zoom + 0.15 * +v)) : 1;
    scaleB();
  },
  chooseRun: () =>
    show(
      '研究记录',
      runTable(D.runs) + b('newrun', '研究已有专题', 'plus', 'primary'),
      'historyModal',
    ),
});
setInterval(() => {
  if (view !== 'research' || !$('#deck')) return;
  if (playing) {
    replay = Math.min(seconds, replay + speed * 0.25);
    if (replay >= seconds) playing = false;
  }
  if (playing || replay != null || D.active === runId || getrun(runId)?.status === 'running')
    paintB();
}, 250);
