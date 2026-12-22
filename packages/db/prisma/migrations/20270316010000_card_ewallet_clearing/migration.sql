-- 23/12/2026: tách tiền thẻ POS (13881) và ví điện tử (13882) khỏi 1121, treo ở 1388 đến khi tiền về ngân hàng.
-- 1388 vẫn hạch toán trực tiếp (đòi bồi thường, chi hộ, bù trừ khác pháp nhân); bút toán đã ghi vào 1121 giữ nguyên.
INSERT INTO "ledger_accounts" ("code", "name", "parent_code", "kind", "normal_side", "is_postable", "is_custom", "is_active")
SELECT v.code, v.name, '1388', 'ASSET', 'DEBIT', true, true, true
  FROM (VALUES ('13881', 'Phải thu tiền thẻ POS'), ('13882', 'Phải thu ví điện tử')) AS v(code, name)
 WHERE EXISTS (SELECT 1 FROM "ledger_accounts" WHERE "code" = '1388')
ON CONFLICT ("code") DO NOTHING;

-- Đối soát cả khoản hoàn (số âm, không có phí): ngân hàng trừ lại tiền
ALTER TABLE "card_settlements" DROP CONSTRAINT "card_settlements_amount_chk";
ALTER TABLE "card_settlements" ADD CONSTRAINT "card_settlements_amount_chk"
  CHECK (mdr_fee + net_settled = gross AND ((gross > 0 AND mdr_fee >= 0 AND net_settled >= 0) OR (gross < 0 AND mdr_fee = 0)));
