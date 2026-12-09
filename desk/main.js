import {EditionDesk} from '../runtime/desk-session.js';
import {IssueReview} from '../release/batch.js';
import {downloadFile, downloadProof} from '../release/proof.js';
import {showCatalog, showHeading, showHistory, stateName} from './navigation.js';
import {showDifference, showEvents, showStage} from './report.js';
import {showBatch} from './batch-panel.js';
import {SourcePanel} from './source-panel.js';
import {OmissionPanel} from './omission-panel.js';
import {showHandoff} from './handoff.js';
import {MarkerOverlay} from './marker-overlay.js';
import {action, node} from './dom.js';

const el = id => document.getElementById(id);
const response = await fetch('/edition/index.json');
if (!response.ok) throw new Error('不能读取本期目录');
const index = await response.json();
el('edition-title').textContent = index.title;
el('imprint').textContent = index.imprint;

const desk = new EditionDesk(el('stage'), el('replay-stage'), index);
const review = new IssueReview(el('batch-host'), el('batch-replay'), index);
const sourcePanel = new SourcePanel(el('source-controls'), el('source-report'));
const omissionPanel = new OmissionPanel(el('omission-controls'), el('omission-report'), el('omission-host'));
const overlay = new MarkerOverlay(el('stage'), el('marker-toolbar'), el('marker-details'));
const batchElements = {
  panel: el('batch-panel'),
  start: el('batch'),
  cancel: el('cancel-batch'),
  download: el('download-issue'),
  status: el('batch-status'),
  rows: el('batch-rows')
};

let selectedRecord = null;
let phaseChoice = null;

function showRecord(serial) {
  selectedRecord = serial;
  phaseChoice = null;
  refresh();
}

function navigate(id) {
  selectedRecord = null;
  phaseChoice = null;
  return desk.open(id);
}

function refresh() {
  const session = desk.current;
  showCatalog(index, el('pages'), el('units'), session?.link.id, navigate);
  showHeading(el('active-heading'), session);
  const record = selectedRecord ? desk.selectRecord(selectedRecord) : session?.record();
  const phase = phaseChoice ?? (record?.full ? 'full' : 'first');
  el('phase-options').replaceChildren(
    action('首屏', () => { phaseChoice = 'first'; refresh(); }, {active: phase === 'first'}),
    action('完整', () => { phaseChoice = 'full'; refresh(); }, {active: phase === 'full'})
  );
  showStage(el('phase-report'), record?.[phase], session && record?.serial === session.serial ? session.plan : null);
  showDifference(el('difference'), record);
  showEvents(el('events'), record);
  showHandoff(el('handoff'), record);
  showHistory(el('history'), desk, record?.serial, showRecord);
  const state = session?.state;
  el('status').replaceChildren(
    node('strong', {text: stateName(state)}),
    node('span', {text: session?.events.at(-1)?.detail ?? ''})
  );
  el('status').className = 'status ' + (
    ['held', 'error'].includes(state) ? 'held' :
      ['first-ready', 'approved', 'replayed'].includes(state) ? 'passed' : ''
  );
  el('finish').disabled = state !== 'first-ready';
  el('replay').disabled = !['approved', 'printed', 'replayed'].includes(state);
  el('download').disabled = state !== 'replayed' || !session?.proof;
  el('replay-box').hidden = !session?.replay;
  sourcePanel.update(session);
  omissionPanel.reset(record?.serial === session?.serial ? session : null, phase);
  overlay.update(session, record, phase);
}

desk.addEventListener('change', refresh);
review.addEventListener('change', () => showBatch(review, batchElements));
el('finish').addEventListener('click', () => desk.finish());
el('replay').addEventListener('click', () => desk.replay());
el('download').addEventListener('click', () => {
  if (desk.current?.state === 'replayed') downloadProof(desk.current.proof);
});
el('batch').addEventListener('click', () => {
  el('issue-message').textContent = '';
  review.run();
});
el('cancel-batch').addEventListener('click', () => review.cancel());
el('download-issue').addEventListener('click', () => {
  try {
    const archive = review.export();
    downloadFile(archive.filename, archive.bytes, 'application/zip');
    el('issue-message').textContent = '已生成 ' + archive.filename;
  } catch (error) {
    el('issue-message').textContent = error.message;
  }
});

// Integration entry used for keyboard-driven and browser regression checks.
window.stylePacket = {desk, review, navigate};
await navigate(index.pages[0].id);
