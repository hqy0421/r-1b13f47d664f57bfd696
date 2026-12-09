import {absoluteResource} from '../runtime/sheets.js';
import {checkSignal, renderNode} from '../runtime/frame.js';

async function fetchUnit(unit, signal) {
  const response = await fetch(absoluteResource(unit.source), {signal});
  if (!response.ok) throw new Error('付印时无法取回 ' + unit.id);
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, '0')).join('');
  if (hex !== unit.hash) throw new Error('付印单元内容已改变 ' + unit.id);
  const css = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  if (/<\/style[\s/>]/i.test(css)) throw new Error('该样式无法原样排入单文件样张');
  return css;
}

function makeDocument(page, ticket) {
  const doc = document.implementation.createHTMLDocument(page.title);
  doc.documentElement.lang = 'zh-CN';
  const charset = doc.createElement('meta');
  charset.setAttribute('charset', 'utf-8');
  doc.head.prepend(charset);
  const viewport = doc.createElement('meta');
  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  doc.head.append(viewport);
  doc.body.dataset.page = page.id;
  doc.body.dataset.editionStamp = ticket.stamp;
  doc.body.append(renderNode(doc, page.tree));
  return doc;
}

export async function printProof(plan, ticket, signal) {
  if (plan.stamp !== ticket.stamp || plan.page.id !== ticket.page) {
    throw new Error('版面与付印单不相符');
  }
  checkSignal(signal);
  const doc = makeDocument(plan.page, ticket);
  const listing = [];
  for (const group of ticket.ordered) {
    const style = doc.createElement('style');
    style.dataset.packet = group.id;
    const parts = [];
    for (const unit of group.units) {
      parts.push(await fetchUnit(unit, signal));
      listing.push({packet: group.id, unit: unit.id, hash: unit.hash});
    }
    style.textContent = parts.join('');
    doc.head.append(style);
  }
  checkSignal(signal);
  const html = '<!doctype html>\n' + doc.documentElement.outerHTML + '\n';
  return {
    filename: plan.page.id + '-' + ticket.stamp.slice(0, 8) + '.html',
    bytes: new TextEncoder().encode(html).length,
    html,
    listing
  };
}

export function downloadFile(filename, contents, type) {
  const blob = new Blob([contents], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function downloadProof(proof) {
  downloadFile(proof.filename, proof.html, 'text/html;charset=utf-8');
}
