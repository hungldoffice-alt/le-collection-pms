import { request, type Locator, type Page } from '@playwright/test';
import { API } from '../env';
import { addDays, businessDate, dmy, expect, json, test, type Api } from './fixtures';

/**
 * Trả nhà cung cấp theo hoá đơn (chủ dự án chọn "Sửa cả hai, giữ nguyên CSDL" ngày 26/12/2026).
 * Trước đó khung "Trả nhà cung cấp" ở Kế toán không cho chọn hoá đơn: tiền ghi vào sổ cái nhưng hoá đơn không được đánh dấu,
 * luật hoá đơn từ 5 triệu không chạy, và đảo phiếu chi thì hoá đơn (nếu đã đánh dấu qua API) vẫn ghi đã trả.
 */
const P = 'LE_GARDEN';
const PW = 'MatKhau@123';
const SERIAL = '1C26TEE';
type Row = { id: string; invoiceNo: string; paidAt: string | null; paidVoucherNo: string | null; taxDeductibility: string; nonCashPaymentRef: string | null; glEntryId: string };
type Payables = { ledgerBalance: string; unpaidTotal: string; unlinked: string; invoices: { id: string }[]; payments: { voucherNo: string }[] };

test.describe('Kế toán, thẻ Công nợ: trả nhà cung cấp theo hoá đơn', () => {
  let bd = '';
  let stamp = '';
  let seq = 0;
  /** kế toán thứ hai: lập chứng từ để quản trị (đang mở trình duyệt) là người khác đứng ra đảo */
  let kt: Api;

  const supplier = async (api: Api, tag: string, name: string) => json<{ id: string; code: string; name: string }>(await api.post('accounting/suppliers', { data: { code: `E2E-${tag}-${stamp}`, name: `${name} ${stamp}`, paymentTermDays: 7, bankAccount: '0071 0012 34567 Vietcombank' } }), 201);
  const invoice = async (api: Api, supplierId: string, net: string, description: string, daysAgo = 0) => {
    const invoiceNo = String(++seq).padStart(4, '0');
    const r = await json<{ id: string }>(await api.post('accounting/purchase-invoices', { data: { supplierId, propertyId: P, serial: SERIAL, invoiceNo, invoiceDate: addDays(bd, -daysAgo), description, expenseAccount: '6422', net, vatRateBp: 1000 } }), 201);
    return { id: r.id, no: `${SERIAL}/${invoiceNo}` };
  };
  const rows = async (api: Api, supplierId: string) => json<Row[]>(await api.get(`accounting/purchase-invoices?from=${addDays(bd, -40)}&to=${addDays(bd, 1)}&supplierId=${supplierId}`), 200);
  const row = async (api: Api, supplierId: string, id: string) => (await rows(api, supplierId)).find((r) => r.id === id)!;
  const payables = async (api: Api, supplierId: string) => json<Payables>(await api.get(`accounting/suppliers/${supplierId}/payables`), 200);
  const purchasesTab = () => `/accounting?tab=purchases&from=${addDays(bd, -40)}&to=${addDays(bd, 1)}`;

  const open = async (page: Page, supplierId: string) => {
    // Trang do máy chủ dựng sẵn: chọn nhà cung cấp trước khi React gắn xong thì ô chọn bị đặt lại về "Chọn nhà cung cấp" (đo ở máy
    // thử: 4 trên 15 lần nếu chọn ngay sau sự kiện load, 0 trên 15 nếu chờ hết yêu cầu mạng; bấm nút thì không mất lần nào).
    await page.goto('/accounting?tab=partners&account=331', { waitUntil: 'networkidle' });
    const box = page.getByTestId('supplier-payment');
    // khung chưa nạp số liệu của nhà cung cấp thì chọn lại; chọn lại cùng một nhà cung cấp không đổi gì
    await expect(async () => {
      await box.getByRole('combobox', { name: 'Nhà cung cấp' }).selectOption(supplierId);
      await expect(box.getByTestId('ledger-balance')).toBeVisible({ timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    return box;
  };
  const tick = (box: Locator, no: string) => box.getByRole('checkbox', { name: new RegExp(`^Hoá đơn ${no},`) }).check();
  /** Dòng hoá đơn ở thẻ Mua vào. Lọc thêm theo tên nhà cung cấp (có mã của lần chạy): chạy lại trên CSDL cũ thì số hoá đơn trùng với lần trước. */
  const line = (page: Page, s: { name: string }, no: string) => page.locator('main tr').filter({ hasText: no }).filter({ hasText: s.name });

  test.beforeAll(async ({ api }) => {
    bd = await businessDate(api, P);
    stamp = Date.now().toString(36).toUpperCase().slice(-6);
    const username = `e2e.ktncc.${stamp.toLowerCase()}`;
    await json(await api.post('users', { data: { username, fullName: 'Kế toán thử trả nhà cung cấp', password: PW, roles: [{ role: 'ACCOUNTANT', propertyId: null }] } }), 201);
    const anon = await request.newContext({ baseURL: API.replace(/\/?$/, '/') });
    const { accessToken } = await (await anon.post('auth/login', { data: { username, password: PW } })).json();
    await anon.dispose();
    kt = await request.newContext({ baseURL: API.replace(/\/?$/, '/'), extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
  });
  test.afterAll(async () => {
    await kt?.dispose();
  });

  test('tích hoá đơn, phần mềm tự cộng tiền, hỏi lại rồi ghi; hoá đơn hiện Đã trả kèm ngày và số chứng từ', async ({ page, api }) => {
    const s = await supplier(api, 'RAU', 'Rau sạch thử');
    const a = await invoice(api, s.id, '1000000', 'Rau củ tuần 51', 20);
    const b = await invoice(api, s.id, '2000000', 'Rau củ tuần 52');
    const box = await open(page, s.id);
    await expect(box.getByTestId('ledger-balance')).toContainText('3.300.000');
    // hoá đơn cũ đã quá hạn 7 ngày: nói rõ để kế toán trả trước
    await expect(box.locator('li').filter({ hasText: a.no }).getByText(/quá hạn/).first()).toBeVisible();
    // chưa tích hoá đơn, chưa gõ số tiền: nút nói rõ còn thiếu gì, chưa gửi đi
    await box.getByRole('button', { name: 'Ghi sổ trả tiền' }).click();
    await expect(box.getByText(/Còn thiếu: số tiền, hoặc tích hoá đơn được trả/)).toBeVisible();
    await tick(box, a.no);
    await tick(box, b.no);
    await expect(box.getByTestId('pay-total')).toContainText('3.300.000');
    await box.getByRole('button', { name: /^Trả 3\.300\.000\sđ cho 2 hoá đơn$/ }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Trả nhà cung cấp theo hoá đơn đã chọn?')).toBeVisible();
    await expect(dialog.getByText(new RegExp(`2 hoá đơn được ghi đã trả: ${a.no}, ${b.no}`))).toBeVisible();
    await dialog.getByRole('button', { name: /^Trả 3\.300\.000\sđ$/ }).click();
    await expect(box.getByText(/Đã lập BN\d{4}-\d+, 2 hoá đơn ghi đã trả/)).toBeVisible();
    // danh sách nạp lại: không còn hoá đơn chưa trả, sổ cái hết nợ
    await expect(box.getByText(/Không có hoá đơn chưa trả/)).toBeVisible();
    await expect(box.getByTestId('ledger-balance')).toHaveText(/^0\sđ$/);
    const paid = await rows(api, s.id);
    expect(paid.map((r) => !!r.paidAt)).toEqual([true, true]);
    expect(paid[0].paidVoucherNo).toMatch(/^BN\d{4}-\d+$/);
    expect(paid[1].paidVoucherNo).toBe(paid[0].paidVoucherNo);
    // thẻ Mua vào: từng hoá đơn hiện Đã trả ngày nào, bằng chứng từ nào
    await page.goto(purchasesTab());
    for (const i of [a, b]) {
      await expect(line(page, s, i.no).getByText(`Đã trả ${dmy(paid[0].paidAt!.slice(0, 10))}`)).toBeVisible();
      await expect(line(page, s, i.no).getByRole('link', { name: paid[0].paidVoucherNo! })).toBeVisible();
    }
    // bấm số chứng từ: mở đúng chứng từ chi đó ở Sổ nhật ký
    await line(page, s, a.no).getByRole('link', { name: paid[0].paidVoucherNo! }).click();
    await expect(page).toHaveURL(/tab=journal/);
    await expect(page.getByRole('button', { name: new RegExp(paid[0].paidVoucherNo!) }).first()).toBeVisible();
  });

  test('trả trước không gắn hoá đơn, sau đó Ghi nhận đã trả: hoá đơn được đánh dấu theo chứng từ cũ, không ghi thêm tiền', async ({ page, api }) => {
    const s = await supplier(api, 'GAS', 'Gas thử');
    const inv = await invoice(api, s.id, '2000000', 'Gas bếp tháng 12');
    const box = await open(page, s.id);
    await box.getByLabel('Số tiền (trả không gắn hoá đơn)').fill('2200000');
    await box.getByRole('button', { name: 'Ghi sổ trả tiền' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Trả nhà cung cấp, không gắn hoá đơn?')).toBeVisible();
    await expect(dialog.getByText(/Không hoá đơn nào được ghi đã trả/)).toBeVisible();
    await dialog.getByRole('button', { name: /^Trả 2\.200\.000\sđ, không gắn hoá đơn$/ }).click();
    await expect(box.getByText(/Đã lập BN\d{4}-\d+, không gắn hoá đơn nào/)).toBeVisible();
    // hoá đơn vẫn chưa trả; phần mềm báo có tiền đã trả mà chưa gắn hoá đơn nào
    expect((await row(api, s.id, inv.id)).paidAt).toBeNull();
    await expect(box.getByTestId('unlinked-note')).toContainText('2.200.000');
    await tick(box, inv.no);
    const attach = box.getByTestId('attach-box');
    await expect(attach).toBeVisible();
    await attach.getByRole('button', { name: 'Ghi nhận đã trả, không ghi thêm tiền' }).click();
    await expect(dialog.getByText('Ghi nhận hoá đơn đã trả bằng khoản chi đã ghi từ trước?')).toBeVisible();
    await expect(dialog.getByText(/Không ghi thêm tiền, không thêm phiếu chi/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Ghi nhận đã trả', exact: true }).click();
    await expect(box.getByText(/Đã ghi nhận 1 hoá đơn đã trả theo BN\d{4}-\d+, không ghi thêm tiền/)).toBeVisible();
    const after = await row(api, s.id, inv.id);
    expect(after.paidAt).not.toBeNull();
    expect(after.paidVoucherNo).toMatch(/^BN\d{4}-\d+$/);
    // không ghi thêm tiền: sổ cái vừa hết nợ (2,2 triệu hoá đơn, 2,2 triệu đã trả), không còn tiền chưa gắn
    expect(await payables(api, s.id)).toMatchObject({ ledgerBalance: '0', unpaidTotal: '0', unlinked: '0', invoices: [], payments: [] });
  });

  test('hoá đơn từ 5 triệu: trả tiền mặt bị hỏi lại về thuế, chuyển khoản phải có số chứng từ', async ({ page, api }) => {
    const s = await supplier(api, 'HS', 'Hải sản thử');
    const inv = await invoice(api, s.id, '6000000', 'Hải sản tiệc cưới');
    // Thẻ Mua vào: hoá đơn từ 5 triệu chưa trả ghi "Chờ thanh toán". Nút cũ "Ghi chứng từ CK" đã bỏ: nó ghi hoá đơn đã trả
    // mà không cần khoản chi nào, sổ cái vẫn còn nợ. Trả hoặc ghi nhận đã trả đều làm ở thẻ Công nợ.
    await page.goto(purchasesTab());
    await expect(line(page, s, inv.no).getByText('Chờ thanh toán')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ghi chứng từ CK' })).toHaveCount(0);
    const box = await open(page, s.id);
    await tick(box, inv.no);
    await box.getByLabel('Hình thức').selectOption('CASH');
    await expect(box.getByText(/trả tiền mặt không được khấu trừ thuế GTGT đầu vào/)).toBeVisible();
    const pay = box.getByRole('button', { name: /^Trả 6\.600\.000\sđ cho 1 hoá đơn$/ });
    await pay.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText(/thuế GTGT đầu vào 600\.000\sđ không được khấu trừ/)).toBeVisible();
    // quay lại: chưa ghi gì
    await dialog.getByRole('button', { name: 'Quay lại' }).click();
    await expect(dialog).toBeHidden();
    expect((await row(api, s.id, inv.id)).paidAt).toBeNull();
    // chuyển khoản mà chưa gõ số chứng từ: nút nói rõ còn thiếu, không mở hộp xác nhận
    await box.getByLabel('Hình thức').selectOption('BANK');
    await pay.click();
    await expect(box.getByText(/Còn thiếu: số chứng từ chuyển khoản \(ít nhất 4 ký tự\)/)).toBeVisible();
    await expect(dialog).toBeHidden();
    await box.getByLabel(/^Số chứng từ chuyển khoản/).fill('UNC-2612-07');
    await pay.click();
    await dialog.getByRole('button', { name: /^Trả 6\.600\.000\sđ$/ }).click();
    await expect(box.getByText(/Đã lập BN\d{4}-\d+, 1 hoá đơn ghi đã trả/)).toBeVisible();
    expect(await row(api, s.id, inv.id)).toMatchObject({ taxDeductibility: 'DEDUCTIBLE', nonCashPaymentRef: 'UNC-2612-07' });
  });

  test('đảo phiếu chi ở Sổ nhật ký: hoá đơn trở lại chưa trả; chứng từ ghi sổ của hoá đơn chỉ sang nút Huỷ', async ({ page, api }) => {
    const s = await supplier(api, 'GIAT', 'Giặt là thử');
    const inv = await invoice(api, s.id, '1500000', 'Giặt đồ vải tháng 12');
    // kế toán thứ hai lập phiếu chi (kiểm soát hai người: người lập không tự đảo), quản trị đứng ra đảo trên màn hình
    const pc = await json<{ id: string; voucherNo: string }>(await kt.post('accounting/settlements', { data: { partnerType: 'SUPPLIER', partnerId: s.id, method: 'BANK', amount: '1650000', postingDate: bd, propertyId: P, purchaseInvoiceIds: [inv.id] } }), 201);
    expect((await row(api, s.id, inv.id)).paidVoucherNo).toBe(pc.voucherNo);
    await page.goto(`/accounting?tab=journal&from=${addDays(bd, -40)}&to=${addDays(bd, 1)}&q=${pc.voucherNo}`);
    await page.getByRole('button', { name: new RegExp(pc.voucherNo) }).first().click();
    await expect(page.getByText('Phiếu chi trả nhà cung cấp: đảo thì các hoá đơn đã ghi trả bằng chứng từ này trở lại chưa trả.')).toBeVisible();
    await page.getByRole('button', { name: 'Đảo sổ chứng từ này' }).click();
    await page.getByPlaceholder('Lý do').fill('Ghi nhầm nhà cung cấp');
    await page.getByRole('button', { name: 'Lập chứng từ đảo' }).click();
    await expect(page.getByText(new RegExp(`Hoá đơn mua vào trở lại chưa trả: ${inv.no}`)).first()).toBeVisible();
    const back = await row(api, s.id, inv.id);
    expect(back).toMatchObject({ paidAt: null, paidVoucherNo: null });
    await page.goto(purchasesTab());
    await expect(line(page, s, inv.no).getByText('Chưa trả', { exact: true })).toBeVisible();
    // chứng từ ghi sổ của hoá đơn: không có nút đảo ở Sổ nhật ký, chỉ sang nút Huỷ ở thẻ Mua vào
    const posted = await json<{ voucherNo: string }>(await api.get(`accounting/entries/${back.glEntryId}`), 200);
    await page.goto(`/accounting?tab=journal&from=${addDays(bd, -40)}&to=${addDays(bd, 1)}&q=${posted.voucherNo}`);
    await page.getByRole('button', { name: new RegExp(posted.voucherNo) }).first().click();
    await expect(page.getByText(/Chứng từ ghi sổ của hoá đơn đầu vào: huỷ bằng nút Huỷ ở dòng hoá đơn/)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Đảo sổ chứng từ này' })).toHaveCount(0);
    await page.getByRole('link', { name: /^Mở thẻ Mua vào ngày/ }).click();
    await expect(page).toHaveURL(/tab=purchases/);
    await expect(line(page, s, inv.no)).toBeVisible();
  });

  test('huỷ hoá đơn từ 5 triệu đã trả tiền mặt ở thẻ Mua vào: câu báo nói rõ bút toán thuế đã đảo theo và tiền đã trả nay là tiền chưa gắn hoá đơn', async ({ page, api }) => {
    const s = await supplier(api, 'HUY', 'Hàng khô thử');
    const inv = await invoice(api, s.id, '6000000', 'Hàng khô tháng 12');
    const pc = await json<{ voucherNo: string }>(await api.post('accounting/settlements', { data: { partnerType: 'SUPPLIER', partnerId: s.id, method: 'CASH', amount: '6600000', postingDate: bd, propertyId: P, purchaseInvoiceIds: [inv.id], acknowledgeCashNonDeductible: true } }), 201);
    await page.goto(purchasesTab());
    const r = line(page, s, inv.no);
    await expect(r.getByRole('link', { name: pc.voucherNo })).toBeVisible();
    await r.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await r.getByLabel('Lý do huỷ').fill('Nhà cung cấp xuất lại hoá đơn');
    await r.getByRole('button', { name: 'Xác nhận' }).click();
    await expect(page.getByText(/Bút toán loại thuế khỏi khấu trừ của hoá đơn đã đảo theo \(TH\d{4}-\d+\)/).first()).toBeVisible();
    await expect(page.getByText(new RegExp(`Hoá đơn này đã được trả bằng ${pc.voucherNo}: số tiền đó nay là tiền đã trả chưa gắn hoá đơn`)).first()).toBeVisible();
    await expect(r.getByRole('button', { name: 'Xác nhận' })).toHaveCount(0);
    await expect(r.getByText('Đã huỷ', { exact: true }).first()).toBeVisible();
    // dòng hoá đơn đã huỷ vẫn dẫn tới chứng từ chi đã trả nó, và không còn ghi "Chờ thanh toán"
    await expect(r.getByRole('link', { name: pc.voucherNo })).toBeVisible();
    await expect(r.getByText('Chờ thanh toán')).toHaveCount(0);
    // sổ cái: hoá đơn và bút toán thuế đã đảo, chỉ còn khoản đã trả 6,6 triệu chưa gắn hoá đơn nào
    expect(await payables(api, s.id)).toMatchObject({ ledgerBalance: '-6600000', unpaidTotal: '0', unlinked: '6600000', invoices: [] });
    const box = await open(page, s.id);
    await expect(box.getByTestId('unlinked-note')).toContainText('6.600.000');
  });

  test.describe('điện thoại cảm ứng 390px', () => {
    test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

    test('khung Trả nhà cung cấp, thẻ Mua vào và Sổ nhật ký không tràn ngang; nút mới cao đủ 44px', async ({ page, api }) => {
      const s = await supplier(api, 'DT', 'Điện thoại thử');
      const small = await invoice(api, s.id, '1000000', 'Văn phòng phẩm tháng 12', 20);
      const big = await invoice(api, s.id, '6000000', 'Bảo trì máy lạnh quý 4');
      await json(await kt.post('accounting/settlements', { data: { partnerType: 'SUPPLIER', partnerId: s.id, method: 'BANK', amount: '1100000', postingDate: bd, propertyId: P } }), 201);
      const width = () => page.evaluate(() => document.documentElement.scrollWidth);
      const tall = async (l: Locator, what: string) => expect((await l.boundingBox())!.height, what).toBeGreaterThanOrEqual(43.5);
      const box = await open(page, s.id);
      await expect(box.getByTestId('unlinked-note')).toBeVisible();
      await tick(box, small.no);
      const attach = box.getByTestId('attach-box');
      await expect(attach).toBeVisible();
      await tall(attach.getByRole('button', { name: 'Ghi nhận đã trả, không ghi thêm tiền' }), 'nút Ghi nhận đã trả');
      await tall(box.getByRole('button', { name: /^Trả 1\.100\.000\sđ cho 1 hoá đơn$/ }), 'nút Trả theo hoá đơn');
      await tall(box.getByRole('button', { name: 'Chọn hết' }), 'nút Chọn hết');
      await tall(box.locator('li label').first(), 'dòng hoá đơn');
      // trình duyệt điện thoại nới khung trang theo nội dung bị tràn, nên so với bề rộng màn hình đã đặt
      expect(await width(), 'khung Trả nhà cung cấp tràn ngang').toBeLessThanOrEqual(390);
      // tích thêm hoá đơn lớn: tổng vượt số tiền đã trả chưa gắn hoá đơn, phần mềm gợi ý cách ghi hoá đơn trả làm nhiều lần
      await tick(box, big.no);
      await expect(box.getByTestId('part-paid-hint')).toContainText('6.600.000');
      await expect(attach).toBeHidden();
      expect(await width(), 'khung Trả nhà cung cấp tràn ngang khi có gợi ý').toBeLessThanOrEqual(390);
      await page.goto(purchasesTab());
      await expect(line(page, s, small.no)).toHaveCount(1);
      expect(await width(), 'thẻ Mua vào tràn ngang').toBeLessThanOrEqual(390);
      const posted = await json<{ voucherNo: string }>(await api.get(`accounting/entries/${(await row(api, s.id, small.id)).glEntryId}`), 200);
      await page.goto(`/accounting?tab=journal&from=${addDays(bd, -40)}&to=${addDays(bd, 1)}&q=${posted.voucherNo}`);
      await page.getByRole('button', { name: new RegExp(posted.voucherNo) }).first().click();
      const link = page.getByRole('link', { name: /^Mở thẻ Mua vào ngày/ });
      await expect(link).toBeVisible();
      await tall(link, 'link Mở thẻ Mua vào');
      expect(await width(), 'Sổ nhật ký tràn ngang').toBeLessThanOrEqual(390);
    });
  });
});
