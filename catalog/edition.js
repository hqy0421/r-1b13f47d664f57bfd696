import {cssFile, fields, integer, keyOf, line, sequence, unique} from './fields.js';
import {readPage} from './page.js';

function readUnit(input, index) {
  const path = 'units.' + index;
  fields(input, ['id', 'label', 'owner', 'file'], path);
  return {
    id: keyOf(input.id, path + '.id'),
    label: line(input.label, path + '.label'),
    owner: line(input.owner, path + '.owner'),
    file: cssFile(input.file, path + '.file')
  };
}

export function readEdition(input) {
  fields(input, ['format', 'id', 'title', 'imprint', 'units', 'pages'], 'edition');
  integer(input.format, 1, 1, 'format');
  const units = sequence(input.units, 'units').map(readUnit);
  unique(units, u => u.id, 'units');
  unique(units, u => u.file, 'units');
  const byId = new Map(units.map(unit => [unit.id, unit]));
  const pages = sequence(input.pages, 'pages', {max: 48})
    .map((page, index) => readPage(page, byId, 'pages.' + index));
  unique(pages, page => page.id, 'pages');
  return {
    format: 1,
    id: keyOf(input.id, 'id'),
    title: line(input.title, 'title'),
    imprint: line(input.imprint, 'imprint'),
    units, pages
  };
}

export function editionIndex(edition, plans) {
  const uses = new Map(edition.units.map(unit => [unit.id, []]));
  const pages = edition.pages.map(page => {
    const plan = plans.get(page.id);
    for (const entry of page.order) {
      uses.get(entry.unit).push({page: page.id, phase: entry.phase});
    }
    return {
      id: page.id,
      title: page.title,
      description: page.description,
      width: page.width,
      height: page.height,
      firstBytes: plan.packets[0].bytes,
      totalBytes: plan.packets.reduce((total, packet) => total + packet.bytes, 0),
      unitCount: page.order.length,
      witnessCount: page.witnesses.length,
      href: '/edition/pages/' + page.id + '.json'
    };
  });
  return {
    id: edition.id,
    title: edition.title,
    imprint: edition.imprint,
    pages,
    units: edition.units.map(unit => ({...unit, uses: uses.get(unit.id)}))
  };
}
