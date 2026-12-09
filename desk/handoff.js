import {makeHandoff} from '../evidence/handoff.js';
import {downloadFile} from '../release/proof.js';
import {action, empty, node} from './dom.js';

function summary(record) {
  if (record.replay) return record.replay.pass ? '附有成品复查' : '附有成品差异';
  if (record.full) return record.full.gate.pass ? '含两个已放行阶段' : '附有完整阶段留校原因';
  return record.first.gate.pass ? '含首屏放行记录' : '附有首屏留校原因';
}

export function showHandoff(host, record) {
  if (!record?.first && !record?.full) {
    host.replaceChildren(empty('取得排版采样后可以交接记录'));
    return;
  }
  const metadata = node('p', {className: 'muted', text: record.title + ' · ' + summary(record)});
  const outcome = node('p', {className: 'muted', attrs: {role: 'status'}});
  const button = action('下载校样记录', () => {
    try {
      const {filename, body} = makeHandoff(record);
      downloadFile(filename, body, 'application/json;charset=utf-8');
      outcome.textContent = '已生成 ' + filename;
    } catch (error) {
      outcome.textContent = error.message;
    }
  });
  host.replaceChildren(metadata, button, outcome);
}
