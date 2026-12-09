import {readSheets, rulesFor} from './cssom.js';
import {sampleMarkers, viewportOf} from './markers.js';
import {captureTrace} from './timing.js';

export function checkpoint(frame, plan, phase, receipts) {
  const doc = frame.contentDocument;
  const sheets = readSheets(doc);
  const markers = sampleMarkers(doc, plan.page.witnesses, phase);
  return {
    page: doc.body.dataset.page ?? null,
    stamp: plan.stamp,
    phase,
    viewport: viewportOf(doc),
    trace: captureTrace(frame, receipts),
    sheets,
    markers
  };
}

export function inspectProperty(sample, marker, property) {
  const row = sample.markers.find(item => item.marker === marker && item.property === property);
  if (!row) return null;
  return {
    marker,
    property,
    observed: row.actual,
    expected: row.expected,
    rect: row.rect,
    candidates: rulesFor(sample.sheets, marker, property)
  };
}

export function linesForPacket(packet, line) {
  if (!Number.isInteger(line) || line < 1) return null;
  const entry = packet.members.find(member => line >= member.firstLine && line <= member.lastLine);
  if (!entry) return null;
  return {
    unit: entry.unit,
    owner: entry.owner,
    file: entry.file,
    line: line - entry.firstLine + 1
  };
}
