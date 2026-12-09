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
      id: packet.id, href: packet.href, status: 'loaded'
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
