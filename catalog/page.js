import {
  EditionError, fields, integer, keyOf, line, oneOf, record, sequence, unique
} from './fields.js';

const tags = [
  'article', 'header', 'main', 'footer', 'aside', 'section', 'nav',
  'h1', 'h2', 'h3', 'p', 'span', 'small', 'strong', 'em', 'ol', 'ul', 'li',
  'blockquote', 'figure', 'figcaption', 'div', 'time'
];

function readNode(input, location, markers, depth, count) {
  if (depth > 12 || ++count.total > 600) {
    throw new EditionError(location, '版心节点超出容量');
  }
  fields(input, ['tag', 'classes', 'marker', 'text', 'children'], location);
  const tag = oneOf(input.tag, tags, location + '.tag');
  const classes = sequence(input.classes ?? [], location + '.classes', {min: 0, max: 12})
    .map((name, i) => keyOf(name, location + '.classes.' + i));
  const node = {tag, classes: unique(classes, name => name, location), children: []};
  if (input.text !== undefined) {
    node.text = line(input.text, location + '.text', 2400);
  }
  if (input.marker !== undefined) {
    node.marker = keyOf(input.marker, location + '.marker');
    if (markers.has(node.marker)) {
      throw new EditionError(location, '重名排版标记 ' + node.marker);
    }
    markers.add(node.marker);
  }
  if (input.children !== undefined) {
    node.children = sequence(input.children, location + '.children', {min: 0})
      .map((child, index) => readNode(child, location + '.' + index, markers, depth + 1, count));
  }
  return node;
}

function readWitness(input, location, markers) {
  fields(input, ['marker', 'property', 'first', 'full'], location);
  const marker = keyOf(input.marker, location);
  if (!markers.has(marker)) {
    throw new EditionError(location, '版稿缺少标记 ' + marker);
  }
  const property = line(input.property, location + '.property');
  if (!/^[-a-z]+$/.test(property)) {
    throw new EditionError(location, '需要 CSS 属性名');
  }
  const witness = {marker, property};
  for (const phase of ['first', 'full']) {
    if (input[phase] !== undefined) {
      witness[phase] = line(input[phase], location + '.' + phase);
    }
  }
  if (!witness.first && !witness.full) {
    throw new EditionError(location, '至少登记一个采样阶段');
  }
  return witness;
}

function readOrder(input, units, location, {fallback = false} = {}) {
  const order = sequence(input, location).map((entry, i) => {
    const path = location + '.' + i;
    fields(entry, ['unit', 'phase'], path);
    const unit = keyOf(entry.unit, path);
    if (!units.has(unit)) {
      throw new EditionError(path, '单元未登记 ' + unit);
    }
    return {unit, phase: oneOf(entry.phase, ['first', 'full'], path)};
  });
  unique(order, entry => entry.unit, location);
  if (!fallback && !order.some(entry => entry.phase === 'first')) {
    throw new EditionError(location, '每页需要首屏分包');
  }
  let late = false;
  for (const item of order) {
    if (late && item.phase === 'first') {
      throw new EditionError(location, '当前版次要求首屏单元构成连续前缀');
    }
    late ||= item.phase === 'full';
  }
  return order;
}

function readFallback(input, mainOrder, units, location) {
  const path = location + '.fallback';
  fields(input, ['phase', 'order'], path);
  const phase = oneOf(input.phase, ['first'], path + '.phase');
  const order = readOrder(input.order, units, path + '.order', {fallback: true});
  if (!order.length) {
    throw new EditionError(path + '.order', '备用版至少需要一个样式单元');
  }
  for (const entry of order) {
    if (entry.phase !== phase) {
      throw new EditionError(path, '备用版只服务 ' + phase + ' 阶段');
    }
  }
  const required = mainOrder.filter(entry => entry.phase === phase);
  if (order.length !== required.length) {
    throw new EditionError(path, '备用版需要按主包 ' + phase +
      ' 阶段的同顺位登记 ' + required.length + ' 个单元');
  }
  for (const [index, entry] of required.entries()) {
    if (order[index].phase !== entry.phase) {
      throw new EditionError(path + '.order.' + index,
        '备用版第 ' + (index + 1) + ' 顺位须对应必需单元 ' + entry.unit);
    }
  }
  return {phase, order, requiredUnits: required.map(entry => entry.unit)};
}

export function readPage(input, units, location) {
  fields(input, ['id', 'title', 'description', 'width', 'height', 'order', 'tree', 'witnesses', 'fallback'], location);
  const id = keyOf(input.id, location + '.id');
  const markers = new Set();
  const tree = readNode(input.tree, location + '.tree', markers, 0, {total: 0});
  const order = readOrder(input.order, units, location + '.order');
  const fallback = input.fallback === undefined
    ? null
    : readFallback(record(input.fallback, location + '.fallback'), order, units, location);
  const witnesses = sequence(input.witnesses, location + '.witnesses').map((w, i) =>
    readWitness(record(w, location), location + '.witnesses.' + i, markers));
  unique(witnesses, w => w.marker + ':' + w.property, location + '.witnesses');
  for (const stage of ['first', 'full']) {
    if (!witnesses.some(w => w[stage])) {
      throw new EditionError(location, stage + ' 阶段缺少排版约定');
    }
  }
  return {
    id,
    title: line(input.title, location + '.title'),
    description: line(input.description, location + '.description'),
    width: integer(input.width, 240, 2400, location + '.width'),
    height: integer(input.height, 160, 1800, location + '.height'),
    tree, order, fallback, witnesses
  };
}
