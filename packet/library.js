import {readFile} from 'node:fs/promises';
import path from 'node:path';
import {readEdition, editionIndex} from '../catalog/edition.js';
import {digest, makePlan, normalizeSheet} from './compose.js';
import {verifyComposition} from './line-map.js';

function jsonAsset(value) {
  return {
    type: 'application/json; charset=utf-8',
    data: Buffer.from(JSON.stringify(value))
  };
}

function sheetAsset(css) {
  return {type: 'text/css; charset=utf-8', data: Buffer.from(css)};
}

export async function compileEdition(directory) {
  const inputPath = path.join(directory, 'edition.json');
  let raw;
  try {
    raw = JSON.parse(await readFile(inputPath, 'utf8'));
  } catch (error) {
    throw new Error('无法读取版次 ' + inputPath, {cause: error});
  }
  const edition = readEdition(raw);
  const library = new Map();
  const assets = new Map();
  for (const unit of edition.units) {
    const text = await readFile(path.join(directory, unit.file), 'utf8');
    const css = normalizeSheet(text, unit.file);
    const hash = digest(css);
    const source = '/units/' + unit.id + '.' + hash.slice(0, 16) + '.css';
    library.set(unit.id, {...unit, source, hash, css});
    assets.set(source, sheetAsset(css));
  }
  const plans = new Map();
  for (const page of edition.pages) {
    const {plan, sheets} = makePlan(page, library);
    plan.composition = verifyComposition(plan, sheets, library);
    for (const [href, css] of sheets) {
      assets.set(href, sheetAsset(css));
    }
    plans.set(page.id, plan);
    assets.set('/edition/pages/' + page.id + '.json', jsonAsset(plan));
  }
  const index = editionIndex(edition, plans);
  assets.set('/edition/index.json', jsonAsset(index));
  return {index, plans, assets};
}
