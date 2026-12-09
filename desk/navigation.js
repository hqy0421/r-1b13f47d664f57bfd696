import {action, bytes, detail, empty, grid, labelValue, node} from './dom.js';

export function showCatalog(index, pages, units, current, navigate) {
  pages.replaceChildren();
  units.replaceChildren();
  for (const page of index.pages) {
    const button = action(page.title, () => navigate(page.id), {
      active: page.id === current,
      title: page.description
    });
    button.className = 'page-link' + (page.id === current ? ' selected' : '');
    button.append(node('small', {text: bytes(page.firstBytes) + ' / ' + bytes(page.totalBytes)}));
    button.append(node('small', {text: page.width + ' × ' + page.height + ' · ' + page.unitCount + ' 单元'}));
    pages.append(button);
  }
  const owners = new Map();
  for (const unit of index.units) {
    const items = owners.get(unit.owner) ?? [];
    items.push(unit);
    owners.set(unit.owner, items);
  }
  for (const [owner, list] of owners.entries()) {
    const panel = node('div', {className: 'unit-list'});
    for (const unit of list) {
      const uses = node('ul');
      for (const item of unit.uses) {
        const page = index.pages.find(row => row.id === item.page);
        uses.append(node('li', {}, [
          action(page.title, () => navigate(page.id)),
          node('span', {className: 'muted', text: item.phase === 'first' ? '首屏' : '延后'})
        ]));
      }
      if (!unit.uses.length) uses.append(node('li', {text: '未用于本期版面'}));
      panel.append(detail(unit.label, node('div', {}, [
        node('p', {className: 'mono', text: unit.file}),
        uses
      ])));
    }
    units.append(detail(owner + ' · ' + list.length, panel));
  }
}

export function showHistory(host, desk, selected, select) {
  const records = desk.records();
  if (!records.length) {
    host.replaceChildren(empty('尚无校样记录'));
    return;
  }
  host.replaceChildren(grid(['版面', '结果', '时长'], records, row => [
    action(row.title + ' #' + row.serial, () => select(row.serial), {
      active: selected === row.serial
    }),
    stateName(row.state),
    Math.round(row.duration) + ' ms'
  ]));
}

export function stateName(state) {
  return ({
    opening: '读取版面',
    'loading-first': '装入首屏包',
    'first-ready': '首屏放行',
    'loading-full': '装入延后包',
    approved: '完整放行',
    held: '留校',
    error: '装版失败',
    printing: '生成样张',
    printed: '样张已生成',
    replaying: '复查样张',
    replayed: '复查一致',
    'primary-failed': '主包下载失败',
    'fallback-adopted': '已采用备用版'
  })[state] || state;
}

export function showHeading(host, session) {
  if (!session) {
    host.replaceChildren(empty('选择一张版面开始校样'));
    return;
  }
  const page = session.link;
  host.replaceChildren(
    node('div', {}, [
      node('p', {className: 'eyebrow', text: '校样 #' + session.serial}),
      node('h1', {text: page.title}),
      node('p', {className: 'muted', text: page.description})
    ]),
    node('div', {className: 'heading-stats'}, [
      labelValue('首屏预算', bytes(page.firstBytes)),
      labelValue('整页样式', bytes(page.totalBytes)),
      labelValue('画框', page.width + ' × ' + page.height)
    ])
  );
}
