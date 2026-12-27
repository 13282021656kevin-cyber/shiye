function arrange() {
  let list = clipOrder.filter(
    (d) =>
      (filterC === '全部' || d.type === filterC || d.t === filterC) &&
      (!scopeC || d.topic === scopeC) &&
      matches4(d, queryC),
  );
  $('#totalC').textContent = list.length;
  const container = $('.board');
  container.className = 'board' + (listC ? ' rowsC' : '');
  container.innerHTML = join(list.map(tile)) || '<p class="nothing">未找到匹配的素材。</p>';
  if (!listC) {
    const count = Math.max(1, Math.min(4, Math.floor((container.clientWidth + 19) / 258)));
    const heights = Array(count).fill(0),
      gap = 18;
    container.style.gridTemplateColumns = 'repeat(' + count + ',minmax(0,1fr))';
    container.querySelectorAll('.tile').forEach((item) => {
      let idx = heights.indexOf(Math.min(...heights));
      item.style.gridColumn = idx + 1;
      item.style.gridRowStart = heights[idx] + 1;
      const h = Math.ceil(item.offsetHeight);
      item.style.gridRowEnd = 'span ' + h;
      heights[idx] += h + gap;
    });
  } else container.style.gridTemplateColumns = '';
}
function orderC(id, before) {
  if (!file(id) || id === before) return;
  tray = tray.filter((x) => x !== id);
  let pos = tray.indexOf(before);
  tray.splice(pos < 0 ? tray.length : pos, 0, id);
  changedTray();
  trayC();
  arrange();
}
stage.addEventListener('dragstart', (ev) => {
  if (view !== 'home') return;
  let t = ev.target.closest('[data-clip],[data-picked]');
  if (t) {
    dragId = t.dataset.clip || t.dataset.picked;
    ev.dataTransfer.setData('text/plain', dragId);
    $('.tray').classList.add('dragging');
  }
});
stage.addEventListener('dragover', (ev) => {
  if (!dragId || !ev.target.closest('.tray')) return;
  ev.preventDefault();
  $$('.beforeC').forEach((t) => t.classList.remove('beforeC'));
  ev.target.closest('.itemC')?.classList.add('beforeC');
});
stage.addEventListener('drop', (ev) => {
  if (!dragId || !ev.target.closest('.tray')) return;
  ev.preventDefault();
  orderC(dragId, ev.target.closest('.itemC')?.dataset.picked);
  dragId = '';
  $('.tray').classList.remove('dragging');
});
document.addEventListener('dragend', () => {
  dragId = '';
  $('.tray')?.classList.remove('dragging');
  $$('.beforeC').forEach((t) => t.classList.remove('beforeC'));
});
