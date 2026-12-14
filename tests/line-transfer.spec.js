const { test, expect } = require('../helpers/fixtures');

test('ผู้ใช้โอนผ่านหน้าเว็บได้ตามปกติ', async ({ page, api, lineMock }) => {
  await lineMock.stubPush([{ status: 500, delayMs: 10_000 }]);
  const user = await api.createUser({
    lineUserId: 'U_ui', lineLinked: true, notifyOptIn: true, balance: 10_000,
  });

  await page.goto(`/test/login-as/${user.id}`);   // ทางลัด login สำหรับ env ทดสอบ
  await page.goto('/transfer');
  await page.getByLabel('เลขบัญชีปลายทาง').fill('1234567890');
  await page.getByLabel('จำนวนเงิน').fill('500');
  const startedAt = Date.now();   // click() รอหน้าโหลดด้วย จึงต้องจับเวลาตั้งแต่ก่อนกด
  await page.getByRole('button', { name: 'ยืนยันการโอน' }).click();

  // ต้องไม่รอ LINE: ถ้าเรียกแบบ sync จะช้า ≥ 10 วินาที
  await expect(page.getByText('โอนเงินสำเร็จ')).toBeVisible({ timeout: 5_000 });
  expect(Date.now() - startedAt, 'เวลาตั้งแต่กดโอนจนสำเร็จ (ms)').toBeLessThan(5_000);
  await expect(page.getByTestId('balance')).toHaveText('9,500.00');

  const txnId = (await page.getByTestId('txn-id').textContent()).trim();
  expect((await api.getTransfer(txnId)).status).toBe('SUCCESS');   // ไม่ถูก rollback
});