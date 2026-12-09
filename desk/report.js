import {inspectProperty} from '../evidence/checkpoint.js';
import {ownerAccounts, packetAccounts, requestIntervals} from '../evidence/attribution.js';
import {compareMarkers} from '../evidence/markers.js';
import {drawAddedCost, drawTimeline} from './timeline.js';
import {action, bytes, detail, empty, grid, labelValue, markStatus, millis, node} from './dom.js';

function showGate(stage) {
  const gate = stage.gate;
  const message = gate.pass ? '样式与版面约定相符' : '需要编辑复核';
  const body = node('div', {className: gate.pass ? 'gate passed' : 'gate held'}, [
    node('strong', {text: message}),
    node('small', {text: gate.packetIds.join(' → ')})
  ]);
  if (gate.problems.length) {
    body.append(node('ul', {}, gate.problems.map(issue =>
      node('li', {text: issue.message, title: issue.kind}))));
  }
  return body;
}

function showMarker(sample, row) {
  const context = inspectProperty(sample, row.marker, row.property);
  const lines = [
    labelValue('观察', row.actual ?? '无'),
    labelValue('编审约定', row.expected),
    labelValue('标记数量', row.count)
  ];
  if (row.rect) {
    lines.push(
      labelValue('坐标', row.rect.x + ', ' + row.rect.y),
      labelValue('方框', row.rect.width + ' × ' + row.rect.height),
      labelValue('可见面积', Math.round(row.rect.fraction * 100) + '%')
    );
  }
  lines.push(grid(['包 / 规则', '选择器', '声明'], context?.candidates ?? [], item => [
    item.packet + ' / ' + item.path,
    item.selector,
    item.value + (item.priority ? ' !' + item.priority : '')
  ], {emptyText: '未发现直接声明该属性的候选规则（可能来自继承或简写）'}));
  return node('div', {}, lines);
}

function showWitnesses(sample) {
  const region = node('div');
  for (const row of sample.markers) {
    const title = node('span', {className: 'witness-title'}, [
      node('span', {text: row.marker + ' · ' + row.property}),
      markStatus(row.status)
    ]);
    const panel = detail('', showMarker(sample, row));
    panel.querySelector('summary').replaceChildren(title);
    region.append(panel);
  }
  return region;
}

function showRules(sheet) {
  const rows = sheet.rules.map(rule => {
    const context = rule.context.map(condition =>
      condition.kind + ': ' + condition.condition +
        (condition.enabled === null ? '' : condition.enabled ? ' ✓' : ' ×')).join(' / ');
    const declarationList = node('div', {className: 'declarations'});
    for (const item of rule.declarations) {
      declarationList.append(node('p', {text: item.name + ': ' + item.value +
        (item.priority ? ' !' + item.priority : '')}));
    }
    return node('div', {className: 'rule'}, [
      node('div', {className: 'rule-key', text: rule.path + ' ' + rule.kind}),
      node('code', {text: rule.selector || rule.text}),
      context ? node('small', {text: context}) : node('span'),
      declarationList,
      node('small', {text: rule.markers === null ? '无法单独匹配' :
        rule.markers?.length ? '匹配 ' + rule.markers.join('、') : '无直接标记'})
    ]);
  });
  return node('div', {}, [
    labelValue('表顺位', sheet.position + 1),
    labelValue('条件', sheet.media || 'all'),
    labelValue('状态', sheet.disabled ? '停用' : sheet.mediaMatches ? '启用' : '媒体不匹配'),
    ...rows
  ]);
}

function showCssom(sample) {
  return node('div', {}, sample.sheets.map(sheet =>
    detail(sheet.id + ' · ' + sheet.rules.length + ' 条', showRules(sheet))));
}

function showTiming(trace) {
  const metrics = trace.summary;
  const blocks = [
    labelValue('资源请求', metrics.count),
    labelValue('传输量', bytes(metrics.transfer)),
    labelValue('解码量', bytes(metrics.decoded)),
    labelValue('占用区间并集', millis(metrics.busy)),
    labelValue('首末响应跨度', millis(metrics.span)),
    labelValue('采样时点', millis(trace.sampledAt))
  ];
  blocks.push(grid(['资源', '响应结束', '传输'], trace.requests, item => [
    new URL(item.href).pathname.split('/').at(-1),
    millis(item.end),
    bytes(item.transfer)
  ]));
  blocks.push(grid(['画框绘制', '时点'], trace.paints, item => [item.name, millis(item.time)],
    {emptyText: '浏览器未向此画框报告 Paint Timing'}));
  blocks.push(detail('台面绘制（独立时钟）', grid(['事件', '时点'], trace.shell.paints,
    item => [item.name, millis(item.time)])));
  blocks.push(detail('请求重叠区间', grid(['开始', '结束', '并行'], requestIntervals(trace),
    interval => [millis(interval.start), millis(interval.end), interval.active.length])));
  blocks.push(detail('装版回执', grid(['分包', '状态', '完成'], trace.receipts,
    item => [item.id, markStatus(item.status), millis(item.end)])));
  return node('div', {}, blocks);
}

function showAccounts(plan, sample) {
  const accounts = packetAccounts(plan, sample);
  const owners = ownerAccounts(plan, sample);
  const group = node('div', {}, [
    grid(['包', '状态', '规划', '传输'], accounts, row => [
      row.packet, markStatus(row.applied), bytes(row.bytes), bytes(row.transfer)
    ]),
    grid(['制版组', '单元', '首屏 / 全部'], owners, row => [
      row.owner, row.units.length, bytes(row.first) + ' / ' + bytes(row.planned)
    ])
  ]);
  for (const row of accounts) {
    group.append(detail(row.packet + ' · 规则贡献', node('div', {}, [
      labelValue('已到达请求数', row.requested),
      labelValue('规则', row.ruleCount ?? '—'),
      labelValue('条件内规则', row.conditional),
      labelValue('声明', row.declarations),
      labelValue('匹配标记', row.marked.join('、') || '—'),
      labelValue('响应至装入', millis(row.afterResponse))
    ])));
  }
  return group;
}

export function showStage(host, stage, plan) {
  if (!stage) {
    host.replaceChildren(empty('本阶段尚未采样'));
    return;
  }
  const {sample} = stage;
  host.replaceChildren(
    showGate(stage),
    detail('画框条件', node('div', {}, [
      labelValue('视口', sample.viewport.width + ' × ' + sample.viewport.height),
      labelValue('内容', sample.viewport.contentWidth + ' × ' + sample.viewport.contentHeight),
      labelValue('DPR', sample.viewport.pixelRatio),
      labelValue('介质', sample.viewport.media.print ? 'print' : 'screen'),
      labelValue('配色', sample.viewport.media.dark ? 'dark' : 'light')
    ])),
    detail('排版标记 · ' + sample.markers.length, showWitnesses(sample), true),
    detail('CSSOM 层叠候选', showCssom(sample)),
    detail('真实浏览器时序', showTiming(sample.trace)),
    drawTimeline(sample),
    ...(plan ? [detail('资源和成员归属', showAccounts(plan, sample))] : [])
  );
}

export function showDifference(host, session) {
  if (!session?.first || !session?.full) {
    host.replaceChildren(empty('完整装版后可对照两阶段'));
    return;
  }
  const rows = compareMarkers(session.first.sample.markers, session.full.sample.markers);
  host.replaceChildren(grid(['观测', '首屏', '完整', '结果'], rows, row => [
    row.key, row.before, row.after, markStatus(row.status)
  ]), drawAddedCost(session.first.sample, session.full.sample));
}

export function showEvents(host, record) {
  host.replaceChildren(grid(['时间', '事件', '说明'], record?.events ?? [], item => [
    millis(item.time), item.action, item.detail
  ]));
}
