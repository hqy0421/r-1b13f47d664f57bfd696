import {SourceView} from '../evidence/source-view.js';
import {action, bytes, empty, labelValue, node} from './dom.js';

export class SourcePanel {
  constructor(controls, report) {
    this.controls = controls;
    this.report = report;
    this.identity = null;
    this.controller = null;
    this.view = null;
  }

  update(session) {
    if (this.identity === session?.plan) return;
    this.identity = session?.plan;
    this.controller?.abort();
    this.controller = new AbortController();
    this.view = null;
    const packets = session?.plan ? [...session.plan.packets, ...session.plan.fallbacks] : null;
    if (!packets?.length) {
      this.controls.replaceChildren(empty('待分包计划读取'));
      this.report.replaceChildren();
      return;
    }
    const select = node('select', {attrs: {'aria-label': '分包原文'}});
    for (const packet of packets) {
      const role = packet.role === 'fallback' ? '（备用版）' : '';
      select.append(node('option', {text: packet.id + role + ' · ' + bytes(packet.bytes), attrs: {
        value: packet.id
      }}));
    }
    const button = action('读取原文', () =>
      this.open(packets.find(row => row.id === select.value)));
    this.controls.replaceChildren(select, button);
    this.report.replaceChildren(empty('选择一包核对来源行段'));
  }

  async open(packet) {
    this.controller.abort();
    this.controller = new AbortController();
    const signal = this.controller.signal;
    this.view = null;
    this.report.replaceChildren(empty('正在读取分包…'));
    try {
      const view = await SourceView.open(packet, signal);
      if (signal.aborted) return;
      this.view = view;
      this.draw();
    } catch (error) {
      if (!signal.aborted) this.report.replaceChildren(empty(error.message));
    }
  }

  draw() {
    const view = this.view;
    if (!view) return;
    const query = node('input', {attrs: {type: 'search', placeholder: '查找 CSS', value: view.query}});
    const line = node('input', {attrs: {type: 'number', min: 1, max: view.lines.length, value: view.cursor}});
    const jump = action('定位', () => {
      if (view.seek(Number(line.value))) this.draw();
    });
    const search = action('查找', () => {
      view.find(query.value);
      this.draw();
    });
    const next = action('下一处', () => {
      if (view.nextHit()) this.draw();
    }, {disabled: view.hits.length < 1});
    const members = node('div', {className: 'unit-list'});
    for (const member of view.packet.members) {
      members.append(action(member.label + ' · ' + member.firstLine + '–' + member.lastLine,
        () => {
          view.focusUnit(member.unit);
          this.draw();
        }));
    }
    const lines = node('div', {className: 'source-lines'});
    for (const row of view.window(5)) {
      const source = row.source ? row.source.file + ':' + row.source.line : '—';
      lines.append(node('div', {className: 'source-row' +
        (row.current ? ' current' : '') + (row.hit ? ' hit' : '')}, [
        node('small', {text: String(row.line), title: source}),
        node('code', {text: row.text || ' '}),
        node('small', {text: source})
      ]));
    }
    this.report.replaceChildren(
      labelValue('包行数', view.lines.length),
      labelValue('匹配行数', view.hits.length),
      node('div', {className: 'toolbar'}, [line, jump]),
      node('div', {className: 'toolbar'}, [query, search, next]),
      members,
      lines
    );
  }
}
