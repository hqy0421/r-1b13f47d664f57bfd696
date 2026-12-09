import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {publication, projectRoot} from '../service/assets.js';
import {listenLocal} from '../service/http.js';
import {parseArchive} from './archive-reader.js';
import {launchBrowser, poll} from './cdp.js';

const output = process.env.STYLEPACKET_EVIDENCE;
const {assets} = await publication();
const adverse = new Map(assets);
const adversePlan = JSON.parse(assets.get('/edition/pages/cover.json').data);
const firstHref = adversePlan.packets[0].href;
const original = assets.get(firstHref);
const changed = Buffer.concat([original.data, Buffer.from('\n.cover .headline { color: rgb(180, 40, 20); }\n')]);
adverse.set(firstHref, {...original, data: changed, etag: '"demo-alternate"'});

const compiled = new Map();
const build = path.join(projectRoot, '.build');
for (const [href, headers] of assets) {
  compiled.set(href, {...headers, data: await readFile(path.join(build, href.slice(1)))});
}
const server = await listenLocal(compiled);
const alternate = await listenLocal(adverse);
let browser;
let offline;
try {
  browser = await launchBrowser(projectRoot);
  const {client} = browser;
  await client.send('Page.enable');
  await client.send('Network.enable');
  await client.send('Runtime.enable');
  await client.send('Network.setCacheDisabled', {cacheDisabled: true});
  await client.send('Page.navigate', {url: server.origin});
  await poll(() => client.run('window.stylePacket?.desk.current?.state === "first-ready"'), 'cover first gate');

  const first = await client.run('stylePacket.desk.current.first.sample');
  assert.deepEqual(first.sheets.map(row => row.id), ['cover/first']);
  assert.equal(first.trace.requests.length, 1);
  assert.ok(first.sheets[0].readable && first.sheets[0].rules.length > 0);
  assert.equal(first.markers.find(row => row.marker === 'headline').actual, 'rgb(43, 84, 61)');
  assert.equal(await client.run('stylePacket.desk.current.frame.style.visibility'), 'visible');
  assert.equal(await client.run('document.querySelector("#download").disabled'), true);

  async function picture(name) {
    const clip = await client.run(`(() => {
      const frame = stylePacket.desk.current.frame;
      const bounds = frame.getBoundingClientRect();
      const stage = document.querySelector('#stage').getBoundingClientRect();
      const left = Math.max(bounds.left, stage.left);
      return {x: left + scrollX, y: bounds.top + scrollY,
        width: Math.min(bounds.right, stage.right) - left, height: bounds.height, scale: 1};
    })()`);
    const {data} = await client.send('Page.captureScreenshot', {
      format: 'png', fromSurface: true, captureBeyondViewport: true, clip
    });
    const png = Buffer.from(data, 'base64');
    if (output) {
      await mkdir(output, {recursive: true});
      await writeFile(path.join(output, name + '.png'), png);
    }
    return {
      sha256: createHash('sha256').update(png).digest('hex'),
      width: png.readUInt32BE(16),
      height: png.readUInt32BE(20),
      file: output ? name + '.png' : null
    };
  }

  const firstImage = await picture('cover-first');
  await client.run('document.querySelector("#marker-toolbar button").click()');
  await poll(() => client.run('!!document.querySelector("#stage .marked-rect")'), 'witness overlay');
  assert.match(await client.run('document.querySelector("#marker-details").textContent'), /rgb\(43, 84, 61\)/);
  await client.run('document.querySelector("#marker-toolbar button").click()');
  await poll(() => client.run('!document.querySelector("#stage .marked-rect")'), 'remove witness overlay');
  await client.run(`(() => {
    document.querySelector('#omission-controls select').value = 'cover';
    document.querySelector('#omission-controls button').click();
  })()`);
  await poll(() => client.run('document.querySelector("#omission-report strong")?.textContent === "撤用后约定不成立"'), 'style-unit omission');
  await client.run('document.querySelector("#source-controls button").click()');
  await poll(() => client.run('!!document.querySelector("#source-report .source-lines")'), 'packet source line panel');
  await client.run('document.querySelector("#finish").click()');
  await poll(() => client.run('stylePacket.desk.current.state === "approved"'), 'cover full gate');
  const full = await client.run('stylePacket.desk.current.full.sample');
  assert.deepEqual(full.sheets.map(row => row.id), ['cover/first', 'cover/full']);
  assert.equal(full.trace.requests.length, 2);
  assert.equal(full.markers.find(row => row.marker === 'headline').actual, 'rgb(54, 92, 69)');
  const fullImage = await picture('cover-full');
  assert.notEqual(firstImage.sha256, fullImage.sha256);

  await client.run('document.querySelector("#replay").click()');
  const replay = await poll(() => client.run(
    'stylePacket.desk.current.state === "replayed" && stylePacket.desk.current.replay'), 'sample replay');
  assert.deepEqual(replay.sample.markers.map(row => row.actual), full.markers.map(row => row.actual));
  assert.equal(await client.run('document.querySelector("#download").disabled'), false);

  await client.run(`(async () => {
    await stylePacket.navigate('feature');
    await stylePacket.desk.finish();
    await stylePacket.desk.replay();
  })()`);
  const feature = await client.run('stylePacket.desk.current.record()');
  assert.equal(feature.state, 'replayed');
  assert.equal(feature.full.sample.markers[0].actual, 'rgb(132, 85, 55)');

  await client.run(`Promise.all([stylePacket.navigate('cover'), stylePacket.navigate('archive')])
    .then(() => null)`);
  const archive = await client.run('stylePacket.desk.current.record()');
  assert.equal(archive.page, 'archive');
  assert.equal(archive.state, 'first-ready');
  assert.equal(archive.first.sample.page, 'archive');
  assert.notEqual(archive.first.sample.trace.timeOrigin, first.trace.timeOrigin);
  assert.equal(await client.run('document.querySelectorAll("#stage iframe").length'), 1);

  await client.run('document.querySelector("#batch").click()');
  const batch = await poll(() => client.run(
    'stylePacket.review.state === "complete" && stylePacket.review.snapshot()'), 'issue review');
  assert.deepEqual(batch.counts, {approved: 3, held: 0, error: 0});
  assert.equal(await client.run('document.querySelector("#download-issue").disabled'), false);
  const packageBytes = await client.run('Array.from(stylePacket.review.export().bytes)');
  const files = parseArchive(packageBytes);
  const manifest = JSON.parse(files.get('manifest.json'));
  assert.equal(manifest.pages.length, 3);
  for (const page of manifest.pages) {
    assert.match(files.get(page.file), /data-edition-stamp/);
    assert.equal(page.packets.length, 2);
  }
  if (output) await writeFile(path.join(output, 'winter-12-proofs.zip'), Buffer.from(packageBytes));

  const paints = await client.run('performance.getEntriesByType("paint").map(entry => entry.toJSON())');
  assert.ok(paints.some(entry => entry.name === 'first-contentful-paint'));
  const network = client.events.filter(row => row.method === 'Network.responseReceived')
    .map(row => row.params.response)
    .filter(row => row.url.includes('/sheets/'))
    .map(row => ({url: row.url, status: row.status, mimeType: row.mimeType, protocol: row.protocol}));
  assert.ok(network.length >= 6 && network.every(row => row.status === 200 && row.mimeType === 'text/css'));

  await client.send('Page.navigate', {url: alternate.origin});
  const refused = await poll(() => client.run(
    'window.stylePacket?.desk.current?.state === "held" && stylePacket.desk.current.first.gate'), 'edited first sample hold');
  assert.equal(refused.pass, false);
  assert.ok(refused.problems.some(problem => problem.kind === 'marker'));
  assert.equal(await client.run('stylePacket.desk.current.frame.style.visibility'), 'hidden');
  assert.equal(await client.run('document.querySelector("#finish").disabled'), true);
  const exceptions = client.events.filter(event => event.method === 'Runtime.exceptionThrown');
  assert.deepEqual(exceptions, []);

  offline = await mkdtemp(path.join(projectRoot, '.proof-test-'));
  const proofFile = path.join(offline, 'cover.html');
  const released = manifest.pages.find(page => page.id === 'cover');
  await writeFile(proofFile, files.get(released.file));
  await client.send('Network.emulateNetworkConditions', {
    offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0
  });
  await client.send('Page.navigate', {url: pathToFileURL(proofFile).href});
  const offlineProof = await poll(() => client.run(`(() => {
    const marker = document.querySelector('[data-proof="headline"]');
    if (location.protocol !== 'file:' || !marker) return null;
    return {
      protocol: location.protocol,
      color: getComputedStyle(marker).color,
      sheets: Array.from(document.styleSheets, sheet => sheet.ownerNode.dataset.packet),
      networkRequests: performance.getEntriesByType('resource').length
    };
  })()`), 'opening the published cover with network offline');
  assert.deepEqual(offlineProof, {
    protocol: 'file:', color: 'rgb(54, 92, 69)', sheets: ['cover/first', 'cover/full'],
    networkRequests: 0
  });

  const evidence = {
    capturedAt: new Date().toISOString(),
    os: process.platform,
    node: process.version,
    chromium: browser.version.Browser,
    executable: browser.executable,
    transport: '本机回环 HTTP / 本机 Chromium CDP；正向用 .build 静态产物',
    cases: ['首屏包和真实计算样式', '标记定位、试撤对照与原文定位', '完整包覆盖和样张复查',
      '换页与超越旧导航', '三页整期复查与 ZIP 解包', 'CSS 响应 200 但颜色见证不符仍留校',
      '离线打开从整期包解出的封面'],
    first: {sample: first, screenshot: firstImage},
    full: {sample: full, screenshot: fullImage},
    replay: {pass: replay.pass, filename: replay.filename, bytes: replay.bytes},
    navigation: {feature: feature.state, archive: archive.state, archiveTrace: archive.first.sample.trace},
    batch,
    negative: refused,
    offline: offlineProof,
    paints,
    network
  };
  if (output) await writeFile(path.join(output, 'chromium.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({
    browser: evidence.chromium,
    cases: evidence.cases.length,
    firstRequests: first.trace.summary.count,
    firstTransfer: first.trace.summary.transfer,
    fullRequests: full.trace.summary.count,
    fullTransfer: full.trace.summary.transfer,
    paints: paints.map(row => [row.name, row.startTime]),
    archivedPages: manifest.pages.length,
    cssResponses: network.length,
    negativeGate: refused.pass
  }, null, 2));
} finally {
  await Promise.all([server.close(), alternate.close(), browser?.close()]);
  if (offline) await rm(offline, {recursive: true, force: true});
}
