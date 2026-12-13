-- Phase 179: kiểm tra toàn vẹn dùng chung cho diễn tập khôi phục (verify-restore.sh, scripts/verify-backup-sandbox.sh)
-- và bộ kiểm thử chịu lỗi (apps/api/test/hardening-47.spec.ts). Mỗi dòng: tên kiểm tra | số dòng sai.
-- Tên bắt đầu bằng "warn_" chỉ cảnh báo (dữ liệu cũ nhập từ hệ thống trước có thể lệch), các kiểm tra khác phải bằng 0.
SELECT 'migrations_unfinished' AS name, count(*)::int AS bad FROM _prisma_migrations WHERE finished_at IS NULL AND rolled_back_at IS NULL
UNION ALL
SELECT 'gl_unbalanced_entries', count(*)::int FROM (SELECT entry_id FROM gl_lines GROUP BY entry_id HAVING sum(debit) <> sum(credit)) x
UNION ALL
SELECT 'room_nights_duplicate', count(*)::int FROM (SELECT room_id, night FROM room_nights GROUP BY 1, 2 HAVING count(*) > 1) x
UNION ALL
SELECT 'bank_txn_duplicate', count(*)::int FROM (SELECT provider, provider_txn_id FROM bank_transactions GROUP BY 1, 2 HAVING count(*) > 1) x
UNION ALL
SELECT 'guard_triggers_missing', (SELECT count(*)::int FROM unnest(ARRAY[
  'folio_lines_locked', 'payments_locked', 'folio_lines_posting_guard', 'payments_posting_guard',
  'profit_share_statements_guard', 'profit_share_allocations_guard'
]) t(name) WHERE NOT EXISTS (SELECT 1 FROM pg_trigger g WHERE g.tgname = t.name AND NOT g.tgisinternal))
UNION ALL
SELECT 'warn_closed_folio_balance', count(*)::int FROM folios f
 WHERE f.status = 'CLOSED'
   AND COALESCE((SELECT sum(gross) FROM folio_lines l WHERE l.folio_id = f.id), 0) <> COALESCE((SELECT sum(amount) FROM payments p WHERE p.folio_id = f.id), 0)
UNION ALL
SELECT 'warn_payment_over_reversed', count(*)::int FROM payments p
 WHERE p.reversal_of_id IS NULL AND p.amount > 0
   AND p.amount + COALESCE((SELECT sum(r.amount) FROM payments r WHERE r.reversal_of_id = p.id), 0) < 0;
