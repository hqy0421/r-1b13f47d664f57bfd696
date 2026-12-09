import {action, empty, labelValue, node} from './dom.js';

function relevantMarkers(stage) {
  const byMarker = new Map();
  for (const row of stage.sample.markers) {
    const marker = byMarker.get(row.marker) ?? {
      id: row.marker,
      sampledGeometry: row.rect,
      pass: true,
      checks: []
    };
    marker.pass &&= row.status === 'match';
    marker.checks.push(row);
    byMarker.set(row.marker, marker);
  }
  return byMarker;
}

function intersect(rect, width, height) {
  const x = Math.max(0, rect.left);
  const y = Math.max(0, rect.top);
  const right = Math.min(width, rect.right);
  const bottom = Math.min(height, rect.bottom);
  if (right <= x || bottom <= y) return null;
  return {x, y, width: right - x, height: bottom - y};
}

function sameSize(frame, sample) {
  const win = frame.contentWindow;
  return win.innerWidth === sample.viewport.width && win.innerHeight === sample.viewport.height;
}

function contentOffset(frame, host) {
  const inner = frame.getBoundingClientRect();
  const outer = host.getBoundingClientRect();
  return {
    x: inner.left - outer.left + host.scrollLeft - host.clientLeft,
    y: inner.top - outer.top + host.scrollTop - host.clientTop
  };
}

export class MarkerOverlay {
  constructor(host, controls, details) {
    this.host = host;
    this.controls = controls;
    this.details = details;
    this.stage = null;
    this.session = null;
    this.enabled = false;
    this.marker = null;
    this.raf = 0;
    this.layer = null;
    this.frame = null;
    this.win = null;
    this.queue = () => this.schedule();
    this.host.addEventListener('scroll', this.queue, {passive: true});
    this.observer = new ResizeObserver(this.queue);
    this.observer.observe(this.host);
    this.observer.observe(this.controls);
  }

  detach() {
    if (this.win) {
      this.win.removeEventListener('scroll', this.queue);
      this.win.removeEventListener('resize', this.queue);
    }
    if (this.frame) this.observer.unobserve(this.frame);
    this.layer?.remove();
    this.layer = null;
    this.frame = null;
    this.win = null;
  }

  bind(frame) {
    this.detach();
    if (!frame) return;
    this.frame = frame;
    this.win = frame.contentWindow;
    this.win.addEventListener('scroll', this.queue, {passive: true});
    this.win.addEventListener('resize', this.queue);
    this.observer.observe(frame);
  }

  update(session, record, phase) {
    const stage = record?.[phase];
    const current = session && record?.serial === session.serial;
    const displayed = session?.full ? 'full' : 'first';
    const usable = current && displayed === phase && stage?.gate.pass &&
      session.frame?.style.visibility === 'visible';
    if (!usable) {
      this.detach();
      this.stage = null;
      this.session = null;
      this.controls.replaceChildren();
      this.details.replaceChildren();
      return;
    }
    if (this.session !== session) {
      this.session = session;
      this.enabled = false;
      this.marker = null;
    }
    if (this.frame !== session.frame) this.bind(session.frame);
    if (this.stage !== stage) {
      this.stage = stage;
      this.markers = relevantMarkers(stage);
      if (!this.markers.has(this.marker)) {
        this.marker = this.markers.keys().next().value;
      }
    }
    this.renderControls();
    this.schedule();
  }

  renderControls() {
    const toggle = action(this.enabled ? '隐藏标记定位' : '定位校样标记', () => {
      this.enabled = !this.enabled;
      this.renderControls();
      this.schedule();
    }, {active: this.enabled});
    this.controls.replaceChildren(toggle);
    if (!this.enabled) return;
    const select = node('select', {attrs: {'aria-label': '定位排版标记'}});
    for (const [id, marker] of this.markers) {
      const option = node('option', {text: id + ' · ' + (marker.pass ? '符合' : '留校')});
      option.value = id;
      option.selected = id === this.marker;
      select.append(option);
    }
    select.addEventListener('change', () => {
      this.marker = select.value;
      this.schedule();
    });
    this.controls.append(select);
  }

  schedule() {
    if (this.raf) return;
    this.raf = requestAnimationFrame(() => {
      this.raf = 0;
      this.render();
    });
  }

  render() {
    this.layer?.remove();
    this.layer = null;
    if (!this.enabled || !this.stage || !this.frame) {
      this.details.replaceChildren();
      return;
    }
    const sample = this.stage.sample;
    if (!sameSize(this.frame, sample)) {
      this.details.replaceChildren(empty('画框尺寸已偏离采样，无法定位'));
      return;
    }
    const current = this.markers.get(this.marker);
    const doc = this.frame.contentDocument;
    const nodes = [...doc.querySelectorAll('[data-proof]')]
      .filter(element => element.dataset.proof === this.marker);
    if (!current || nodes.length !== 1) {
      this.details.replaceChildren(empty('当前画框无法唯一定位该标记'));
      return;
    }
    const rect = nodes[0].getBoundingClientRect();
    const visible = intersect(rect, this.win.innerWidth, this.win.innerHeight);
    const rows = current.checks.map(check => labelValue(check.property, check.actual ?? '无'));
    const saved = current.sampledGeometry;
    if (saved) rows.unshift(labelValue('采样位置', saved.x + ', ' + saved.y));
    if (!visible) {
      this.details.replaceChildren(empty('当前标记位于画框视口外'), ...rows);
      return;
    }
    const offset = contentOffset(this.frame, this.host);
    const layer = node('span', {className: 'marked-rect', attrs: {'aria-hidden': 'true'}});
    layer.style.left = offset.x + visible.x + 'px';
    layer.style.top = offset.y + visible.y + 'px';
    layer.style.width = visible.width + 'px';
    layer.style.height = visible.height + 'px';
    this.host.append(layer);
    this.layer = layer;
    this.details.replaceChildren(...rows);
  }
}
