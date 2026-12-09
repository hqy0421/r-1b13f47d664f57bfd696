// 在分包计划内按 id 查找主包或备用版（浏览器端不依赖编译期 packet 模块）。
export function packetById(plan, id) {
  return plan.packets.find(packet => packet.id === id) ??
    plan.fallbacks.find(packet => packet.id === id) ?? null;
}

export function phasePackets(plan, phase) {
  // 完整阶段的采样含首屏+延后全部主包；首屏阶段只含首屏包。
  return plan.packets.filter(packet => phase === 'full' || packet.phase === 'first');
}

// 当前阶段需要核对的主包（完整阶段含已装入的首屏包，首屏阶段只看首屏包）。
function packetsForStage(plan, phase) {
  return plan.packets.filter(packet => phase === 'full' || packet.phase === phase);
}

// 每个阶段实际生效的包：主包正常时只认主包；主包下载失败而备用版装入成功时认备用版。
// 完整阶段的回执含首屏+延后全部装入记录，故按阶段在全部已装入回执中定位生效包。
export function effectivePackets(plan, sample) {
  const loaded = new Map(
    sample.trace.receipts
      .filter(row => row.status === 'loaded')
      .map(row => [row.phase, row.id])
  );
  const expected = [];
  for (const packet of packetsForStage(plan, sample.phase)) {
    const activeId = loaded.get(packet.phase);
    if (activeId && activeId !== packet.id) {
      const backup = packetById(plan, activeId);
      if (backup?.role === 'fallback' && backup.phase === packet.phase) {
        expected.push(backup);
        continue;
      }
    }
    expected.push(packet);
  }
  return expected;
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
    if (row && row.status === 'match' && row.actual === value) continue;
    problems.push({
      kind: 'marker',
      key,
      message: witness.marker + ' 的 ' + witness.property + ' 需要 ' + value +
        '，实得 ' + (row ? (row.actual ?? row.status) : '未采样')
    });
  }
}

export function decideGate(plan, sample) {
  const problems = [];
  const expected = effectivePackets(plan, sample);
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
    if (packet.role === 'fallback') {
      // 备用版必须登记并实际编入主包该阶段的全部必需单元（同顺位覆盖在编译期校验）。
      const required = packet.requiredUnits ?? [];
      const memberUnits = new Set(packet.members.map(member => member.unit));
      if (!required.length || required.length !== packet.members.length ||
          packet.members.some((member, index) => !memberUnits.has(member.unit) ||
            member.hash == null)) {
        problems.push({
          kind: 'fallback-required',
          key: packet.id,
          message: '备用版未按同顺位覆盖全部必需单元 ' + required.join('、')
        });
      }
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
  // 付印顺位按各阶段实际放行的包拼接：首屏（可能为备用版）+ 完整阶段，复查不得换回主版。
  // 完整 gate 也含首屏主包，因此完整阶段只补入延后（full）阶段独有的包。
  const packetIds = [
    ...first.gate.packetIds,
    ...full.gate.packetIds.filter(id => packetById(plan, id)?.phase === 'full')
  ];
  const ordered = packetIds.map(id => {
    const packet = packetById(plan, id);
    if (!packet) throw new Error('放行记录引用了未知分包');
    return {
      id,
      role: packet.role,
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
