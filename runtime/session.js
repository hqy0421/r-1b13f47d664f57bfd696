import {afterLayout, checkSignal, openFrame, stopError} from './frame.js';
import {loadPlan, SheetSet} from './sheets.js';
import {checkpoint} from '../evidence/checkpoint.js';
import {approveProof, decideGate} from '../release/gates.js';
import {printProof} from '../release/proof.js';
import {replayProof} from '../release/replay.js';

export class PageSession {
  constructor(host, replayHost, link, serial, notify) {
    this.host = host;
    this.replayHost = replayHost;
    this.link = link;
    this.serial = serial;
    this.notify = notify;
    this.controller = new AbortController();
    this.state = 'opening';
    this.message = null;
    this.plan = null;
    this.frame = null;
    this.sheets = null;
    this.first = null;
    this.full = null;
    this.ticket = null;
    this.proof = null;
    this.replay = null;
    this.events = [];
    this.started = performance.now();
  }

  get signal() {
    return this.controller.signal;
  }

  mark(action, detail = '') {
    checkSignal(this.signal);
    this.events.push({
      time: performance.now() - this.started,
      action, detail
    });
    this.notify(this);
  }

  change(state, detail) {
    this.state = state;
    this.mark(state, detail);
  }

  async prepare() {
    try {
      this.mark('opening', this.link.title);
      const plan = await loadPlan(this.link, this.signal);
      checkSignal(this.signal);
      this.plan = plan;
      this.frame = await openFrame(this.host, plan.page, this.signal);
      this.sheets = new SheetSet(this.frame);
      await this.runPhase('first');
    } catch (error) {
      this.handleError(error);
    }
  }

  async runPhase(phase) {
    const requestState = phase === 'first' ? 'loading-first' : 'loading-full';
    this.change(requestState, this.link.id);
    await this.sheets.attachPhase(this.plan, phase, this.signal);
    const fallbackFailure = this.sheets.primaryFailure;
    if (fallbackFailure && fallbackFailure.phase === phase) {
      this.mark('primary-failed', fallbackFailure.packet + ' · ' + fallbackFailure.reason);
      const backup = this.sheets.fallbackFor(this.plan, phase);
      if (backup) this.mark('fallback-adopted', backup.id);
    }
    await afterLayout(this.frame, this.signal);
    const sample = checkpoint(this.frame, this.plan, phase, this.sheets.receipts());
    const gate = decideGate(this.plan, sample);
    this[phase] = {sample, gate};
    if (!gate.pass) {
      this.frame.style.visibility = 'hidden';
      this.change('held', gate.problems.map(issue => issue.message).join(' / '));
      return;
    }
    this.frame.style.visibility = 'visible';
    if (phase === 'full') {
      this.ticket = approveProof(this.plan, this.first, this.full);
    }
    this.change(phase === 'first' ? 'first-ready' : 'approved', this.link.title);
  }

  async finish() {
    if (this.state !== 'first-ready') return;
    try {
      await this.runPhase('full');
    } catch (error) {
      this.handleError(error);
    }
  }

  async typeset() {
    if (!this.ticket || !['approved', 'printed', 'replayed'].includes(this.state)) return;
    if (this.proof) return this.proof;
    this.change('printing', this.link.id);
    try {
      const proof = await printProof(this.plan, this.ticket, this.signal);
      checkSignal(this.signal);
      this.proof = proof;
      this.change('printed', proof.filename);
      return proof;
    } catch (error) {
      this.handleError(error);
    }
  }

  async inspectPrint() {
    const proof = await this.typeset();
    if (!proof || this.signal.aborted || this.state === 'replaying') return;
    this.change('replaying', proof.filename);
    try {
      this.replay = await replayProof(this.replayHost, this.plan, this.ticket, proof, this.signal);
      this.change(this.replay.pass ? 'replayed' : 'held', this.replay.issues.join(' / '));
    } catch (error) {
      this.handleError(error);
    }
  }

  handleError(error) {
    if (this.signal.aborted) return;
    this.message = error.message || String(error);
    if (this.frame) this.frame.style.visibility = 'hidden';
    this.change('error', this.message);
  }

  dispose() {
    this.controller.abort(stopError());
    this.sheets?.destroy();
    this.frame?.remove();
    this.replayHost.replaceChildren();
  }

  record() {
    return {
      serial: this.serial,
      page: this.link.id,
      title: this.link.title,
      state: this.state,
      duration: this.events.at(-1)?.time ?? 0,
      events: this.events.slice(),
      first: this.first,
      full: this.full,
      replay: this.replay,
      message: this.message
    };
  }
}
