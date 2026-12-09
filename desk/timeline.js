import {addedPhaseCost, checkpointTimeline} from '../evidence/phase-cost.js';
import {bytes, detail, grid, labelValue, millis, node} from './dom.js';

const labels = {
  stylesheet: '装载回执',
  resource: '资源计时',
  paint: '画框绘制',
  checkpoint: '排版采样'
};

function drawBar(row) {
  const bar = node('span', {className: 'timeline-fill ' + row.kind});
  bar.style.left = row.position * 100 + '%';
  bar.style.width = row.fraction * 100 + '%';
  return node('div', {className: 'timeline-item'}, [
    node('div', {className: 'timeline-caption'}, [
      node('span', {text: labels[row.kind] + ' · ' + row.description}),
      node('small', {text: millis(row.start) + ' → ' + millis(row.end)})
    ]),
    node('div', {className: 'timeline-track', attrs: {'aria-hidden': 'true'}}, [bar])
  ]);
}

export function drawTimeline(sample) {
  const {start, end, bars} = checkpointTimeline(sample);
  const captions = node('div', {className: 'timeline-caption'}, [
    node('span', {text: millis(start)}),
    node('span', {text: millis(end)})
  ]);
  const content = node('div', {className: 'timeline'}, [
    captions,
    ...bars.map(drawBar)
  ]);
  return detail('装版瀑布图（画框时钟）', content);
}

export function drawAddedCost(first, full) {
  const cost = addedPhaseCost(first, full);
  const summary = node('div', {}, [
    labelValue('新增样式请求', cost.rows.length),
    labelValue('新增传输', bytes(cost.transfer)),
    labelValue('新增响应体', bytes(cost.body)),
    labelValue('两次采样间隔（含等待）', millis(cost.checkpoints)),
    grid(['分包', '耗时', '传输', '缓存迹象'], cost.rows, request => [
      request.packet,
      millis(request.duration),
      bytes(request.transfer),
      request.cached ? '有' : '—'
    ])
  ]);
  return detail('延后阶段新增成本', summary);
}
