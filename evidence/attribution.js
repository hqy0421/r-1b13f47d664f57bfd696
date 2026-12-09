import {effectivePackets} from '../release/gates.js';

function timingIndex(requests) {
  const byUrl = new Map();
  for (const request of requests) {
    const rows = byUrl.get(request.href) ?? [];
    rows.push(request);
    byUrl.set(request.href, rows);
  }
  return byUrl;
}

export function packetAccounts(plan, sample) {
  const times = timingIndex(sample.trace.requests);
  return effectivePackets(plan, sample).map(packet => {
    const receipt = sample.trace.receipts.find(item => item.id === packet.id);
    const sheet = sample.sheets.find(item => item.id === packet.id);
    const requests = times.get(receipt?.href) ?? [];
    const last = requests.at(-1);
    let applied = 'pending';
    if (receipt) {
      applied = sheet?.readable && !sheet.disabled && sheet.mediaMatches ? 'active' : 'unavailable';
    }
    const marked = new Set();
    let declarations = 0;
    let conditional = 0;
    for (const rule of sheet?.rules ?? []) {
      if (rule.context.length) conditional++;
      declarations += rule.declarations.length;
      for (const id of rule.markers ?? []) marked.add(id);
    }
    return {
      packet: packet.id,
      phase: packet.phase,
      applied,
      requested: requests.length,
      transfer: requests.reduce((sum, row) => sum + row.transfer, 0),
      bytes: packet.bytes,
      ruleCount: sheet?.rules.length ?? null,
      declarations,
      conditional,
      marked: Array.from(marked),
      receivedAt: last?.end ?? null,
      receiptAt: receipt?.end ?? null,
      afterResponse: last && receipt?.end != null ? receipt.end - last.end : null
    };
  });
}

export function ownerAccounts(plan, sample) {
  const included = new Set(sample.sheets.map(sheet => sheet.id));
  const owners = new Map();
  for (const packet of plan.packets) {
    for (const member of packet.members) {
      const row = owners.get(member.owner) ?? {
        owner: member.owner,
        units: [],
        planned: 0,
        first: 0,
        present: 0
      };
      row.planned += member.bytes;
      if (packet.phase === 'first') row.first += member.bytes;
      if (included.has(packet.id)) row.present += member.bytes;
      row.units.push(member.unit);
      owners.set(member.owner, row);
    }
  }
  return Array.from(owners.values()).sort((a, b) =>
    b.present - a.present || a.owner.localeCompare(b.owner));
}

export function requestIntervals(trace) {
  const events = [];
  for (const [index, request] of trace.requests.entries()) {
    events.push({time: request.start, index, direction: 1});
    events.push({time: request.end, index, direction: -1});
  }
  events.sort((a, b) => a.time - b.time || b.direction - a.direction);
  const active = new Set();
  const spans = [];
  let cursor = null;
  for (const item of events) {
    if (cursor !== null && item.time > cursor) {
      spans.push({
        start: cursor,
        end: item.time,
        active: Array.from(active, id => trace.requests[id].href)
      });
    }
    if (item.direction > 0) active.add(item.index);
    else active.delete(item.index);
    cursor = item.time;
  }
  return spans;
}
