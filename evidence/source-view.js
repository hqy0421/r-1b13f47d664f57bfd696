import {linesForPacket} from './checkpoint.js';
import {absoluteResource} from '../runtime/sheets.js';

export class SourceView {
  constructor(packet, css) {
    this.packet = packet;
    this.lines = css.replace(/\n$/, '').split('\n');
    this.cursor = 1;
    this.query = '';
    this.hits = [];
  }

  static async open(packet, signal) {
    const response = await fetch(absoluteResource(packet.href), {signal});
    if (!response.ok) throw new Error('分包原文不可用');
    const css = await response.text();
    const bytes = new TextEncoder().encode(css);
    if (bytes.length !== packet.bytes) throw new Error('分包原文长度与版次索引不符');
    return new SourceView(packet, css);
  }

  seek(number) {
    if (!Number.isInteger(number)) return false;
    if (number < 1 || number > this.lines.length) return false;
    this.cursor = number;
    return true;
  }

  focusUnit(id) {
    const member = this.packet.members.find(item => item.unit === id);
    return member ? this.seek(member.firstLine) : false;
  }

  find(query) {
    this.query = query.trim().toLocaleLowerCase();
    this.hits = [];
    if (!this.query) return [];
    for (const [index, text] of this.lines.entries()) {
      if (text.toLocaleLowerCase().includes(this.query)) this.hits.push(index + 1);
    }
    if (this.hits.length) this.seek(this.hits[0]);
    return this.hits;
  }

  nextHit() {
    if (!this.hits.length) return false;
    const next = this.hits.find(number => number > this.cursor) ?? this.hits[0];
    return this.seek(next);
  }

  window(radius = 6) {
    const first = Math.max(1, this.cursor - radius);
    const last = Math.min(this.lines.length, this.cursor + radius);
    const rows = [];
    for (let line = first; line <= last; line++) {
      rows.push({
        line,
        text: this.lines[line - 1],
        current: line === this.cursor,
        hit: this.hits.includes(line),
        source: linesForPacket(this.packet, line)
      });
    }
    return rows;
  }
}
