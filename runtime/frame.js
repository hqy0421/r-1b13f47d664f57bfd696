export function stopError() {
  return new DOMException('校样已切换', 'AbortError');
}

export function checkSignal(signal) {
  if (signal.aborted) throw signal.reason || stopError();
}

export function listenOnce(target, success, failure, signal, start) {
  return new Promise((resolve, reject) => {
    const clean = () => {
      target.removeEventListener(success, done);
      target.removeEventListener(failure, fail);
      signal.removeEventListener('abort', abort);
    };
    const done = () => {
      clean();
      resolve();
    };
    const fail = () => {
      clean();
      reject(new Error('浏览器未能装入 ' + (target.href || target.title)));
    };
    const abort = () => {
      clean();
      reject(signal.reason || stopError());
    };
    target.addEventListener(success, done, {once: true});
    target.addEventListener(failure, fail, {once: true});
    signal.addEventListener('abort', abort, {once: true});
    try {
      checkSignal(signal);
      start();
    } catch (error) {
      clean();
      reject(error);
    }
  });
}

export function renderNode(doc, model) {
  const node = doc.createElement(model.tag);
  for (const className of model.classes) node.classList.add(className);
  if (model.marker) node.dataset.proof = model.marker;
  if (model.text) node.append(doc.createTextNode(model.text));
  for (const child of model.children) {
    node.append(renderNode(doc, child));
  }
  return node;
}

export async function openFrame(host, page, signal, html) {
  const frame = document.createElement('iframe');
  frame.className = 'proof-frame';
  frame.title = page.title + ' · 校样';
  frame.width = String(page.width);
  frame.height = String(page.height);
  frame.style.visibility = 'hidden';
  try {
    await listenOnce(frame, 'load', 'error', signal, () => {
      frame.srcdoc = html ?? '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"></head><body></body></html>';
      host.replaceChildren(frame);
    });
    checkSignal(signal);
    const doc = frame.contentDocument;
    if (!doc || !frame.contentWindow) throw new Error('校样框没有可读取的文档');
    if (html === undefined) {
      doc.title = page.title;
      doc.body.dataset.page = page.id;
      doc.body.append(renderNode(doc, page.tree));
    }
    return frame;
  } catch (error) {
    frame.remove();
    throw error;
  }
}

export function nextFrame(win, signal) {
  return new Promise((resolve, reject) => {
    checkSignal(signal);
    let handle;
    const abort = () => {
      win.cancelAnimationFrame(handle);
      reject(signal.reason || stopError());
    };
    signal.addEventListener('abort', abort, {once: true});
    handle = win.requestAnimationFrame(stamp => {
      signal.removeEventListener('abort', abort);
      resolve(stamp);
    });
  });
}

export async function afterLayout(frame, signal) {
  const win = frame.contentWindow;
  await nextFrame(win, signal);
  return nextFrame(win, signal);
}
