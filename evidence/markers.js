function number(value) {
  return Math.round(value * 100) / 100;
}

function geometry(node, win) {
  const rect = node.getBoundingClientRect();
  const width = Math.max(0, Math.min(win.innerWidth, rect.right) - Math.max(0, rect.left));
  const height = Math.max(0, Math.min(win.innerHeight, rect.bottom) - Math.max(0, rect.top));
  return {
    x: number(rect.x),
    y: number(rect.y),
    width: number(rect.width),
    height: number(rect.height),
    visibleWidth: number(width),
    visibleHeight: number(height),
    fraction: rect.width && rect.height
      ? number(width * height / (rect.width * rect.height))
      : 0
  };
}

export function sampleMarkers(doc, witnesses, phase) {
  const index = new Map();
  for (const node of doc.querySelectorAll('[data-proof]')) {
    const id = node.dataset.proof;
    const nodes = index.get(id) ?? [];
    nodes.push(node);
    index.set(id, nodes);
  }
  const win = doc.defaultView;
  const samples = [];
  const styles = new Map();
  for (const witness of witnesses) {
    const expected = witness[phase];
    if (expected === undefined) continue;
    const nodes = index.get(witness.marker) ?? [];
    const row = {
      marker: witness.marker,
      property: witness.property,
      expected,
      actual: null,
      count: nodes.length,
      rect: null,
      status: 'missing'
    };
    if (nodes.length > 1) {
      row.status = 'ambiguous';
    } else if (nodes.length === 1) {
      const node = nodes[0];
      let entry = styles.get(node);
      if (!entry) {
        entry = {style: win.getComputedStyle(node), rect: geometry(node, win)};
        styles.set(node, entry);
      }
      row.actual = entry.style.getPropertyValue(witness.property).trim();
      row.rect = entry.rect;
      row.status = row.actual === expected ? 'match' : 'different';
    }
    samples.push(row);
  }
  return samples;
}

export function viewportOf(doc) {
  const win = doc.defaultView;
  const root = doc.documentElement;
  return {
    width: win.innerWidth,
    height: win.innerHeight,
    pixelRatio: win.devicePixelRatio,
    scrollX: win.scrollX,
    scrollY: win.scrollY,
    contentWidth: root.scrollWidth,
    contentHeight: root.scrollHeight,
    media: {
      print: win.matchMedia('print').matches,
      dark: win.matchMedia('(prefers-color-scheme: dark)').matches,
      reducedMotion: win.matchMedia('(prefers-reduced-motion: reduce)').matches
    }
  };
}

export function compareMarkers(before, after) {
  const keys = new Map();
  for (const row of before) {
    keys.set(row.marker + '/' + row.property, {before: row, after: null});
  }
  for (const row of after) {
    const key = row.marker + '/' + row.property;
    const pair = keys.get(key) ?? {before: null};
    pair.after = row;
    keys.set(key, pair);
  }
  return Array.from(keys, ([key, pair]) => ({
    key,
    before: pair.before?.actual ?? null,
    after: pair.after?.actual ?? null,
    expected: pair.after?.expected ?? null,
    changed: pair.before?.actual !== pair.after?.actual,
    status: pair.after?.status ?? 'unobserved'
  }));
}
