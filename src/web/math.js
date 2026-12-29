// markdown-it plugin: $…$ and $$…$$ become KaTeX MathML. MathML needs no fonts or stylesheet.
function texMath(md) {
  const tex = (src, displayMode) =>
    katex.renderToString(src, { displayMode, output: 'mathml', throwOnError: false });
  const space = (c) => c === undefined || /\s/.test(c);

  md.inline.ruler.after('escape', 'math_inline', (state, silent) => {
    const s = state.src,
      start = state.pos;
    if (s[start] !== '$') return false;
    const display = s[start + 1] === '$',
      mark = display ? '$$' : '$',
      from = start + mark.length;
    if (!display && space(s[from])) return false;
    let end = s.indexOf(mark, from);
    while (end > 0 && s[end - 1] === '\\') end = s.indexOf(mark, end + 1);
    if (end <= from) return false;
    if (!display && (space(s[end - 1]) || /\d/.test(s[end + 1] || ''))) return false;
    if (!silent) {
      const t = state.push('math_inline', 'math', 0);
      t.content = s.slice(from, end);
      t.meta = { display };
    }
    state.pos = end + mark.length;
    return true;
  });

  md.block.ruler.before(
    'fence',
    'math_block',
    (state, startLine, endLine, silent) => {
      const line = (n) => state.src.slice(state.bMarks[n] + state.tShift[n], state.eMarks[n]);
      const first = line(startLine);
      if (!first.startsWith('$$') || state.sCount[startLine] - state.blkIndent >= 4) return false;
      let body,
        last = startLine;
      if (first.length > 4 && first.trimEnd().endsWith('$$')) body = first.trimEnd().slice(2, -2);
      else {
        const rows = [first.slice(2)];
        while (++last < endLine) {
          const row = line(last).trimEnd();
          if (row.endsWith('$$')) {
            rows.push(row.slice(0, -2));
            break;
          }
          rows.push(row);
        }
        if (last >= endLine) return false;
        body = rows.join('\n');
      }
      if (!silent) {
        const t = state.push('math_display', 'math', 0);
        t.block = true;
        t.content = body.trim();
        t.map = [startLine, last + 1];
      }
      state.line = last + 1;
      return true;
    },
    { alt: ['paragraph', 'reference', 'blockquote', 'list'] },
  );

  md.renderer.rules.math_inline = (tokens, i) => tex(tokens[i].content, tokens[i].meta.display);
  md.renderer.rules.math_display = (tokens, i) =>
    `<div class="math">${tex(tokens[i].content, true)}</div>`;
}
if (typeof module === 'object') module.exports = texMath;
