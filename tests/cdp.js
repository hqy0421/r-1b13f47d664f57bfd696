import {existsSync} from 'node:fs';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';

export async function poll(predicate, label, timeout = 12000) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const result = await predicate();
    if (result) return result;
    await delay(60);
  }
  throw new Error('Timed out waiting for ' + label);
}

class Client {
  constructor(socket) {
    this.socket = socket;
    this.promises = new Map();
    this.serial = 0;
    this.events = [];
    socket.addEventListener('message', message => {
      const data = JSON.parse(message.data);
      if (!data.id) {
        this.events.push(data);
        return;
      }
      const callbacks = this.promises.get(data.id);
      if (!callbacks) return;
      this.promises.delete(data.id);
      if (data.error) callbacks.reject(new Error(data.error.message));
      else callbacks.resolve(data.result);
    });
    socket.addEventListener('close', () => {
      for (const callbacks of this.promises.values()) callbacks.reject(new Error('CDP connection closed'));
      this.promises.clear();
    });
  }

  async send(method, params = {}) {
    const id = ++this.serial;
    const command = new Promise((resolve, reject) => {
      this.promises.set(id, {resolve, reject});
      this.socket.send(JSON.stringify({id, method, params}));
    });
    const timeout = AbortSignal.timeout(18000);
    try {
      return await Promise.race([command, once(timeout, 'abort').then(() => {
        throw new Error(method + ' timed out');
      })]);
    } finally {
      this.promises.delete(id);
    }
  }

  async run(expression) {
    const result = await this.send('Runtime.evaluate', {
      expression, awaitPromise: true, returnByValue: true
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    }
    return result.result.value;
  }
}

function browserBinary() {
  const options = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome'
  ];
  const binary = options.find(option => option && existsSync(option));
  if (!binary) throw new Error('CHROME_PATH needs to point to a local Chromium binary');
  return binary;
}

export async function launchBrowser(root) {
  const executable = browserBinary();
  const profile = await mkdtemp(path.join(root, '.chrome-'));
  const child = spawn(executable, [
    '--headless=new', '--no-first-run', '--disable-default-apps', '--disable-background-networking',
    '--disable-extensions', '--no-default-browser-check',
    '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1',
    '--window-size=1390,960', '--user-data-dir=' + profile, 'about:blank'
  ], {stdio: 'ignore', windowsHide: true});
  let exit;
  child.once('exit', code => { exit = code ?? 'terminated'; });
  child.once('error', error => { exit = error.message; });
  let socket;
  const close = async () => {
    socket?.close();
    if (exit === undefined) {
      const ended = once(child, 'exit').catch(() => {});
      const kill = process.platform === 'win32'
        ? spawn('taskkill.exe', ['/PID', String(child.pid), '/T', '/F'], {stdio: 'ignore', windowsHide: true})
        : null;
      if (kill) await once(kill, 'exit');
      else child.kill();
      await Promise.race([ended, delay(1500, null, {ref: false})]);
    }
    await rm(profile, {recursive: true, force: true, maxRetries: 8, retryDelay: 250});
  };
  try {
    const origin = await poll(async () => {
      if (exit !== undefined) throw new Error('Chromium exited: ' + exit);
      try {
        const data = await readFile(path.join(profile, 'DevToolsActivePort'), 'utf8');
        const port = Number(data.split('\n')[0].trim());
        return port > 0 ? 'http://127.0.0.1:' + port : null;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        return null;
      }
    }, 'local Chromium debug port');
    const version = await (await fetch(origin + '/json/version')).json();
    const targets = await (await fetch(origin + '/json/list')).json();
    const target = targets.find(page => page.type === 'page');
    socket = new WebSocket(target.webSocketDebuggerUrl);
    await Promise.race([once(socket, 'open'), once(socket, 'error').then(() => {
      throw new Error('CDP connection failed');
    })]);
    return {client: new Client(socket), version, executable, close};
  } catch (error) {
    await close();
    throw error;
  }
}
