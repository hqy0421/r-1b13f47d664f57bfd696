import {createServer} from 'node:http';

function plain(response, status, message, head = false) {
  const body = Buffer.from(message);
  response.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'content-length': body.byteLength,
    'cache-control': 'no-store'
  });
  response.end(head ? undefined : body);
}

export function endpoint(assets) {
  return (request, response) => {
    const head = request.method === 'HEAD';
    if (!head && request.method !== 'GET') {
      response.setHeader('allow', 'GET, HEAD');
      plain(response, 405, '只接受资源读取');
      return;
    }
    let uri;
    try {
      uri = new URL(request.url, 'http://localhost');
    } catch {
      plain(response, 400, '无效的资源地址', head);
      return;
    }
    const key = uri.pathname === '/' ? '/index.html' : uri.pathname;
    const asset = assets.get(key);
    if (!asset) {
      plain(response, 404, '版次中没有这一资源', head);
      return;
    }
    response.setHeader('etag', asset.etag);
    response.setHeader('cache-control', asset.immutable
      ? 'public, max-age=31536000, immutable'
      : 'no-cache');
    if (request.headers['if-none-match'] === asset.etag) {
      response.writeHead(304);
      response.end();
      return;
    }
    response.writeHead(200, {
      'content-type': asset.type,
      'content-length': asset.data.length,
      'x-content-type-options': 'nosniff'
    });
    response.end(head ? undefined : asset.data);
  };
}

export async function listenLocal(assets, port = 0) {
  const server = createServer(endpoint(assets));
  await new Promise((resolve, reject) => {
    const failed = error => reject(error);
    server.once('error', failed);
    server.listen(port, '127.0.0.1', () => {
      server.off('error', failed);
      resolve();
    });
  });
  return {
    origin: 'http://127.0.0.1:' + server.address().port,
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    })
  };
}
