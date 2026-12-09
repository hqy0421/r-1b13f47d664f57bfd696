import {publicationZip} from './archive.js';

function urlText(value) {
  const text = String(value);
  return text.replace(/[&<>"']/g, symbol => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;'
  })[symbol]);
}

function pageManifest(entry, editionPage) {
  const {ticket, proof, replay} = entry;
  if (!replay?.pass || replay.filename !== proof.filename ||
      replay.sample.stamp !== ticket.stamp || ticket.page !== editionPage.id) {
    throw new Error(editionPage.title + ' 缺少一致的成品复查');
  }
  const file = 'pages/' + proof.filename;
  const packets = [];
  let cursor = 0;
  for (const group of ticket.ordered) {
    const units = [];
    for (const unit of group.units) {
      const revision = proof.listing[cursor++];
      if (revision?.packet !== group.id || revision.unit !== unit.id ||
          revision.hash !== unit.hash) {
        throw new Error(editionPage.title + ' 的装版顺位与成品不符');
      }
      units.push({id: unit.id, sha256: unit.hash});
    }
    packets.push({id: group.id, role: group.role, phase: group.phase, units});
  }
  if (cursor !== proof.listing.length) throw new Error('付印样张存在无归属单元');
  return {
    id: editionPage.id,
    title: editionPage.title,
    file,
    bytes: proof.bytes,
    plan: ticket.stamp,
    packets
  };
}

function issueIndex(index, pages) {
  const links = pages.map(page => {
    const href = urlText(page.file);
    return '        <li><a href="' + href + '">' + urlText(page.title) + '</a></li>';
  });
  const title = urlText(index.title);
  return [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '  <head>',
    '    <meta charset="utf-8">',
    '    <meta name="viewport" content="width=device-width, initial-scale=1">',
    '    <title>' + title + '</title>',
    '    <style>body{max-width:42rem;margin:3rem auto;padding:0 1rem;font:16px/1.6 system-ui;color:#243c31}',
    '    a{color:#355d44}li{margin:.6rem 0}header{border-bottom:1px solid #bfcabd}</style>',
    '  </head>',
    '  <body>',
    '    <header><h1>' + title + '</h1><p>' + urlText(index.imprint) + '</p></header>',
    '    <main>',
    '      <h2>付印样张</h2>',
    '      <ol>',
    ...links,
    '      </ol>',
    '      <p><a href="manifest.json">样张及样式单元清单</a></p>',
    '    </main>',
    '  </body>',
    '</html>',
    ''
  ].join('\n');
}

export function makeIssueArchive(index, entries) {
  if (entries.size !== index.pages.length) throw new Error('整期仍有版面未通过成品复查');
  const pages = [];
  const files = [];
  for (const page of index.pages) {
    const entry = entries.get(page.id);
    if (!entry) throw new Error('缺少 ' + page.title + ' 的成品');
    const approved = pageManifest(entry, page);
    pages.push(approved);
    files.push({name: approved.file, content: entry.proof.html});
  }
  const manifest = {
    format: 1,
    edition: index.id,
    title: index.title,
    pages
  };
  const bytes = publicationZip([
    {name: 'index.html', content: issueIndex(index, pages)},
    {name: 'manifest.json', content: JSON.stringify(manifest, null, 2) + '\n'},
    ...files
  ]);
  return {filename: index.id + '-proofs.zip', bytes, manifest};
}
