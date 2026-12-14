// แอปจำลองสำหรับรันเทสในเครื่องเท่านั้น ไม่ใช่ระบบจริง (ข้อมูลอยู่ใน memory)
// ใช้เมื่อไม่ได้กำหนด BASE_URL
const http = require('http');
const { randomUUID } = require('crypto');

const money = (n) => n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const readBody = async (req) => {
  let body = '';
  for await (const chunk of req) body += chunk;
  return body;
};

const transferPage = (user, txn, error) => `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>โอนเงิน</title></head><body>
  <p>ยอดเงินคงเหลือ <span data-testid="balance">${money(user.balance)}</span></p>
  ${txn ? `<p>โอนเงินสำเร็จ</p><p>เลขที่รายการ <span data-testid="txn-id">${txn.id}</span></p>` : ''}
  ${error ? `<p role="alert">${error}</p>` : ''}
  <form method="post" action="/transfer">
    <label>เลขบัญชีปลายทาง <input name="toAccount" required></label>
    <label>จำนวนเงิน <input name="amount" inputmode="decimal" required></label>
    <button type="submit">ยืนยันการโอน</button>
  </form>
</body></html>`;

/**
 * @param {{ lineBaseUrl: string, waitForLine?: boolean }} options
 *   waitForLine: จำลองบั๊กที่ backend รอ LINE ก่อนตอบ ใช้พิสูจน์ว่าเทสจับบั๊กได้
 */
function createDemoApp({ lineBaseUrl, waitForLine = false }) {
  const users = new Map();
  const transfers = new Map();

  const notifyLine = (user, txn) =>
    fetch(`${lineBaseUrl}/v2/bot/message/push`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        to: user.lineUserId,
        messages: [{ type: 'text', text: `โอนเงิน ${money(txn.amount)} บาท สำเร็จ` }],
      }),
    }).catch(() => {}); // LINE ล่มต้องไม่กระทบรายการโอน

  const handle = async (req, res) => {
    const { pathname } = new URL(req.url, 'http://localhost');
    const route = `${req.method} ${pathname}`;
    const json = (status, data) =>
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(data));
    const html = (status, body) =>
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8' }).end(body);

    if (route === 'POST /test/users') {
      const user = { balance: 0, ...JSON.parse(await readBody(req)), id: randomUUID() };
      users.set(user.id, user);
      return json(201, user);
    }

    const transferId = pathname.match(/^\/api\/transfers\/([^/]+)$/)?.[1];
    if (req.method === 'GET' && transferId) {
      const txn = transfers.get(transferId);
      return txn ? json(200, txn) : json(404, { message: 'transfer not found' });
    }

    const loginId = pathname.match(/^\/test\/login-as\/([^/]+)$/)?.[1];
    if (req.method === 'GET' && loginId) {
      if (!users.has(loginId)) return html(404, 'user not found');
      res.setHeader('set-cookie', `uid=${loginId}; Path=/; HttpOnly`);
      return html(200, 'logged in');
    }

    if (pathname === '/transfer') {
      const user = users.get(req.headers.cookie?.match(/(?:^|;\s*)uid=([^;]+)/)?.[1]);
      if (!user) return html(401, 'กรุณาเข้าสู่ระบบ');
      if (req.method === 'GET') return html(200, transferPage(user));
      if (req.method === 'POST') {
        const form = new URLSearchParams(await readBody(req));
        const amount = Number(form.get('amount'));
        if (!(amount > 0) || amount > user.balance) {
          return html(400, transferPage(user, null, 'จำนวนเงินไม่ถูกต้องหรือยอดเงินไม่พอ'));
        }
        user.balance -= amount;
        const txn = { id: randomUUID(), userId: user.id, toAccount: form.get('toAccount'), amount, status: 'SUCCESS' };
        transfers.set(txn.id, txn);
        if (user.lineLinked && user.notifyOptIn) {
          const sent = notifyLine(user, txn);
          if (waitForLine) await sent;
        }
        return html(200, transferPage(user, txn));
      }
    }
    return html(404, 'not found');
  };

  return http.createServer((req, res) => {
    handle(req, res).catch((err) => {
      if (!res.headersSent) res.writeHead(500);
      res.end(String(err));
    });
  });
}

module.exports = { createDemoApp };
