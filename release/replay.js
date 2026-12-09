import {afterLayout, openFrame} from '../runtime/frame.js';
import {readSheets} from '../evidence/cssom.js';
import {sampleMarkers, viewportOf} from '../evidence/markers.js';

export function judgeReplay(plan, ticket, sample) {
  const issues = [];
  if (sample.page !== ticket.page || sample.stamp !== ticket.stamp) {
    issues.push('样张的页号或签印版本有误');
  }
  if (sample.sheets.length !== ticket.ordered.length) {
    issues.push('成品中的分包数改变');
  }
  for (const [index, group] of ticket.ordered.entries()) {
    const sheet = sample.sheets[index];
    if (!sheet || sheet.id !== group.id || !sheet.readable || !sheet.rules.length) {
      issues.push('成品第 ' + (index + 1) + ' 包与 ' + group.id + ' 不符');
    }
  }
  const witnesses = plan.page.witnesses.filter(row => row.full !== undefined);
  for (const witness of witnesses) {
    const row = sample.markers.find(item =>
      item.marker === witness.marker && item.property === witness.property);
    if (row?.status !== 'match') {
      issues.push(witness.marker + ' 的 ' + witness.property + ' 未获还原');
    }
  }
  return {pass: !issues.length, issues};
}

export async function replayProof(host, plan, ticket, proof, signal) {
  const frame = await openFrame(host, plan.page, signal, proof.html);
  await afterLayout(frame, signal);
  const doc = frame.contentDocument;
  const sample = {
    page: doc.body.dataset.page,
    stamp: doc.body.dataset.editionStamp,
    viewport: viewportOf(doc),
    sheets: readSheets(doc),
    markers: sampleMarkers(doc, plan.page.witnesses, 'full')
  };
  const result = judgeReplay(plan, ticket, sample);
  frame.style.visibility = result.pass ? 'visible' : 'hidden';
  return {...result, sample, filename: proof.filename, bytes: proof.bytes};
}
