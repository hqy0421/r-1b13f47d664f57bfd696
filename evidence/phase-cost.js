function resourceKey(request) {
  return [request.href, request.start, request.end].join('|');
}

function findReceipt(receipts, href) {
  return receipts.find(row => row.href === href);
}

export function addedPhaseCost(first, full) {
  const prior = new Set(first.trace.requests.map(resourceKey));
  const rows = [];
  for (const request of full.trace.requests) {
    if (prior.has(resourceKey(request))) continue;
    const receipt = findReceipt(full.trace.receipts, request.href);
    rows.push({
      href: request.href,
      packet: receipt?.id ?? null,
      duration: request.duration,
      transfer: request.transfer,
      body: request.decoded,
      cached: request.transfer === 0 && request.decoded > 0
    });
  }
  return {
    rows,
    uniquePackets: [...new Set(rows.map(row => row.packet).filter(Boolean))],
    transfer: rows.reduce((sum, row) => sum + row.transfer, 0),
    body: rows.reduce((sum, row) => sum + row.body, 0),
    checkpoints: full.trace.timeOrigin === first.trace.timeOrigin
      ? full.trace.sampledAt - first.trace.sampledAt : null
  };
}

export function checkpointTimeline(sample) {
  const bars = [];
  for (const receipt of sample.trace.receipts) {
    if (receipt.end === null) continue;
    bars.push({
      kind: 'stylesheet',
      description: receipt.id,
      start: receipt.start,
      end: receipt.end
    });
  }
  for (const row of sample.trace.requests) {
    bars.push({
      kind: 'resource',
      description: new URL(row.href).pathname.split('/').at(-1),
      start: row.start,
      end: row.end
    });
  }
  for (const paint of sample.trace.paints) {
    bars.push({
      kind: 'paint',
      description: paint.name,
      start: paint.time,
      end: paint.time
    });
  }
  bars.push({
    kind: 'checkpoint',
    description: sample.phase === 'first' ? '首屏核对' : '完整核对',
    start: sample.trace.sampledAt,
    end: sample.trace.sampledAt
  });
  bars.sort((a, b) => a.start - b.start || a.end - b.end);
  const start = bars[0].start;
  const end = Math.max(...bars.map(bar => bar.end));
  return {
    start,
    end,
    bars: bars.map(bar => ({
      ...bar,
      position: end > start ? (bar.start - start) / (end - start) : 0,
      fraction: end > start ? (bar.end - bar.start) / (end - start) : 0
    }))
  };
}
