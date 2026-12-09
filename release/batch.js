import {PageSession} from '../runtime/session.js';
import {stopError} from '../runtime/frame.js';
import {makeIssueArchive} from './issue.js';

function problems(stage) {
  return stage?.gate.problems.map(problem => problem.message) ?? [];
}

function rowFromSession(session) {
  const status = session.state;
  let disposition = 'held';
  if (status === 'replayed') disposition = 'approved';
  else if (status === 'error') disposition = 'error';
  const first = session.first?.sample;
  const full = session.full?.sample;
  const row = {
    page: session.link.id,
    title: session.link.title,
    disposition,
    state: status,
    firstTransfer: first?.trace.summary.transfer ?? null,
    fullTransfer: full?.trace.summary.transfer ?? null,
    firstRequests: first?.trace.summary.count ?? null,
    fullRequests: full?.trace.summary.count ?? null,
    firstPass: session.first?.gate.pass ?? false,
    fullPass: session.full?.gate.pass ?? false,
    replayPass: session.replay?.pass ?? false,
    bytes: session.proof?.bytes ?? null,
    reasons: [
      ...problems(session.first),
      ...problems(session.full),
      ...(session.replay?.issues ?? []),
      ...(session.message ? [session.message] : [])
    ]
  };
  return row;
}

export function summarizeBatch(rows, total) {
  const counts = {approved: 0, held: 0, error: 0};
  let transferred = 0;
  let exported = 0;
  for (const row of rows) {
    counts[row.disposition]++;
    transferred += row.fullTransfer ?? row.firstTransfer ?? 0;
    if (row.disposition === 'approved') exported += row.bytes;
  }
  return {
    counts,
    transferred,
    exported,
    processed: rows.length,
    total,
    publishable: rows.length === total && counts.approved === total
  };
}

export class IssueReview extends EventTarget {
  constructor(host, replayHost, index) {
    super();
    this.host = host;
    this.replayHost = replayHost;
    this.index = index;
    this.rows = [];
    this.entries = new Map();
    this.state = 'idle';
    this.current = null;
    this.currentState = null;
    this.controller = null;
  }

  notify() {
    this.dispatchEvent(new Event('change'));
  }

  snapshot() {
    return {
      state: this.state,
      activePage: this.current?.link.title ?? null,
      activeState: this.currentState,
      rows: [...this.rows],
      ...summarizeBatch(this.rows, this.index.pages.length)
    };
  }

  async run() {
    if (this.state === 'running') return;
    this.rows = [];
    this.entries.clear();
    this.state = 'running';
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.notify();
    for (const [index, link] of this.index.pages.entries()) {
      if (signal.aborted) break;
      const session = new PageSession(this.host, this.replayHost, link, index + 1, active => {
        if (!signal.aborted && active === this.current) {
          this.currentState = active.state;
          this.notify();
        }
      });
      this.current = session;
      this.currentState = 'opening';
      const stop = () => session.dispose();
      signal.addEventListener('abort', stop, {once: true});
      try {
        await session.prepare();
        if (!signal.aborted && session.state === 'first-ready') await session.finish();
        if (!signal.aborted && session.state === 'approved') await session.inspectPrint();
        if (!signal.aborted) {
          const row = rowFromSession(session);
          this.rows.push(row);
          if (row.disposition === 'approved') {
            this.entries.set(link.id, {
              ticket: session.ticket,
              proof: session.proof,
              replay: session.replay
            });
          }
        }
      } finally {
        signal.removeEventListener('abort', stop);
        if (!signal.aborted) session.dispose();
        this.current = null;
        this.currentState = null;
        this.notify();
      }
    }
    this.state = signal.aborted ? 'cancelled' : 'complete';
    this.notify();
  }

  cancel() {
    if (this.state === 'running') this.controller.abort(stopError());
  }

  export() {
    if (this.state !== 'complete' || !this.snapshot().publishable) {
      throw new Error('整期复查完成后才能生成付印包');
    }
    return makeIssueArchive(this.index, this.entries);
  }
}
