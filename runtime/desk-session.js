import {PageSession} from './session.js';

export class EditionDesk extends EventTarget {
  constructor(host, replayHost, index) {
    super();
    this.host = host;
    this.replayHost = replayHost;
    this.index = index;
    this.current = null;
    this.history = [];
    this.serial = 0;
  }

  changed(session) {
    if (session === this.current) this.dispatchEvent(new Event('change'));
  }

  async open(id) {
    const link = this.index.pages.find(page => page.id === id);
    if (!link) throw new Error('目录中没有 ' + id);
    if (this.current) {
      this.history.unshift(this.current.record());
      this.history.length = Math.min(this.history.length, 12);
      this.current.dispose();
    }
    this.host.replaceChildren();
    const session = new PageSession(
      this.host, this.replayHost, link, ++this.serial, active => this.changed(active)
    );
    this.current = session;
    await session.prepare();
    return session;
  }

  records() {
    const active = this.current ? [this.current.record()] : [];
    return [...active, ...this.history];
  }

  selectRecord(serial) {
    return this.records().find(row => row.serial === serial) ?? null;
  }

  async finish() {
    const session = this.current;
    if (session) await session.finish();
  }

  async replay() {
    const session = this.current;
    if (session) await session.inspectPrint();
  }
}
