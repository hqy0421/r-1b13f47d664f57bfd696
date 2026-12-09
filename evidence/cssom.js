function declarationRows(style) {
  const rows = [];
  if (!style) return rows;
  for (const name of style) {
    rows.push({
      name,
      value: style.getPropertyValue(name).trim(),
      priority: style.getPropertyPriority(name)
    });
  }
  return rows;
}

function matchesMarkers(doc, selector) {
  const matches = [];
  for (const marker of doc.querySelectorAll('[data-proof]')) {
    try {
      if (marker.matches(selector)) matches.push(marker.dataset.proof);
    } catch {
      return null;
    }
  }
  return matches;
}

function conditionFor(rule, win) {
  const kind = rule.constructor.name;
  if (kind === 'CSSMediaRule') {
    const condition = rule.conditionText;
    return {kind: 'media', condition, enabled: win.matchMedia(condition).matches};
  }
  if (kind === 'CSSSupportsRule') {
    const condition = rule.conditionText;
    return {kind: 'supports', condition, enabled: win.CSS.supports(condition)};
  }
  if (rule.name !== undefined) {
    return {kind, condition: String(rule.name), enabled: null};
  }
  return {kind, condition: rule.conditionText || '', enabled: null};
}

function scanRules(list, doc, prefix, parents, result) {
  for (const [index, rule] of Array.from(list).entries()) {
    const path = [...prefix, index];
    const row = {
      path: path.join('.'),
      kind: rule.constructor.name,
      context: parents,
      text: rule.cssText,
      selector: rule.selectorText ?? null,
      declarations: declarationRows(rule.style),
      markers: rule.selectorText ? matchesMarkers(doc, rule.selectorText) : []
    };
    result.push(row);
    if (rule.cssRules?.length) {
      const condition = conditionFor(rule, doc.defaultView);
      scanRules(rule.cssRules, doc, path, [...parents, condition], result);
    }
  }
}

export function readSheets(doc) {
  return Array.from(doc.styleSheets, (sheet, position) => {
    const owner = sheet.ownerNode;
    const entry = {
      position,
      id: owner?.dataset.packet || '',
      href: sheet.href || null,
      disabled: sheet.disabled,
      media: sheet.media.mediaText,
      mediaMatches: !sheet.media.length || doc.defaultView.matchMedia(sheet.media.mediaText).matches,
      readable: false,
      rules: [],
      error: null
    };
    try {
      scanRules(sheet.cssRules, doc, [], [], entry.rules);
      entry.readable = true;
    } catch (error) {
      entry.error = String(error.message);
    }
    return entry;
  });
}

export function rulesFor(sheets, marker, property) {
  const matches = [];
  for (const sheet of sheets) {
    if (sheet.disabled || !sheet.mediaMatches) continue;
    for (const rule of sheet.rules) {
      if (!rule.markers?.includes(marker)) continue;
      if (rule.context.some(context => context.enabled === false)) continue;
      for (const decl of rule.declarations) {
        if (decl.name !== property) continue;
        matches.push({
          packet: sheet.id,
          position: sheet.position,
          path: rule.path,
          selector: rule.selector,
          value: decl.value,
          priority: decl.priority
        });
      }
    }
  }
  return matches;
}
