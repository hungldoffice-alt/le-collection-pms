/* Bản demo đào tạo: import đầu tiên trong main.ts / worker.ts, TRƯỚC mọi module đọc biến môi trường.
   DEMO_MODE=1 thì bỏ các biến dẫn ra ngoài (email, Zalo, hoá đơn điện tử thật, webhook, ngân hàng, AI): xem @lc/shared demo-mode. */
import { Logger } from '@nestjs/common';
import { stripOutboundEnv } from '@lc/shared';

const removed = stripOutboundEnv(process.env);
if (process.env.DEMO_MODE === '1') {
  new Logger('Demo').warn(` BẢN DEMO ĐÀO TẠO: không gửi gì ra ngoài${removed.length ? `; đã bỏ ${removed.join(', ')}` : ''}`);
}
