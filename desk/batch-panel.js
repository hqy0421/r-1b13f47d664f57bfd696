import {bytes, grid, labelValue, node} from './dom.js';
import {stateName} from './navigation.js';

function dispositionName(state) {
  if (state === 'approved') return '准予付印';
  if (state === 'error') return '装版失败';
  return '留校';
}

export function showBatch(review, elements) {
  const snapshot = review.snapshot();
  elements.panel.hidden = snapshot.state === 'idle';
  elements.start.disabled = snapshot.state === 'running';
  elements.cancel.disabled = snapshot.state !== 'running';
  elements.download.disabled = snapshot.state !== 'complete' || !snapshot.publishable;
  if (snapshot.state === 'idle') return;
  const running = snapshot.state === 'running';
  const final = snapshot.state === 'complete';
  const message = running
    ? '正在校样 ' + (snapshot.activePage ?? '') + ' · ' + stateName(snapshot.activeState ?? '')
    : final ? (snapshot.publishable ? '整期准予付印' : '整期暂留校') : '整期复查已取消';
  elements.status.replaceChildren(
    node('h3', {text: message}),
    node('div', {className: 'heading-stats'}, [
      labelValue('进度', snapshot.processed + ' / ' + snapshot.total),
      labelValue('批准', snapshot.counts.approved),
      labelValue('留校', snapshot.counts.held + snapshot.counts.error),
      labelValue('真实传输', bytes(snapshot.transferred)),
      labelValue('成品样张', bytes(snapshot.exported))
    ])
  );
  const rows = snapshot.rows;
  elements.rows.replaceChildren(grid(['版面', '首屏', '全版', '付印复查', '传输', '结果'],
    rows, row => [
      row.title, row.firstPass ? '✓' : '×', row.fullPass ? '✓' : '×', row.replayPass ? '✓' : '×',
      bytes(row.fullTransfer ?? row.firstTransfer), dispositionName(row.disposition)
    ]));
  for (const row of rows.filter(item => item.reasons.length)) {
    elements.rows.append(node('div', {className: 'batch-issue'}, [
      node('strong', {text: row.title}),
      node('ul', {}, row.reasons.map(reason => node('li', {text: reason})))
    ]));
  }
}
