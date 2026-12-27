// Explicit aliases live in this browser only. Never change the source graph or expand research.
const aliasKey = 'ks.localLinks.v4';
const readAliases = () => {
  try {
    return JSON.parse(localStorage.getItem(aliasKey) || '{}');
  } catch {
    return {};
  }
};
const linkKey = (f, name) => JSON.stringify([f?.external || 'local', name]);
function targetOf(f, name) {
  const exact = files().filter(
    (g) =>
      g.external === f?.external &&
      (g.stem === name || g.path === name + '.md' || g.origin === name + '.md'),
  );
  return exact.length === 1
    ? exact[0]
    : files().find((g) => g.path === readAliases()[linkKey(f, name)]);
}
function sourceMarkdown(text, f) {
  return md.render(text.replace(/^---\r?\n[^]*?\r?\n---\r?\n/, ''), { source: f });
}
function relatedPanel(key) {
  const [lib, name] = JSON.parse(key);
  show(
    '按需关联 · ' + name,
    `<p class="sub">仅在此浏览器为当前库记录别名。来源文件不会修改，研究范围保持不变。</p>
 <input type="search" aria-label="查找关联目标" id="resolve4" value="${e(name)}"><div id="list4"></div>`,
    'reader',
  );
  const el = $('#resolve4');
  function paint() {
    const list = files()
      .filter((f) => matches4(f, el.value))
      .slice(0, 35);
    $('#list4').innerHTML =
      list
        .map(
          (f, i) =>
            `<div class="entry4"><b>${e(f.title)}</b><small>　${e(f.library || f.topic || '拾页')}</small><p>${e(f.summary)}</p><div class="line">${b('preview4', '预览全文', 'book-open', 'plain', f.path)}${b('attach4', '设为本地关联', 'link-2', '', JSON.stringify([key, f.path]))}</div></div>`,
        )
        .join('') || empty('没有匹配的笔记。可改用中文关键词或清空搜索词。');
  }
  el.oninput = paint;
  paint();
}
Object.assign(actions, {
  seekLink: relatedPanel,
  attach4: (data) => {
    const [key, path] = JSON.parse(data);
    localStorage.setItem(aliasKey, JSON.stringify({ ...readAliases(), [key]: path }));
    actions.gaps();
    toast('已保存本地关联，研究夹未变');
  },
  detach4: (key) => {
    let aliases = readAliases();
    delete aliases[key];
    localStorage.setItem(aliasKey, JSON.stringify(aliases));
    actions.gaps();
  },
  gaps: () => {
    const group = files().filter(
      (f) =>
        ['原始资料', '论文解读', '个人思考', '外库'].includes(f.kind) &&
        (!topic || f.topic === topic) &&
        (!libraryId || (libraryId === 'local' ? !f.external : f.external === libraryId)),
    );
    const missing = new Map();
    for (const f of group) for (const target of gaps(f)) missing.set(linkKey(f, target), f);
    const aliases = Object.entries(readAliases());
    show(
      '来源关联检查',
      `<p>${group.length} 份材料，${new Set([...missing.keys()].map((k) => JSON.parse(k)[1])).size} 个不同目标在所属库缺页。逐库列出，不影响文章引文校验。</p>` +
        [...missing]
          .map(
            ([key, f]) =>
              `<div class="entry4">${b('seekLink', JSON.parse(key)[1], 'search', 'linkrow', key)}<small>${e(f.library || '拾页')}　·　${e(f.title)}</small></div>`,
          )
          .join('') +
        aliases
          .map(
            ([k, p]) =>
              `<div class="entry4">${e(JSON.parse(k)[1])} → ${e(file(p)?.title || '目标暂不可用')} ${b('detach4', '解除关联', 'x', '', k)}</div>`,
          )
          .join('') +
        b('check', '校验文章及版本', 'check'),
    );
  },
});
