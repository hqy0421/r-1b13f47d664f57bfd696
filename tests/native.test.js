import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {readEdition} from '../catalog/edition.js';
import {publication} from '../service/assets.js';
import {listenLocal} from '../service/http.js';
import {digest, normalizeSheet} from '../packet/compose.js';
import {transferSummary} from '../evidence/timing.js';
import {linesForPacket} from '../evidence/checkpoint.js';
import {assessContribution} from '../evidence/contribution.js';
import {decideGate, approveProof} from '../release/gates.js';
import {summarizeBatch} from '../release/batch.js';
import {parseArchive} from './archive-reader.js';
import {crc32, publicationZip} from '../release/archive.js';
import {makeHandoff} from '../evidence/handoff.js';

const edition = JSON.parse(await readFile(new URL('../edition/edition.json', import.meta.url)));
const dist = await publication(fileURLToPath(new URL('../', import.meta.url)));
const cover = JSON.parse(dist.assets.get('/edition/pages/cover.json').data);

test('版稿标记必须单义，首屏必须为有序前缀', () => {
  assert.equal(readEdition(edition).pages.length, 3);
  const duplicate = structuredClone(edition);
  duplicate.pages[0].tree.marker = 'headline';
  assert.throws(() => readEdition(duplicate), /重名排版标记/);
  const outOfOrder = structuredClone(edition);
  outOfOrder.pages[0].order.reverse();
  assert.throws(() => readEdition(outOfOrder), /连续前缀/);
});

test('编译生成固定阶段顺序、内容地址及准确成员字节', () => {
  assert.deepEqual(cover.packets.map(packet => packet.phase), ['first', 'full']);
  for (const [i, packet] of cover.packets.entries()) {
    const css = dist.assets.get(packet.href).data;
    assert.equal(css.length, packet.bytes);
    assert.equal(digest(css), packet.hash);
    assert.equal(cover.composition[i].bytes, packet.bytes);
    assert.ok(packet.href.includes(packet.hash.slice(0, 16)));
    for (const member of packet.members) {
      const original = dist.assets.get(member.source).data;
      assert.equal(digest(original), member.hash);
      assert.deepEqual(css.subarray(member.offset, member.offset + member.bytes), original);
      const origin = linesForPacket(packet, member.firstLine);
      assert.equal(origin.file, member.file);
      assert.equal(origin.line, 1);
    }
    assert.equal(linesForPacket(packet, packet.members.at(-1).lastLine + 1), null);
  }
});

test('归一化保证归档与响应使用同一套内容', () => {
  assert.equal(normalizeSheet('\uFEFF  p {}\r\n', 'base.css'), 'p {}\n');
  assert.throws(() => normalizeSheet('\n', 'empty.css'), /空/);
  assert.throws(() => normalizeSheet('@import "parts.css";', 'base.css'), /直接并入/);
});

test('回环资源携带正确的类型、缓存及条件请求语义', async () => {
  const service = await listenLocal(dist.assets);
  try {
    const url = service.origin + cover.packets[0].href;
    const response = await fetch(url);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /^text\/css/);
    assert.match(response.headers.get('cache-control'), /immutable/);
    assert.equal((await response.arrayBuffer()).byteLength, cover.packets[0].bytes);
    const etag = response.headers.get('etag');
    const recheck = await fetch(url, {headers: {'if-none-match': etag}});
    assert.equal(recheck.status, 304);
    const head = await fetch(url, {method: 'HEAD'});
    assert.equal(head.headers.get('content-length'), String(cover.packets[0].bytes));
    assert.equal(await head.text(), '');
    assert.equal((await fetch(service.origin + '/missing')).status, 404);
    assert.equal((await fetch(url, {method: 'POST'})).status, 405);
  } finally {
    await service.close();
  }
});

test('重叠请求按区间并集计成本，空窗可见', () => {
  const result = transferSummary([
    {start: 9, end: 12, transfer: 10, decoded: 5},
    {start: 0, end: 4, transfer: 20, decoded: 15},
    {start: 2, end: 6, transfer: 0, decoded: 8}
  ]);
  assert.deepEqual(result, {count: 3, busy: 9, span: 12, idle: 3, transfer: 30, decoded: 28});
});

function fakeStage(phase) {
  const packets = cover.packets.filter(packet => phase === 'full' || packet.phase === phase);
  const sample = {
    page: 'cover',
    stamp: cover.stamp,
    phase,
    sheets: packets.map(packet => ({
      id: packet.id, href: packet.href, readable: true, disabled: false, mediaMatches: true, rules: [{}]
    })),
    trace: {timeOrigin: 0, sampledAt: 3, requests: [], paints: [], receipts: packets.map(packet => ({
      id: packet.id, href: packet.href, phase: packet.phase, status: 'loaded'
    }))},
    markers: cover.page.witnesses.map(row => ({
      marker: row.marker, property: row.property, expected: row[phase], actual: row[phase], status: 'match'
    }))
  };
  return {sample, gate: decideGate(cover, sample)};
}

test('仅有下载或页号相同，都不能取得付印授权', () => {
  const first = fakeStage('first');
  const full = fakeStage('full');
  assert.deepEqual(approveProof(cover, first, full).ordered.map(p => p.id), ['cover/first', 'cover/full']);
  assert.throws(() => approveProof(cover, first, null), /完整放行/);
  full.sample.sheets.reverse();
  assert.equal(decideGate(cover, full.sample).problems[0].kind, 'order');
  full.sample.sheets.reverse();
  full.sample.markers[0].status = 'different';
  assert.equal(decideGate(cover, full.sample).problems[0].kind, 'marker');
  full.sample.markers.pop();
  assert.equal(decideGate(cover, full.sample).problems.filter(problem => problem.kind === 'marker').length, 2);
  full.sample.stamp = 'another-plan';
  assert.throws(() => approveProof(cover, first, full), /混用/);
});

test('交接材料保留阶段时钟并拒收混合版次', () => {
  const first = fakeStage('first');
  const full = fakeStage('full');
  full.sample.trace.timeOrigin = 20;
  const record = {
    page: 'cover', title: '封面', serial: 7, state: 'approved', events: [], first, full
  };
  const notes = makeHandoff(record);
  assert.equal(notes.document.first.sampledAt, 3);
  assert.equal(notes.document.full.sampledAt, 23);
  assert.equal(JSON.parse(notes.body).first.checks[0].observed, 'rgb(43, 84, 61)');
  full.sample.stamp = 'another-edition';
  assert.throws(() => makeHandoff(record), /跨越/);
});

test('撤用判断区分坏对照、约定丢失及只改变布局', () => {
  const markers = [{marker: 'headline', property: 'color', actual: 'green',
    status: 'match', rect: {x: 1, y: 1, width: 5, height: 5}}];
  const control = {markers};
  assert.equal(assessContribution(control, control).decision, 'within-contract');
  assert.equal(assessContribution(control, {markers: []}).decision, 'required');
  const moved = structuredClone(control);
  moved.markers[0].rect.x++;
  assert.equal(assessContribution(control, moved).decision, 'layout-change');
  assert.equal(assessContribution({markers: []}, control).decision, 'invalid-control');
});

test('备用版只服务首屏，且必须按同顺位覆盖全部必需单元', () => {
  const valid = readEdition(edition).pages.find(page => page.id === 'cover');
  assert.ok(valid.fallback);
  assert.equal(valid.fallback.phase, 'first');
  assert.deepEqual(valid.fallback.requiredUnits, ['paper', 'cover']);
  assert.deepEqual(valid.fallback.order.map(entry => entry.unit),
    ['paper-standby', 'cover-standby']);

  const notFirst = structuredClone(edition);
  notFirst.pages[0].fallback.phase = 'full';
  notFirst.pages[0].fallback.order = notFirst.pages[0].fallback.order.map(entry => ({...entry, phase: 'full'}));
  assert.throws(() => readEdition(notFirst), /可选项为 first/);

  const missingUnit = structuredClone(edition);
  missingUnit.pages[0].fallback.order.shift();
  assert.throws(() => readEdition(missingUnit), /同顺位/);

  const latePhase = structuredClone(edition);
  latePhase.pages[0].fallback.order[1].phase = 'full';
  assert.throws(() => readEdition(latePhase), /备用版只服务 first 阶段/);

  const noFallback = readEdition(edition).pages.find(page => page.id === 'feature');
  assert.equal(noFallback.fallback, null);
});

test('备用包独立编址，主包正常的计划与基线保持同一组主包', () => {
  const fallback = cover.fallbacks.find(packet => packet.role === 'fallback');
  assert.equal(fallback.id, 'cover/first-backup');
  assert.equal(fallback.phase, 'first');
  assert.deepEqual(fallback.requiredUnits, ['paper', 'cover']);
  const css = dist.assets.get(fallback.href).data;
  assert.equal(digest(css), fallback.hash);
  assert.ok(/\/sheets\/cover-first-backup\.[\da-f]{16}\.css$/.test(fallback.href));
  assert.deepEqual(cover.packets.map(packet => packet.id), ['cover/first', 'cover/full']);
  // 没有备用版的页面不产生任何备用包。
  const feature = JSON.parse(dist.assets.get('/edition/pages/feature.json').data);
  assert.deepEqual(feature.fallbacks, []);
});

test('备用版生效顺位进入放行与付印单，主包正常时不启用备用版', async () => {
  const fallback = cover.fallbacks[0];
  const first = fakeStage('first');
  // 正常首屏：回执与样式表都只含主包。
  assert.deepEqual(decideGate(cover, first.sample).packetIds, ['cover/first']);

  // 模拟主包下载失败、备用版装入成功后的采样。
  const rescued = structuredClone(first.sample);
  rescued.sheets = [{
    id: fallback.id, href: fallback.href, readable: true, disabled: false,
    mediaMatches: true, rules: [{}]
  }];
  rescued.trace.receipts = [
    {id: 'cover/first', href: cover.packets[0].href, phase: 'first', status: 'failed'},
    {id: fallback.id, href: fallback.href, phase: 'first', status: 'loaded'}
  ];
  const rescuedGate = decideGate(cover, rescued);
  assert.deepEqual(rescuedGate.packetIds, [fallback.id]);
  assert.equal(rescuedGate.pass, true);

  // 备用版缺少必需单元时即使有可用规则也留校。
  const shrunken = structuredClone(cover);
  shrunken.fallbacks[0].members = shrunken.fallbacks[0].members.slice(0, 1);
  assert.ok(decideGate(shrunken, rescued).problems.some(p => p.kind === 'fallback-required'));

  // 完整阶段的回执跨阶段累积：首屏备用版 + 延后主包，gate 必须沿用备用版而非换回主版。
  const rescuedFull = structuredClone(fakeStage('full').sample);
  rescuedFull.sheets = [
    {id: fallback.id, href: fallback.href, readable: true, disabled: false, mediaMatches: true, rules: [{}]},
    rescuedFull.sheets.find(sheet => sheet.id === 'cover/full')
  ];
  rescuedFull.trace.receipts = [
    {id: 'cover/first', href: cover.packets[0].href, phase: 'first', status: 'failed'},
    {id: fallback.id, href: fallback.href, phase: 'first', status: 'loaded'},
    {id: 'cover/full', href: cover.packets[1].href, phase: 'full', status: 'loaded'}
  ];
  const rescuedFullGate = decideGate(cover, rescuedFull);
  assert.deepEqual(rescuedFullGate.packetIds, [fallback.id, 'cover/full']);
  assert.equal(rescuedFullGate.pass, true);

  // 付印单按实际生效顺序保留备用版，且不允许引用未装入的主包。
  const full = fakeStage('full');
  const ticket = approveProof(cover, {sample: rescued, gate: rescuedGate}, full);
  assert.deepEqual(ticket.ordered.map(group => group.id), [fallback.id, 'cover/full']);
  assert.equal(ticket.ordered[0].role, 'fallback');
  assert.deepEqual(ticket.ordered[0].units.map(unit => unit.id),
    ['paper-standby', 'cover-standby']);

  const service = await listenLocal(dist.assets);
  try {
    const backupResponse = await fetch(service.origin + fallback.href);
    assert.equal(backupResponse.status, 200);
  } finally {
    await service.close();
  }
});

test('整期必须逐页通过，付印包可独立解析', () => {
  assert.equal(summarizeBatch([], 3).publishable, false);
  assert.equal(summarizeBatch([{disposition: 'held', firstTransfer: 31}], 1).publishable, false);
  assert.equal(summarizeBatch([{disposition: 'approved', fullTransfer: 10, bytes: 53}], 1).exported, 53);
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
  const content = [
    {name: 'index.html', content: '索引'},
    {name: 'pages/cover.html', content: '样张'}
  ];
  const files = parseArchive(publicationZip(content));
  assert.deepEqual([...files.keys()], content.map(file => file.name));
  assert.equal(files.get('pages/cover.html'), '样张');
  assert.throws(() => publicationZip([...content, content[0]]), /重名/);
});
