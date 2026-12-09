import {createHash} from 'node:crypto';

export function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function normalizeSheet(text, file) {
  const css = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').trim();
  if (!css) {
    throw new Error(file + ' 是空样式表');
  }
  if (/^\s*@(import|charset)\b/im.test(css)) {
    throw new Error(file + ' 需要可直接并入分包的 UTF-8 样式表');
  }
  return css + '\n';
}

export function composePacket(pageId, phase, entries, library) {
  const parts = [];
  const members = [];
  let nextLine = 1;
  let offset = 0;
  for (const entry of entries) {
    const unit = library.get(entry.unit);
    if (!unit) {
      throw new Error('编译时缺少 ' + entry.unit);
    }
    const css = unit.css;
    const lineCount = css.split('\n').length - 1;
    const byteCount = Buffer.byteLength(css);
    members.push({
      unit: unit.id,
      owner: unit.owner,
      label: unit.label,
      file: unit.file,
      source: unit.source,
      hash: unit.hash,
      firstLine: nextLine,
      lastLine: nextLine + lineCount - 1,
      offset,
      bytes: byteCount
    });
    parts.push(css);
    nextLine += lineCount;
    offset += byteCount;
  }
  const body = parts.join('');
  const hash = digest(body);
  const filename = pageId + '-' + phase + '.' + hash.slice(0, 16) + '.css';
  return {
    body,
    descriptor: {
      id: pageId + '/' + phase,
      phase,
      href: '/sheets/' + filename,
      bytes: offset,
      hash,
      members
    }
  };
}

export function makePlan(page, library) {
  const sheets = new Map();
  const packets = [];
  for (const phase of ['first', 'full']) {
    const entries = page.order.filter(item => item.phase === phase);
    if (entries.length === 0) continue;
    const packet = composePacket(page.id, phase, entries, library);
    sheets.set(packet.descriptor.href, packet.body);
    packets.push(packet.descriptor);
  }
  const plan = {
    page,
    packets,
    stamp: digest(JSON.stringify([page, packets]))
  };
  return {plan, sheets};
}
