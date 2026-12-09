export function node(tag, options = {}, children = []) {
  const element = document.createElement(tag);
  if (options.className) element.className = options.className;
  if (options.text !== undefined) element.textContent = String(options.text);
  if (options.title) element.title = options.title;
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      element.setAttribute(key, String(value));
    }
  }
  for (const child of children) {
    element.append(typeof child === 'string' ? document.createTextNode(child) : child);
  }
  return element;
}

export function action(label, callback, {disabled = false, title = '', active = false} = {}) {
  const button = node('button', {text: label, title, attrs: {type: 'button'}});
  button.disabled = disabled;
  if (active) button.setAttribute('aria-pressed', 'true');
  button.addEventListener('click', callback);
  return button;
}

export function empty(message) {
  return node('p', {className: 'muted', text: message});
}

export function detail(title, content, open = false) {
  const panel = node('details', {}, [
    node('summary', {text: title}),
    content
  ]);
  panel.open = open;
  return panel;
}

export function labelValue(label, value, mode = '') {
  return node('div', {className: 'label-value ' + mode}, [
    node('span', {text: label}),
    node('strong', {text: value})
  ]);
}

export function bytes(count) {
  if (!Number.isFinite(count)) return '—';
  if (count < 1024) return count + ' B';
  return (count / 1024).toFixed(1) + ' KiB';
}

export function millis(value) {
  return Number.isFinite(value) ? value.toFixed(1) + ' ms' : '—';
}

export function grid(columns, records, render, {emptyText = '没有记录'} = {}) {
  if (!records.length) return empty(emptyText);
  const table = node('table');
  const header = node('thead');
  const body = node('tbody');
  header.append(node('tr', {}, columns.map(label => node('th', {text: label}))));
  for (const item of records) {
    const row = node('tr');
    for (const value of render(item)) {
      const cell = node('td');
      if (value instanceof Node) cell.append(value);
      else cell.textContent = value == null ? '—' : String(value);
      row.append(cell);
    }
    body.append(row);
  }
  table.append(header, body);
  return node('div', {className: 'table-wrap'}, [table]);
}

export function markStatus(status) {
  const labels = {
    match: '符合',
    different: '不同',
    missing: '缺失',
    ambiguous: '多重',
    pending: '待装',
    active: '生效',
    unavailable: '不可用',
    loaded: '已到达',
    failed: '失败'
  };
  const good = ['match', 'active', 'loaded'].includes(status);
  return node('span', {className: 'pill ' + (good ? 'good' : 'neutral'), text: labels[status] || status});
}
