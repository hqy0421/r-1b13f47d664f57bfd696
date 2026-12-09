import {checkSignal, listenOnce} from './frame.js';

export function absoluteResource(href, base = window.location.href) {
  const url = new URL(href, base);
  if (url.origin !== new URL(base).origin) {
    throw new Error('版次资源须来自当前站点');
  }
  return url.href;
}

export async function loadPlan(pageLink, signal) {
  const response = await fetch(absoluteResource(pageLink.href), {
    signal,
    cache: 'no-cache'
  });
  if (!response.ok) {
    throw new Error('无法读取 ' + pageLink.title + ' 的分包计划 (' + response.status + ')');
  }
  const plan = await response.json();
  if (plan.page.id !== pageLink.id || !plan.stamp || !Array.isArray(plan.packets)) {
    throw new Error('页面索引和分包计划不相符');
  }
  return plan;
}

export class SheetSet {
  constructor(frame) {
    this.document = frame.contentDocument;
    this.entries = new Map();
  }

  async attach(packet, signal, role = packet.role ?? 'primary') {
    checkSignal(signal);
    if (this.entries.has(packet.id)) throw new Error('重复装入分包 ' + packet.id);
    const link = this.document.createElement('link');
    link.rel = 'stylesheet';
    link.dataset.packet = packet.id;
    link.href = absoluteResource(packet.href);
    const clock = this.document.defaultView.performance;
    const start = clock.now();
    const entry = {
      id: packet.id,
      role,
      phase: packet.phase,
      href: link.href,
      start,
      end: null,
      status: 'pending',
      link
    };
    this.entries.set(packet.id, entry);
    try {
      await listenOnce(link, 'load', 'error', signal, () => {
        this.document.head.append(link);
      });
      checkSignal(signal);
      entry.status = 'loaded';
    } catch (error) {
      entry.status = 'failed';
      link.remove();
      throw error;
    } finally {
      entry.end = clock.now();
    }
  }

  fallbackFor(plan, phase) {
    return plan.fallbacks.find(packet =>
      packet.role === 'fallback' && packet.phase === phase) ?? null;
  }

  async attachPhase(plan, phase, signal) {
    for (const packet of plan.packets) {
      if (packet.phase !== phase) continue;
      try {
        await this.attach(packet, signal, 'primary');
      } catch (primaryError) {
        checkSignal(signal);
        const backup = this.fallbackFor(plan, phase);
        if (!backup) throw primaryError;
        this.primaryFailure = {
          phase,
          packet: packet.id,
          href: packet.href,
          reason: primaryError.message || String(primaryError)
        };
        await this.attach(backup, signal, 'fallback');
      }
    }
  }

  receipts() {
    return Array.from(this.entries.values(), entry => ({
      id: entry.id,
      href: entry.href,
      role: entry.role,
      phase: entry.phase,
      start: entry.start,
      end: entry.end,
      status: entry.status
    }));
  }

  destroy() {
    for (const entry of this.entries.values()) entry.link.remove();
    this.entries.clear();
  }
}
