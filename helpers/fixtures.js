const http = require('http');
const { test: base, expect } = require('@playwright/test');
const { createDemoApp } = require('./demo-app');

// ไม่กำหนด BASE_URL = ใช้ demo app ในเครื่อง / กำหนด = ยิงระบบนั้นจริง
const useDemoApp = !process.env.BASE_URL;

// TODO: ถ้าใช้ระบบจริง แก้ path ให้ตรงกับ API จริง
const PATHS = {
  createUser: '/test/users',
  transfer: (id) => `/api/transfers/${id}`,
};

const listen = (server, port, host) =>
  new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve(server.address().port));
  });

const close = (server) =>
  new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });

const test = base.extend({
  // LINE Messaging API จำลอง
  // ระบบจริง: ตั้ง LINE_MOCK_PORT แล้วให้ backend ชี้ LINE base URL มาที่เครื่องนี้ (รันด้วย --workers=1)
  lineMock: async ({}, use) => {
    let stubs = [];
    const calls = [];
    const timers = new Set();

    const server = http.createServer(async (req, res) => {
      let body = '';
      try {
        for await (const chunk of req) body += chunk;
      } catch {
        return; // ผู้เรียกตัดการเชื่อมต่อ
      }
      if (req.method !== 'POST' || req.url !== '/v2/bot/message/push') {
        res.writeHead(404).end();
        return;
      }
      calls.push(JSON.parse(body || '{}'));
      // ใช้ stub ตามลำดับ ตัวสุดท้ายใช้ซ้ำ (รองรับ retry)
      const { status = 200, delayMs = 0, body: reply = {} } = (stubs.length > 1 ? stubs.shift() : stubs[0]) ?? {};
      const timer = setTimeout(() => {
        timers.delete(timer);
        res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(reply));
      }, delayMs);
      timers.add(timer);
    });

    const port = useDemoApp
      ? await listen(server, 0, '127.0.0.1')
      : await listen(server, Number(process.env.LINE_MOCK_PORT || 4011));

    await use({
      url: `http://127.0.0.1:${port}`,
      calls,
      stubPush: async (responses) => { stubs = [...responses]; },
    });

    timers.forEach(clearTimeout);
    await close(server);
  },

  baseURL: async ({ baseURL, lineMock }, use) => {
    if (!useDemoApp) {
      await use(baseURL);
      return;
    }
    const app = createDemoApp({
      lineBaseUrl: lineMock.url,
      waitForLine: process.env.DEMO_WAIT_FOR_LINE === '1',
    });
    const port = await listen(app, 0, '127.0.0.1');
    await use(`http://127.0.0.1:${port}`);
    await close(app);
  },

  api: async ({ request }, use) => {
    const parse = async (res) => {
      if (!res.ok()) throw new Error(`${res.url()} ตอบ ${res.status()}: ${await res.text()}`);
      return res.json();
    };
    await use({
      createUser: async (data) => parse(await request.post(PATHS.createUser, { data })),
      getTransfer: async (id) => parse(await request.get(PATHS.transfer(id))),
    });
  },
});

module.exports = { test, expect };
