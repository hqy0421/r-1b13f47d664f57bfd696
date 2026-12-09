export function phasePackets(plan, phase) {
  return plan.packets.filter(packet => phase === 'full' || packet.phase === 'first');
}

function inspectContract(plan, sample, problems) {
  const expected = plan.page.witnesses.filter(row => row[sample.phase] !== undefined);
  if (expected.length === 0) {
    problems.push({kind: 'contract', message: '本阶段没有排版标记'});
  }
  const readings = new Map();
  for (const row of sample.markers) {
    const key = row.marker + '/' + row.property;
    if (readings.has(key)) {
      problems.push({kind: 'contract', key, message: '重复采样 ' + key});
    }
    readings.set(key, row);
  }
  for (const witness of expected) {
    const key = witness.marker + '/' + witness.property;
    const row = readings.get(key);
    const value = witness[sample.phase];
    if (row?.status === 'match' && row.actual === value) continue;
    problems.push({
      kind: 'marker',
      key,
      message: witness.marker + ' 的 ' + witness.property + ' 需要 ' + value +
        '，实得 ' + (row?.actual ?? row?.status ?? '未采样')
    });
  }
}

export function decideGate(plan, sample) {
  const problems = [];
  const expected = phasePackets(plan, sample.phase);
  if (sample.page !== plan.page.id || sample.stamp !== plan.stamp) {
    problems.push({kind: 'identity', message: '画框版面与当前分包计划不相符'});
  }
  if (expected.length !== sample.sheets.length) {
    problems.push({kind: 'count', message: '已装样式表数与阶段配方不同'});
  }
  for (const [index, packet] of expected.entries()) {
    const sheet = sample.sheets[index];
    if (sheet?.id !== packet.id) {
      problems.push({
        kind: 'order',
        key: packet.id,
        message: '第 ' + (index + 1) + ' 张应是 ' + packet.id
      });
      continue;
    }
    if (!sheet.readable || sheet.disabled || !sheet.mediaMatches || !sheet.rules.length) {
      problems.push({kind: 'sheet', key: packet.id, message: packet.id + ' 没有可用规则'});
    }
    if (!sample.trace.receipts.some(r => r.id === packet.id && r.status === 'loaded' && r.href === sheet.href)) {
      problems.push({kind: 'receipt', key: packet.id, message: packet.id + ' 缺少装版回执'});
    }
  }
  inspectContract(plan, sample, problems);
  return {
    pass: problems.length === 0,
    phase: sample.phase,
    page: plan.page.id,
    problems,
    packetIds: expected.map(packet => packet.id)
  };
}

export function approveProof(plan, first, full) {
  if (!first?.gate.pass || first.gate.phase !== 'first') {
    throw new Error('缺少首屏放行');
  }
  if (!full?.gate.pass || full.gate.phase !== 'full') {
    throw new Error('缺少完整放行');
  }
  for (const stage of [first, full]) {
    if (stage.sample.stamp !== plan.stamp || stage.gate.page !== plan.page.id) {
      throw new Error('不可混用其他校样的放行记录');
    }
  }
  const ordered = full.gate.packetIds.map(id => {
    const packet = plan.packets.find(item => item.id === id);
    if (!packet) throw new Error('放行记录引用了未知分包');
    return {
      id,
      phase: packet.phase,
      units: packet.members.map(member => ({
        id: member.unit,
        hash: member.hash,
        source: member.source
      }))
    };
  });
  return {
    page: plan.page.id,
    stamp: plan.stamp,
    approvedAt: full.sample.trace.timeOrigin + full.sample.trace.sampledAt,
    ordered
  };
}
