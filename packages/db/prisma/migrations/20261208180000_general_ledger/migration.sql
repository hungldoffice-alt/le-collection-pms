-- CreateEnum
CREATE TYPE "AccountKind" AS ENUM ('ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE', 'RESULT');

-- CreateEnum
CREATE TYPE "NormalSide" AS ENUM ('DEBIT', 'CREDIT');

-- CreateEnum
CREATE TYPE "PeriodStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "VoucherType" AS ENUM ('PT', 'PC', 'BC', 'BN', 'NA', 'KC', 'TH');

-- CreateTable
CREATE TABLE "ledger_accounts" (
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "parent_code" TEXT,
    "kind" "AccountKind" NOT NULL,
    "normal_side" "NormalSide" NOT NULL,
    "is_postable" BOOLEAN NOT NULL DEFAULT true,
    "is_custom" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "ledger_accounts_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "accounting_periods" (
    "month" TEXT NOT NULL,
    "status" "PeriodStatus" NOT NULL DEFAULT 'OPEN',
    "closed_at" TIMESTAMP(3),
    "closed_by" TEXT,
    "closing_entry_id" UUID,

    CONSTRAINT "accounting_periods_pkey" PRIMARY KEY ("month")
);

-- CreateTable
CREATE TABLE "gl_entries" (
    "id" UUID NOT NULL,
    "voucher_no" TEXT NOT NULL,
    "voucher_type" "VoucherType" NOT NULL,
    "posting_date" DATE NOT NULL,
    "doc_date" DATE NOT NULL,
    "property_id" TEXT,
    "description" TEXT NOT NULL,
    "counterparty" TEXT,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "source_ref" TEXT,
    "reversal_of_id" UUID,
    "created_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "gl_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "gl_lines" (
    "id" UUID NOT NULL,
    "entry_id" UUID NOT NULL,
    "line_no" INTEGER NOT NULL,
    "account_code" TEXT NOT NULL,
    "debit" BIGINT NOT NULL DEFAULT 0,
    "credit" BIGINT NOT NULL DEFAULT 0,
    "description" TEXT,
    "property_id" TEXT,
    "usali_dept" TEXT,
    "partner_type" TEXT,
    "partner_id" TEXT,
    "posting_date" DATE NOT NULL,

    CONSTRAINT "gl_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "gl_entries_voucher_no_key" ON "gl_entries"("voucher_no");

-- CreateIndex
CREATE UNIQUE INDEX "gl_entries_source_ref_key" ON "gl_entries"("source_ref");

-- CreateIndex
CREATE UNIQUE INDEX "gl_entries_reversal_of_id_key" ON "gl_entries"("reversal_of_id");

-- CreateIndex
CREATE INDEX "gl_entries_posting_date_idx" ON "gl_entries"("posting_date");

-- CreateIndex
CREATE INDEX "gl_entries_property_id_posting_date_idx" ON "gl_entries"("property_id", "posting_date");

-- CreateIndex
CREATE INDEX "gl_lines_account_code_posting_date_idx" ON "gl_lines"("account_code", "posting_date");

-- CreateIndex
CREATE INDEX "gl_lines_partner_type_partner_id_idx" ON "gl_lines"("partner_type", "partner_id");

-- CreateIndex
CREATE UNIQUE INDEX "gl_lines_entry_id_line_no_key" ON "gl_lines"("entry_id", "line_no");

-- AddForeignKey
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_parent_code_fkey" FOREIGN KEY ("parent_code") REFERENCES "ledger_accounts"("code") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_entries" ADD CONSTRAINT "gl_entries_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "gl_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "gl_entries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_account_code_fkey" FOREIGN KEY ("account_code") REFERENCES "ledger_accounts"("code") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ------------------------------------------------------------------ Ràng buộc sổ kế toán
ALTER TABLE "gl_lines" ADD CONSTRAINT "gl_lines_amount_chk" CHECK ("debit" >= 0 AND "credit" >= 0 AND (("debit" > 0) <> ("credit" > 0)));
ALTER TABLE "ledger_accounts" ADD CONSTRAINT "ledger_accounts_code_chk" CHECK ("code" ~ '^[0-9]{3,10}$');
ALTER TABLE "accounting_periods" ADD CONSTRAINT "accounting_periods_month_chk" CHECK ("month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$');

-- Dòng bút toán: lấy ngày hạch toán của chứng từ, chặn tài khoản tổng hợp / ngừng dùng và kỳ đã khoá
CREATE FUNCTION gl_line_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d date; ok boolean;
BEGIN
  SELECT posting_date INTO d FROM gl_entries WHERE id = NEW.entry_id;
  NEW.posting_date := d;
  SELECT is_postable AND is_active INTO ok FROM ledger_accounts WHERE code = NEW.account_code;
  IF NOT coalesce(ok, false) THEN
    RAISE EXCEPTION 'GL_ACCOUNT_NOT_POSTABLE: tài khoản % không hạch toán trực tiếp được', NEW.account_code USING ERRCODE = 'P0001';
  END IF;
  IF EXISTS (SELECT 1 FROM accounting_periods WHERE month = to_char(d, 'YYYY-MM') AND status = 'CLOSED') THEN
    RAISE EXCEPTION 'GL_PERIOD_CLOSED: kỳ % đã khoá sổ', to_char(d, 'MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gl_line_before_insert BEFORE INSERT ON "gl_lines" FOR EACH ROW EXECUTE FUNCTION gl_line_before_insert();

CREATE FUNCTION gl_entry_before_insert() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM accounting_periods WHERE month = to_char(NEW.posting_date, 'YYYY-MM') AND status = 'CLOSED') THEN
    RAISE EXCEPTION 'GL_PERIOD_CLOSED: kỳ % đã khoá sổ', to_char(NEW.posting_date, 'MM/YYYY') USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER gl_entry_before_insert BEFORE INSERT ON "gl_entries" FOR EACH ROW EXECUTE FUNCTION gl_entry_before_insert();

-- Đã ghi sổ là bất biến: sửa sai bằng chứng từ đảo
CREATE FUNCTION gl_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'GL_IMMUTABLE: chứng từ đã ghi sổ không sửa, không xoá được; hãy lập chứng từ đảo' USING ERRCODE = 'P0001';
END $$;
CREATE TRIGGER gl_lines_immutable BEFORE UPDATE OR DELETE ON "gl_lines" FOR EACH ROW EXECUTE FUNCTION gl_immutable();
CREATE TRIGGER gl_entries_immutable BEFORE UPDATE OR DELETE ON "gl_entries" FOR EACH ROW EXECUTE FUNCTION gl_immutable();

-- Mỗi chứng từ phải cân Nợ = Có và có ít nhất 2 dòng, kiểm tra khi commit
CREATE FUNCTION gl_entry_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE dr numeric; cr numeric; n int;
BEGIN
  SELECT coalesce(sum(debit), 0), coalesce(sum(credit), 0), count(*) INTO dr, cr, n FROM gl_lines WHERE entry_id = NEW.entry_id;
  IF n < 2 OR dr <> cr THEN
    RAISE EXCEPTION 'GL_UNBALANCED: chứng từ không cân (Nợ %, Có %, % dòng)', dr, cr, n USING ERRCODE = 'P0001';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER gl_entry_balanced AFTER INSERT ON "gl_lines" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION gl_entry_balanced();
