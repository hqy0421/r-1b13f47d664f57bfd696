import {afterLayout, checkSignal, openFrame} from '../runtime/frame.js';
import {sampleMarkers, viewportOf} from './markers.js';
import {readSheets} from './cssom.js';
import {absoluteResource} from '../runtime/sheets.js';

async function fetchText(source, signal, cache) {
  let pending = cache.get(source);
  if (!pending) {
    pending = fetch(absoluteResource(source), {signal}).then(response => {
      if (!response.ok) throw new Error('无法读取试撤用排版单元 ' + source);
      return response.text();
    });
    cache.set(source, pending);
  }
  return pending;
}

async function renderTrial(frame, packets, omit, signal, cache) {
  const doc = frame.contentDocument;
  for (const packet of packets) {
    const style = doc.createElement('style');
    style.dataset.packet = packet.id;
    const parts = [];
    for (const member of packet.members) {
      if (member.unit === omit) continue;
      parts.push(await fetchText(member.source, signal, cache));
    }
    if (parts.length > 0) {
      checkSignal(signal);
      style.textContent = parts.join('');
      doc.head.append(style);
    }
  }
  await afterLayout(frame, signal);
}

function trialSnapshot(frame, page, phase) {
  const doc = frame.contentDocument;
  return {
    viewport: viewportOf(doc),
    markers: sampleMarkers(doc, page.witnesses, phase),
    sheets: readSheets(doc).map(sheet => ({
      packet: sheet.id,
      rules: sheet.rules.length,
      readable: sheet.readable
    }))
  };
}

function boundsChanged(first, last) {
  if (first === null || last === null) return first !== last;
  return ['x', 'y', 'width', 'height'].some(key => first[key] !== last[key]);
}

export function assessContribution(control, candidate) {
  const changes = [];
  const layout = [];
  const rejected = [];
  const byKey = new Map(candidate.markers.map(row => [row.marker + '/' + row.property, row]));
  for (const prior of control.markers) {
    const key = prior.marker + '/' + prior.property;
    const next = byKey.get(key);
    if (!next || prior.actual !== next.actual || prior.status !== next.status) {
      changes.push({
        key,
        from: prior.actual,
        to: next?.actual ?? null,
        expected: prior.expected
      });
    }
    if (!next || next.status !== 'match') rejected.push(key);
    if (next && boundsChanged(prior.rect, next.rect) && !layout.includes(prior.marker)) {
      layout.push(prior.marker);
    }
  }
  const controlValid = control.markers.length > 0 && control.markers.every(row => row.status === 'match');
  let decision = 'within-contract';
  if (!controlValid) decision = 'invalid-control';
  else if (rejected.length > 0) decision = 'required';
  else if (layout.length > 0) decision = 'layout-change';
  return {decision, changes, layout, rejected};
}

export async function tryOmission(host, plan, phase, unit, signal) {
  const planned = [...plan.packets, ...plan.fallbacks]
    .filter(packet => phase === 'full' || packet.phase === phase);
  const member = planned.flatMap(packet => packet.members).find(item => item.unit === unit);
  if (!member) throw new Error('这一阶段没有指定单元');
  // 试撤对照始终复刻主包顺序；备用版仅在主包下载失败的真实装版中生效。
  const packets = plan.packets.filter(packet => phase === 'full' || packet.phase === phase);
  const cache = new Map();
  const frame = await openFrame(host, plan.page, signal);
  try {
    await renderTrial(frame, packets, null, signal, cache);
    const control = trialSnapshot(frame, plan.page, phase);
    frame.contentDocument.querySelectorAll('style[data-packet]').forEach(node => node.remove());
    await renderTrial(frame, packets, unit, signal, cache);
    const candidate = trialSnapshot(frame, plan.page, phase);
    const decision = assessContribution(control, candidate);
    return {
      phase,
      page: plan.page.id,
      unit,
      owner: member.owner,
      bytes: member.bytes,
      control,
      candidate,
      ...decision
    };
  } finally {
    frame.remove();
  }
}
