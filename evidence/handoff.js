function phaseSummary(stage, reference) {
  if (!stage) return null;
  const {sample, gate} = stage;
  const t0 = sample.trace.timeOrigin;
  return {
    phase: sample.phase,
    verdict: gate.pass ? 'released' : 'held',
    sampledAt: t0 - reference + sample.trace.sampledAt,
    viewport: sample.viewport,
    problems: gate.problems,
    checks: sample.markers.map(row => ({
      marker: row.marker,
      property: row.property,
      required: row.expected,
      observed: row.actual,
      status: row.status,
      geometry: row.rect
    })),
    order: sample.sheets.map(sheet => ({
      packet: sheet.id,
      stylesheet: sheet.href ? new URL(sheet.href, 'http://localhost').pathname : null,
      active: sheet.readable && !sheet.disabled && sheet.mediaMatches,
      ruleCount: sheet.rules.length
    })),
    requests: sample.trace.requests.map(row => ({
      path: new URL(row.href).pathname,
      start: t0 - reference + row.start,
      end: t0 - reference + row.end,
      transfer: row.transfer,
      decoded: row.decoded,
      responseStatus: row.responseStatus
    })),
    paint: sample.trace.paints.map(paint => ({
      name: paint.name,
      time: t0 - reference + paint.time
    }))
  };
}

function printSummary(replay) {
  if (!replay) return null;
  return {
    verdict: replay.pass ? 'matched' : 'held',
    filename: replay.filename,
    bytes: replay.bytes,
    problems: replay.issues,
    viewport: replay.sample.viewport,
    order: replay.sample.sheets.map(sheet => sheet.id),
    checks: replay.sample.markers.map(marker => ({
      marker: marker.marker,
      property: marker.property,
      required: marker.expected,
      observed: marker.actual,
      status: marker.status
    }))
  };
}

export function makeHandoff(record) {
  const stages = [record.first, record.full].filter(Boolean);
  if (stages.length === 0) throw new Error('采样后方可交接校样记录');
  const sample = stages[0].sample;
  const reference = sample.trace.timeOrigin;
  const revision = sample.stamp;
  for (const stage of stages) {
    if (stage.sample.page !== record.page || stage.sample.stamp !== revision) {
      throw new Error('校样记录跨越版面或编版版本');
    }
  }
  if (record.replay && (record.replay.sample.stamp !== revision ||
      record.replay.sample.page !== record.page)) {
    throw new Error('成品复查记录属于不同版面');
  }
  const document = {
    format: 1,
    page: record.page,
    title: record.title,
    revision,
    review: record.serial,
    status: record.state,
    clock: {
      reference: new Date(reference).toISOString(),
      unit: 'ms',
      phases: 'relative-to-first-sampled-frame-time-origin',
      events: 'relative-to-review-start'
    },
    first: phaseSummary(record.first, reference),
    full: phaseSummary(record.full, reference),
    replay: printSummary(record.replay),
    events: record.events.map(({action, detail, time}) => ({action, detail, time})),
    applicationError: record.message
  };
  const filename = record.page + '-review-' + record.serial + '.json';
  const body = JSON.stringify(document, null, 2) + '\n';
  return {filename, body, document};
}
