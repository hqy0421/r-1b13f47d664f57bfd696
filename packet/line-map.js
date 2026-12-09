function byteWindow(buffer, offset, bytes) {
  if (!Number.isInteger(offset) || !Number.isInteger(bytes) || bytes < 1 || offset < 0) {
    throw new Error('无效的成员字节范围');
  }
  if (offset + bytes > buffer.length) throw new Error('成员越出样式包');
  return buffer.subarray(offset, offset + bytes);
}

export function verifyComposition(plan, sheets, library) {
  const report = [];
  const allPackets = [...plan.packets, ...plan.fallbacks];
  for (const packet of allPackets) {
    const body = Buffer.from(sheets.get(packet.href));
    let nextByte = 0;
    let nextLine = 1;
    for (const member of packet.members) {
      const span = byteWindow(body, member.offset, member.bytes);
      const original = library.get(member.unit);
      if (member.offset !== nextByte || member.firstLine !== nextLine) {
        throw new Error(packet.id + ' 的成员区间不连续');
      }
      if (!span.equals(Buffer.from(original.css))) {
        throw new Error(member.file + ' 的源单元与装入区间不同');
      }
      const lines = span.toString('utf8').split('\n').length - 1;
      if (member.lastLine !== nextLine + lines - 1) {
        throw new Error(member.file + ' 的装版行号失配');
      }
      nextByte += span.length;
      nextLine += lines;
    }
    if (nextByte !== body.length || packet.bytes !== body.length) {
      throw new Error(packet.id + ' 存在没有归属的样式字节');
    }
    report.push({
      packet: packet.id,
      lines: nextLine - 1,
      bytes: nextByte,
      members: packet.members.length
    });
  }
  return report;
}
