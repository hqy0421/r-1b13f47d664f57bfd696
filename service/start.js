import {publication, assetInventory} from './assets.js';
import {listenLocal} from './http.js';

const port = Number(process.env.PORT ?? 4173);
if (!Number.isInteger(port) || port < 0 || port > 65535) {
  throw new Error('PORT 必须是本机端口号');
}
const {assets, index} = await publication();
const server = await listenLocal(assets, port);
console.log(index.title + ' · ' + index.pages.length + ' 个版面');
console.log(server.origin + ' · ' + assetInventory(assets).totalBytes + ' bytes');
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await server.close();
    process.exitCode = 0;
  });
}
