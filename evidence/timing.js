function interval(a, b) {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return b - a;
}

function resource(entry) {
  return {
    href: entry.name,
    initiator: entry.initiatorType,
    start: entry.startTime,
    end: entry.responseEnd,
    duration: entry.duration,
    dns: interval(entry.domainLookupStart, entry.domainLookupEnd),
    connect: interval(entry.connectStart, entry.connectEnd),
    wait: interval(entry.requestStart, entry.responseStart),
    receive: interval(entry.responseStart, entry.responseEnd),
    transfer: entry.transferSize,
    encoded: entry.encodedBodySize,
    decoded: entry.decodedBodySize,
    protocol: entry.nextHopProtocol,
    delivery: entry.deliveryType || null,
    responseStatus: entry.responseStatus || null
  };
}

export function readClock(win, receipts) {
  const clock = win.performance;
  const names = new Set(receipts.map(item => item.href));
  const requests = clock.getEntriesByType('resource')
    .filter(entry => names.has(entry.name))
    .map(resource);
  const paints = clock.getEntriesByType('paint').map(entry => ({
    name: entry.name,
    time: entry.startTime
  }));
  const navigation = clock.getEntriesByType('navigation')[0];
  return {
    timeOrigin: clock.timeOrigin,
    sampledAt: clock.now(),
    requests,
    paints,
    navigation: navigation ? {
      type: navigation.type,
      domInteractive: navigation.domInteractive,
      loadEnd: navigation.loadEventEnd
    } : null
  };
}

export function transferSummary(requests) {
  const sorted = [...requests].sort((a, b) => a.start - b.start);
  let openEnd = null;
  let openStart = null;
  let busy = 0;
  let transfer = 0;
  let decoded = 0;
  for (const request of sorted) {
    transfer += request.transfer;
    decoded += request.decoded;
    if (openStart === null) {
      openStart = request.start;
      openEnd = request.end;
    } else if (request.start > openEnd) {
      busy += openEnd - openStart;
      openStart = request.start;
      openEnd = request.end;
    } else {
      openEnd = Math.max(openEnd, request.end);
    }
  }
  if (openStart !== null) busy += openEnd - openStart;
  const span = openEnd !== null ? openEnd - sorted[0].start : 0;
  return {
    count: sorted.length,
    transfer,
    decoded,
    busy,
    span,
    idle: Math.max(0, span - busy)
  };
}

export function captureTrace(frame, receipts) {
  const doc = frame.contentDocument;
  const clock = readClock(doc.defaultView, receipts);
  const outerPaints = window.performance.getEntriesByType('paint').map(row => ({
    name: row.name,
    time: row.startTime
  }));
  return {
    ...clock,
    summary: transferSummary(clock.requests),
    shell: {timeOrigin: window.performance.timeOrigin, paints: outerPaints},
    receipts
  };
}
