import {mkdir, writeFile, mkdtemp, rename, rm} from 'node:fs/promises';
import path from 'node:path';
import {assetInventory, projectRoot, publication} from '../service/assets.js';

const target = path.resolve(process.argv[2] || path.join(projectRoot, '.build'));
const {assets, index} = await publication();
await mkdir(path.dirname(target), {recursive: true});
const stage = await mkdtemp(path.join(path.dirname(target), '.stylepacket-build-'));
try {
  for (const [href, asset] of assets) {
    const output = path.join(stage, href.slice(1));
    await mkdir(path.dirname(output), {recursive: true});
    await writeFile(output, asset.data);
  }
  // Overlay only owned files so a caller-supplied destination keeps its other contents.
  await mkdir(target, {recursive: true});
  for (const href of assets.keys()) {
    const output = path.join(target, href.slice(1));
    await mkdir(path.dirname(output), {recursive: true});
    await rename(path.join(stage, href.slice(1)), output);
  }
} finally {
  await rm(stage, {recursive: true, force: true});
}
console.log(JSON.stringify({edition: index.id, pages: index.pages.length, ...assetInventory(assets)}, null, 2));
