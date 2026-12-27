function diagram(steps) {
  const height = Math.max(410, Math.max(...steps.map((s) => s.n)) * 133 + 16);
  const pos = (s) => [20 + 196 * s.k, height / 2 + (s.j - (s.n - 1) / 2) * 133];
  let lines = '',
    blocks = '';
  for (const s of steps) {
    let [x, y] = pos(s);
    const nm = s.id === 'discovery' ? 'lightbulb' : glyphs[s.k];
    if (s.k)
      for (let prev of steps.filter((p) => p.k === s.k - 1)) {
        let [a, t] = pos(prev);
        lines += `<path d="M${a + 154} ${t} C${a + 181} ${t} ${x - 27} ${y} ${x} ${y}" class="wire" data-link="${s.id}"/>`;
      }
    let paths = '';
    for (let j = 0; j < 32; j++)
      paths += `<rect x="${14 + 4 * j}" y="88" width="2.4" height="7" rx=".4"/>`;
    blocks += `<g transform="translate(${x} ${y - 56})" class="unit" data-unit="${s.id}" tabindex="0" role="button" aria-label="${esc(s.title)}" ${act('unit', s.id)}>
  <title>${esc(s.title)}</title><rect width="154" height="111" rx="10" class="block"/>
  <g transform="translate(13 12)" class="glyph">${i(nm, 20)}</g>
  <text class="num" x="141" y="26" text-anchor="end">0${s.k + 1}${s.n > 1 ? '.' + (s.j + 1) : ''}</text>
  <text class="ntitle" x="13" y="54">${esc(short(s.title, 9))}</text>
  <text class="stat" x="13" y="78"></text><text class="secs" x="141" y="78" text-anchor="end"></text>
  <g fill="#404455">${paths}</g><g class="lit">${paths}</g>
  ${s.k ? '<circle cx="0" cy="56" r="3.5" />' : ''}${s.k < 4 ? '<circle cx="154" cy="56" r="3.5" />' : ''}</g>`;
  }
  return `<svg viewBox="0 0 980 ${height}" id="wires" aria-label="研究任务依赖图">${lines}${blocks}</svg>`;
}
