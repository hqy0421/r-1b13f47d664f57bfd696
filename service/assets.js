import {readdir, readFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {compileEdition} from '../packet/library.js';
import {digest} from '../packet/compose.js';

export const projectRoot = fileURLToPath(new URL('../', import.meta.url));

const mediaTypes = new Map([
  ['.js', 'text/javascript; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.html', 'text/html; charset=utf-8']
]);

async function addDirectory(assets, root, directory) {
  const entries = await readdir(path.join(root, directory), {withFileTypes: true});
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const relative = directory + '/' + entry.name;
    if (entry.isDirectory()) {
      await addDirectory(assets, root, relative);
      continue;
    }
    const type = mediaTypes.get(path.extname(entry.name));
    if (entry.isFile() && type) {
      const data = await readFile(path.join(root, relative));
      assets.set('/' + relative, {type, data});
    }
  }
}

export async function publication(root = projectRoot) {
  const {index, assets} = await compileEdition(path.join(root, 'edition'));
  for (const dir of ['desk', 'runtime', 'evidence', 'release']) {
    await addDirectory(assets, root, dir);
  }
  const shell = assets.get('/desk/index.html');
  if (!shell) throw new Error('缺少校样台入口');
  assets.set('/index.html', shell);
  for (const [url, asset] of assets) {
    asset.etag = '"' + digest(asset.data) + '"';
    asset.immutable = /^\/(sheets|units)\/.+\.[\da-f]{16}\.css$/.test(url);
  }
  return {assets, index};
}

export function assetInventory(assets) {
  let totalBytes = 0;
  const byType = new Map();
  for (const [name, asset] of assets) {
    if (name === '/desk/index.html') continue;
    const group = name.startsWith('/sheets/') ? 'packets' : asset.type.split(';')[0];
    const row = byType.get(group) ?? {files: 0, bytes: 0};
    row.files++;
    row.bytes += asset.data.byteLength;
    totalBytes += asset.data.byteLength;
    byType.set(group, row);
  }
  return {totalBytes, groups: Object.fromEntries(byType)};
}
