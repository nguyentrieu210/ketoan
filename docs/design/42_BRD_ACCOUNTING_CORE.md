# BRD — Accounting Core (Kế toán lõi, chuẩn TT99/2025)

> **App / slug:** `saas-core` · module **Accounting Core** · nền **Hello world SaaS core** (`C:\Hello world\saas-core-api`)
> **Loại:** SaaS multi-tenant (control plane + metadata engine + dynamic CRUD + RBAC + audit đã có).
> **Trạng thái BRD:** DRAFT — chờ duyệt Cổng 2 (khóa nghiệp vụ trước khi code).
> **Phạm vi (1 dòng):** đa pháp nhân (multi-company) trong 1 tenant · COA TT99 theo từng công ty · kỳ kế toán (tháng/quý) + niên độ · chứng từ header–lines · duyệt chi đa cấp theo hạn mức · GL/sổ cái · khóa sổ (theo kỳ + rolling-date) + kết chuyển lãi lỗ · trial balance + BCTC cơ bản (B01/B02). **CHỈ CORE.**
> **Stack chốt:** React SPA + shadcn/ui + TanStack Table + RHF/Zod + Recharts · Cloudflare Worker (Hono) + D1 (PLATFORM_DB / CUSTOMER_DB) + R2.
> **Chuẩn kế toán:** kế toán KÉP, Thông tư **99/2025** (hiệu lực 01/01/2026), Luật Kế toán 88/2015. Tiền = **INTEGER đồng VND**.
> **Nền tảng tham chiếu:** base `accounting_lite` (migration `0007_accounting_lite.sql`) — BRD này **MỞ RỘNG** nền đó, không làm lại. Spec nghiệp vụ tham chiếu app Frappe `vn_accounting` (chỉ là SPEC, không port code).

## Mục lục & cảnh báo Precedence
1. Vấn đề · 2. Mục tiêu & Quy tắc bất biến · 3. Actor & Vai trò · 4. Thực thể dữ liệu (đa pháp nhân) · 5. Luồng nghiệp vụ · 6. Ma trận phân quyền & API · 7. Thông số màn hình · 8. Ngoài phạm vi · 9. Ràng buộc đã chốt · 10. Phi chức năng & màu · 11. Quyết định ĐÃ CHỐT (2026-07-07) · 12. Addendum (rà soát toàn vẹn).

> ⚠️ Tài liệu đã qua rà soát toàn vẹn (completeness critic). Khi **Mục 4/6/7 mâu thuẫn với Mục 12 → theo Mục 12** (thẩm quyền cuối). Chi tiết schema D1 nằm ở tài liệu song hành `43_ACCOUNTING_CORE_DATA_MODEL.md`.

---

## 1. Vấn đề

- **Sổ cái không suy được từ chứng từ.** Base hiện lưu tiền `REAL`, so cân bằng bằng `!==` → voucher đáng lẽ cân vẫn fail hoặc lệch nhỏ lọt qua; số dư TK không tin cậy.
- **Chứng từ đã ghi sổ bị mất dấu vết.** `cancelVoucherService` **hard-delete** GL entries khi hủy → trái nguyên tắc kế toán (chứng từ posted bất biến, sửa sai chỉ bằng đảo bút toán). Không truy vết được.
- **Ghi sổ không nguyên tử.** `postVoucher` chèn GL từng dòng rồi mới update header, **không transaction** → lỗi giữa chừng để lại GL rác trong khi voucher vẫn `draft`.
- **Không có kế toán kép đúng chuẩn VN.** Base mới có ledger chung; thiếu COA TT99 (loại 1–9), thiếu kết chuyển lãi lỗ (5/7→911, 6/8→911, 911→4212), thiếu BCTC.
- **Không khóa sổ.** Chứng từ kỳ cũ vẫn sửa/xóa được sau khi báo cáo đã nộp → số liệu quá khứ không bất biến.
- **Đánh số chứng từ thủ công.** `voucher_no` client tự nhập, trùng chỉ ném lỗi UNIQUE thô; không có naming series liên tục theo loại/kỳ.
- **RBAC chưa gắn.** `accounting.service` chỉ nhận `actorUserId` để audit, **chưa gọi `requirePermission`** → ai gọi thẳng API cũng post/cancel được, bất kể vai trò.
- **Niên độ đọc sai id.** Bug `fiscal_year_id` luôn set NULL (đọc `JSON.parse(data_json).id` không tồn tại) → không lần được niên độ từ voucher.

## 2. Mục tiêu & Quy tắc bất biến

### 2A. Mục tiêu định lượng
- 100% GL entry sinh từ voucher **posted**; 0 dòng GL mồ côi (không transaction rác).
- Trial balance **tổng Nợ = tổng Có tuyệt đối** (tiền integer, không sai số float).
- Mọi voucher post: tổng Nợ = tổng Có và > 0, ngược lại chặn `422 VOUCHER_NOT_BALANCED`.
- Mọi thao tác đổi tiền/trạng thái/khóa sổ có **audit before/after**; 0 thao tác nhạy cảm không log.
- Mỗi kỳ kết chuyển lãi lỗ **đúng 1 lần**; chặn kỳ chồng lấn.
- 100% chứng từ có ngày ≤ ngày khóa sổ bị chặn tạo/sửa/hủy.

### 2B. Quy tắc nghiệp vụ BẤT BIẾN (hiến pháp module)
1. **Tiền = INTEGER đồng VND.** Không REAL/float. So cân bằng bằng số nguyên. `amount_in_words` sinh lúc POST.
2. **Số dư SUY DIỄN**, không lưu cột số dư tĩnh trên `accounts`. Trial balance / số dư TK tính lúc query từ GL.
3. **Chứng từ posted BẤT BIẾN.** Cấm sửa tiền/TK/loại, cấm hard-delete. Sửa sai chỉ bằng **cancel** (ghi `cancelled_by/at/reason` + sinh GL đảo dấu, KHÔNG xóa GL gốc) hoặc **reversal** (voucher đảo `reversal_of`).
4. **GL chỉ sinh khi POST**, đi qua service ghi sổ; TUYỆT ĐỐI không insert thẳng GL ngoài luồng post.
5. **Không hạch toán vào TK tổng hợp** (`is_group=1`) và TK `inactive`.
6. **Cân Nợ = Có** bắt buộc khi post (integer, tuyệt đối).
7. **Số phiếu cấp ATOMIC lúc POST** qua bảng `accounting_sequences` trong transaction; liên tục theo (company, loại, **năm**), **reset theo năm**; format `{TYPE}-{YYYY}-{NNNN}` (vd `JV-2026-0001`).
8. **Khóa sổ 2 lớp:** (a) **theo KỲ** — chặn POST/sửa/hủy chứng từ rơi vào `accounting_periods.status='closed'`; (b) **rolling-date** — chặn tạo/sửa/hủy chứng từ có `posting_date ≤ closing_date`. Bỏ khóa bắt buộc nhập lý do; khóa tự động chỉ dời tiến; mở lại kỳ ghi log.
9. **Kết chuyển lãi lỗ:** 5/7 → Nợ TK / Có 911; 6/8 → Nợ 911 / Có TK; chốt lãi (>0) Nợ 911/Có 4212, lỗ (<0) Nợ 4212/Có 911. Dùng voucher kết chuyển riêng để giữ audit từng dòng.
10. **Audit append-only**, before/after JSON, chỉ thêm.
11. **Phân quyền enforce Ở SERVER** bằng RBAC + tenant isolation (`WHERE tenant_id = ?`) **+ company isolation** (`AND company_id IN (<công ty user được phép>)`); UI chỉ ẩn/hiện nút.
12. **Toàn bộ ghi sổ nguyên tử** (D1 batch): insert N GL + update header trong 1 transaction.
13. **1 tenant = NHIỀU pháp nhân.** Mọi bảng ledger + niên độ/kỳ/naming/khóa sổ gắn `company_id` NOT NULL; mọi UNIQUE/index/WHERE gồm `company_id`. COA khai theo **từng company** (seed từ template TT99 chung). Chọn công ty đang làm việc qua header `X-Company-Id` (company switcher); mọi voucher thuộc đúng 1 company, không hạch toán chéo công ty.
14. **Ghi sổ THEO KỲ.** Mỗi GL entry gắn `period_id` suy từ (`company_id`, `posting_date`); POST vào kỳ `closed` bị chặn (`409 PERIOD_CLOSED`). Đóng/mở kỳ là thao tác riêng có audit.
15. **Duyệt chi ĐA CẤP theo hạn mức.** Voucher tới ngưỡng cấu hình (`approval_rules`) phải qua đủ các cấp duyệt (`voucher_approvals`) mới được POST: `draft → pending_approval → approved → posted`; dưới ngưỡng đi thẳng `draft → posted`. Reject → quay lại `draft`.

## 3. Actor & Vai trò

| Vai trò (role_code) | Nhiệm vụ | Phạm vi dữ liệu (row-level) | Quyền thao tác chính |
|---|---|---|---|
| **chief_accountant** (Kế toán trưởng) | Chốt sổ, đóng/mở kỳ, khóa sổ, kết chuyển, **duyệt cấp cao** (chi vượt hạn mức) | Các công ty được gán (`user_companies`); có thể `all` | Full COA/voucher/post/cancel/đóng-mở kỳ/khóa sổ/kết chuyển/BCTC + **approve/reject** cấp chief/director |
| **general_accountant** (Kế toán viên) | Lập & post chứng từ thường, quản danh mục, **duyệt cấp cơ sở** | Các công ty được gán (đọc/ghi nghiệp vụ) | COA read/write, voucher create/update-draft/submit/**post** (khi đã approved), cancel (≤ hạn mức), **approve** cấp general, xem sổ/BCTC. KHÔNG đóng kỳ/khóa sổ. |
| **accountant_viewer** (Kế toán xem) | Tra cứu, xuất báo cáo | Các công ty được gán (read-only) | Xem COA/voucher/GL/trial balance/BCTC, export. Cấm mọi ghi/duyệt. |
| **tenant_admin** (Quản trị tenant) | Cấu hình, phân quyền, cấu hình công ty/kỳ/khóa sổ/hạn mức duyệt | Toàn bộ tenant (mọi company) | Quản user/role/**company + gán user_companies**, cấu hình `approval_rules`; KHÔNG tự post chứng từ (tách nhiệm vụ) |

**Mô hình tổ chức:** 1 tenant chứa **nhiều pháp nhân (company)**; phạm vi dữ liệu = **company-level trong tenant**. User được gán 1..n company (bảng `user_companies`) hoặc `all`; mọi row-level `WHERE` + endpoint lọc theo `company_id` user được phép. Company đang làm việc chọn qua **company switcher** (gửi header `X-Company-Id`, server verify user có quyền company đó). Kế toán không phân theo phòng/ban trong 1 company. User kiêm nhiều role → quyền **HỢP (union)**. Thứ tự ưu tiên: `all > team > own` (module này chủ yếu `all` trong phạm vi company được gán).

> **Đã chốt (2026-07-07):** duyệt chi **đa cấp theo hạn mức** cấu hình bằng `approval_rules` (bậc thang mức tiền → vai trò duyệt bắt buộc); ghi vết từng cấp ở `voucher_approvals` — xem Mục 5.1b, Mục 6, Mục 9.

## 4. Thực thể dữ liệu

> Quy ước: id `TEXT` UUID/prefix (`acc`,`vch`,`gl`…). `created_at/updated_at` ISO UTC. Tiền **INTEGER** đồng. Enum `TEXT + CHECK IN(...)`. Chi tiết đầy đủ (kiểu/khóa/Zod/DB) ở `43_ACCOUNTING_CORE_DATA_MODEL.md`. Đây là bản tóm nghiệp vụ.

### 4A. Master data — khai bằng DOCTYPE (Metadata Engine, không đẻ bảng cứng)
- **FiscalYear** (doctype đã có, **gắn `company_id`**): `company_id`, `fiscal_year_code`, `start_date`, `end_date`, `status` (open|closed). Đọc qua Dynamic CRUD; niên độ khai theo từng company.
- **Party** (doctype — đối tượng công nợ TK 131/331): `party_type` (Customer|Supplier), `party_name`, `tax_code`. Dùng cho TK lưỡng tính.
- **FSTemplate / FSTemplateLine** (doctype — mẫu BCTC data-driven): map mã số chỉ tiêu ↔ tiền tố số hiệu TK, đổi Thông tư không sửa code.

> **AccountingPeriod (kỳ tháng/quý) ĐÃ CHỐT là BẢNG CỨNG** (xem 4B) — không còn doctype tùy chọn — vì khóa sổ theo kỳ cần guard nhanh khi POST + ràng buộc UNIQUE theo company/niên độ.

### 4B. Ledger & multi-company — BẢNG CỨNG (giữ 4 bảng của 0007, mở rộng + bảng mới)

> **Q1 ĐÃ CHỐT:** thêm cột `company_id` NOT NULL + FK + index vào **accounts, fiscal_years, accounting_periods, accounting_vouchers, general_ledger_entries, accounting_sequences, books_closing**. `accounting_voucher_lines` kế thừa company qua voucher (không lặp cột bắt buộc). Mọi UNIQUE gồm `company_id`.

- **companies** *(MỚI — pháp nhân trong tenant)* — `tenant_id`, `code`, `name`, `tax_code`, `accounting_regime` (TT99|TT200|TT133, default **TT99**), `base_currency` (default **VND**), `status`, `created_at/updated_at/deleted_at`. UNIQUE(tenant_id, code). Mỗi tenant có 1..n công ty.
- **user_companies** *(MỚI — phân quyền theo công ty)* — `tenant_id`, `user_id`, `company_id` (hoặc `company_id='*'` = all). Xác định user được thao tác trên company nào; server lọc mọi truy vấn theo tập này.
- **accounts** *(đã có, **+company_id**)* — COA: `company_id`, `account_code`, `account_name`, `account_type` (asset|liability|equity|income|expense), `parent_account_id`, `is_group`, `status`. **Thêm:** `root_type` (Asset/Liability/Equity/Income/Expense — suy từ tiền tố 1–9), `account_number` (số hiệu TT99). UNIQUE(company_id, account_code). COA khai theo **từng company**, seed từ template TT99 chung.
- **accounting_periods** *(MỚI — kỳ tháng/quý, Q2)* — `company_id`, `fiscal_year_id`, `period_type` (month|quarter), `period_no`, `start_date`, `end_date`, `status` (open|closed, default open), `closed_at`, `closed_by`. UNIQUE(company_id, fiscal_year_id, period_type, period_no).
- **accounting_vouchers** *(đã có, mở rộng, **+company_id**)* — header: `company_id`, `voucher_type` (JV|RV|PV|SI|PI|**PA** kết chuyển|**REV** đảo), `voucher_no`, `posting_date`, `fiscal_year_id`, `period_id`, `status` (draft|**pending_approval**|**approved**|posted|cancelled), `party_type/party_id`, `total_debit`/`total_credit` **(→ INTEGER)**, `remarks`, `created_by/posted_by/posted_at/cancelled_by/cancelled_at`. **Thêm:** `reversal_of` (FK self), `cancel_reason`, `amount_in_words`. UNIQUE(company_id, voucher_type, voucher_no).
- **accounting_voucher_lines** *(đã có)* — child (kế thừa company qua voucher): `account_id`, `debit`/`credit` **(→ INTEGER)**, `party_type/party_id`, `description`, `line_no`.
- **general_ledger_entries** *(đã có, mở rộng, **+company_id**)* — sổ cái: sinh khi post, `company_id`, `account_id`, `debit`/`credit` **(→ INTEGER)**, `party_type/party_id`, `posting_date`, `period_id` (suy từ company+posting_date), `voucher_no`. **Thêm:** `is_reversal` (0/1) để phân biệt bút toán đảo (thay hard-delete).
- **accounting_sequences** *(MỚI, **+company_id**)* — naming series atomic: `company_id`, `voucher_type`, `year` (YYYY), `next_no`. UNIQUE(company_id, voucher_type, year). Cấp số trong transaction lúc POST; **reset theo năm**, format `{TYPE}-{YYYY}-{NNNN}`.
- **books_closing** *(MỚI, **+company_id**)* — khóa sổ rolling-date: 1 hàng/company: `company_id`, `closing_date`, `auto_close_enabled`, `auto_close_offset_days`.
- **books_closing_log** *(MỚI, append-only)* — audit khóa sổ: `company_id`, `action` (close|unlock|auto_close|close_period|open_period), `closing_date`, `reason`, `executed_by`, `executed_at`.
- **approval_rules** *(MỚI — bậc thang duyệt chi, Q4)* — `company_id`, `voucher_type`, `level`, `min_amount`, `max_amount`, `required_role`, `sort_order`. Cấu hình mức tiền → cấp duyệt (vd <5tr tự động; 5–50tr cần general→chief; >50tr thêm director).
- **voucher_approvals** *(MỚI — vết duyệt từng cấp, Q4, append-only)* — `voucher_id`, `level`, `approver_role`, `approver_user_id`, `action` (approve|reject), `acted_at`, `note`.

**Trạng thái dẫn xuất KHÔNG lưu cột cứng:** số dư TK = `SUM(debit-credit)` từ GL (trong 1 company); trial balance = `GROUP BY account_id`; lãi/lỗ kỳ = tổng phát sinh 5/7 − 6/8 (loại trừ chứng từ chạm 911).

**Index bắt buộc:** `idx_gl_company_account(company_id, account_id, posting_date)`, `idx_gl_company_period(company_id, period_id)`, `idx_vouchers_company_no(company_id, voucher_no)`, `idx_accounts_company(company_id)`, `idx_seq(company_id, voucher_type, year)`, `idx_periods_company_fy(company_id, fiscal_year_id)`, `idx_user_companies(tenant_id, user_id)`.

> **Hợp nhất (consolidation) = OUT-OF-SCOPE core.** Không làm báo cáo hợp nhất ở MVP, nhưng mọi row đã gắn `company_id` nên **dữ liệu đã sẵn sàng** để cộng gộp nhiều pháp nhân ở phase báo cáo tương lai.

## 5. Luồng nghiệp vụ

> **Company context (áp cho MỌI luồng Mục 5):** mỗi request kèm header `X-Company-Id`; server verify user có company đó trong `user_companies` (else `403 COMPANY_FORBIDDEN`) rồi gán/kiểm `company_id` cho mọi thao tác. Không thao tác chéo công ty.

### 5.1 Lập → (duyệt nếu tới hạn mức) → POST chứng từ (JV/RV/PV)
**Bối cảnh:** `accounting_vouchers`; status `draft → [pending_approval → approved →] posted → cancelled`; whitelist: post chỉ từ `draft` (dưới ngưỡng) hoặc `approved` (đã đủ cấp duyệt), cancel chỉ từ posted.
- **B1 Lập nháp:** actor `general_accountant`. Gán `company_id` từ context. Ghi INSERT header (`draft`) + N lines trong **1 batch**. Validate: ≥1 line; mỗi account tồn tại (`ACCOUNT_NOT_FOUND`), thuộc đúng company, không inactive (`ACCOUNT_INACTIVE`), không group (`ACCOUNT_IS_GROUP`). Chưa ép cân bằng ở draft. Audit `voucher.created`.
- **B2 Sửa nháp** *(bổ sung mới — base thiếu):* PATCH lines của draft; ghi đè lines cũ trong batch. Chỉ khi `status=draft`.
- **B2b Xét ngưỡng duyệt:** khi submit, service tra `approval_rules` (company, voucher_type, tổng tiền). Dưới ngưỡng thấp nhất → cho POST trực tiếp. Tới ngưỡng → chuyển `status=pending_approval` và đi luồng **5.1b**.
- **B3 POST:** actor có quyền `voucher_post`. **Điều kiện server:** (a) status ∈ {draft (dưới ngưỡng), approved} — else `409 VOUCHER_ALREADY_POSTED` / `422 APPROVAL_REQUIRED`; (b) tính lại tổng integer, chặn nếu `totalDebit ≠ totalCredit` hoặc `≤0` (`422 VOUCHER_NOT_BALANCED`); (c) tìm FiscalYear (theo company) khớp `posting_date`, chặn `closed` (`409 FISCAL_YEAR_CLOSED`) hoặc không có (`422 FISCAL_YEAR_NOT_FOUND`); (d) xác định `period_id` từ (company, posting_date), chặn nếu kỳ `closed` (`409 PERIOD_CLOSED`) hoặc không có kỳ (`422 PERIOD_NOT_FOUND`); (e) chặn `posting_date ≤ closing_date` (`409 BOOKS_CLOSED`); (f) **cấp số** từ `accounting_sequences` atomic (key company+type+year); (g) sinh GL từng line (gắn `company_id`, `period_id`); (h) update `status=posted`, set `fiscal_year_id = fy.id` (fix bug), `period_id`, `posted_by/at`. **Tất cả (f)(g)(h) trong 1 D1 batch.** Audit `voucher.posted`.
- **Ngoại lệ:** double-submit → nút disabled+loading, idempotency-key; mất mạng giữa post → batch rollback, voucher vẫn draft/approved (không GL rác); transition sai → 409; gọi thẳng API thiếu quyền → 403; hàng ngoài tenant/company → 404/403.

### 5.1b Duyệt chi đa cấp theo hạn mức (Q4)
**Bối cảnh:** voucher `status=pending_approval`; các cấp duyệt do `approval_rules` quy định (bậc thang mức tiền → `required_role`, `sort_order`).
- **B1 Xác định chuỗi cấp:** service lấy các rule khớp (company, voucher_type, khoảng `min_amount..max_amount`) sắp theo `sort_order` → danh sách cấp phải duyệt (vd general → chief → director).
- **B2 Duyệt từng cấp:** người có `required_role` của cấp hiện hành gọi `/vouchers/:id/approve`; ghi 1 dòng `voucher_approvals(level, approver_role, approver_user_id, action=approve)`. Khi cấp cuối approve → `status=approved` (sẵn sàng POST ở 5.1 B3).
- **B3 Từ chối:** bất kỳ cấp gọi `/vouchers/:id/reject` (bắt buộc `note`) → ghi `action=reject`, `status` quay về `draft` để sửa/gửi lại.
- **Ngoại lệ:** duyệt sai cấp/không đủ vai trò → `403`; duyệt voucher không ở `pending_approval` → `409 NOT_PENDING`; approve khi đã đủ cấp → idempotent/`409`.

### 5.2 Cancel / Reversal (sửa sai chứng từ posted)
**Bối cảnh:** posted bất biến. **Cancel:** actor đủ quyền + trong hạn mức; **KHÔNG hard-delete GL** → sinh GL đảo dấu (`is_reversal=1`, cùng `company_id`) + set `status=cancelled`, `cancelled_by/at`, `cancel_reason` (bắt buộc). Chặn nếu kỳ đã `closed` (`409 PERIOD_CLOSED`) hoặc `posting_date ≤ closing_date` (`409 BOOKS_CLOSED`). **Reversal:** tạo voucher mới `voucher_type=REV` (cùng company), `reversal_of=<id gốc>`, đảo Nợ/Có, post bình thường. Audit `voucher.cancelled` / `voucher.reversed`.
- **Ngoại lệ:** cancel voucher không posted → `409 VOUCHER_NOT_POSTED`; cancel trong kỳ đã khóa/đã đóng → 409; vượt hạn mức → 403 (cần chief_accountant).

### 5.3 Kết chuyển lãi lỗ cuối kỳ (Profit Allocation)
**Bối cảnh:** voucher `voucher_type=PA`. Actor `chief_accountant`.
- **B1 Lấy số liệu:** service tổng hợp phát sinh thuần từ GL: TK đầu 5/7 (Có−Nợ), 6/8 (Nợ−Có), **loại trừ mọi dòng chạm 911**. TK đích 911, 4212 chọn theo tiền tố số hiệu, `is_group=0`, ưu tiên số ngắn nhất.
- **B2 Sinh dòng:** mỗi TK 5/7 → 1 cặp (Nợ TK / Có 911); mỗi TK 6/8 → (Nợ 911 / Có TK). `profit = total_income − total_expense`; lãi → Nợ 911/Có 4212, lỗ → Nợ 4212/Có 911.
- **B3 POST:** như 5.1 → sinh JE cân Nợ=Có. Audit.
- **Ngoại lệ:** kỳ (from..to) chồng voucher PA đã posted khác → `409 PERIOD_ALREADY_ALLOCATED`; không tìm thấy 911/4212 → `422 TARGET_ACCOUNT_NOT_FOUND`.

### 5.4 Đóng/mở kỳ + Khóa sổ / Bỏ khóa sổ
Actor `chief_accountant`; thao tác theo **company** đang chọn.
- **Đóng kỳ (Q2):** set `accounting_periods.status='closed'`, `closed_at/closed_by`; từ đó POST/sửa/hủy chứng từ rơi vào kỳ này bị chặn (`409 PERIOD_CLOSED`). Ghi `books_closing_log(action=close_period)`. **Mở lại kỳ:** bắt buộc `reason`, set `status='open'`, ghi `open_period`.
- **Khóa sổ rolling-date:** set `books_closing.closing_date = date` (theo company), ghi `books_closing_log(action=close)`. Chỉ dời tiến. **Bỏ khóa:** bắt buộc `reason`, ghi log `unlock`. **Auto-close** (scheduler daily, nếu bật): dời `closing_date = today − offset_days`, ghi `auto_close`. Audit mọi lần.
- **Ngoại lệ:** lùi ngày khóa → `422 CLOSING_DATE_BACKWARD` (trừ bỏ khóa có lý do); bỏ khóa/mở kỳ thiếu lý do → `422`.

### 5.5 Trial balance & BCTC
Read-only, actor có `trial_balance_view`/`fs_view`. Trial balance: GROUP BY account từ GL trong khoảng ngày. BCTC (B01 CĐKT / B02 KQKD): engine parse FSTemplate — `Số dư TK` (theo tiền tố + hậu tố `:DU_NO`/`:DU_CO` cho TK lưỡng tính), `Tổng mã số`, `Nhập tay`. B02 **loại trừ chứng từ chạm 911**.

## 6. Ma trận phân quyền & API

> Mọi endpoint Hono qua middleware `auth (ctx.user)` + **`resolveCompany(X-Company-Id)`** (verify user thuộc company qua `user_companies`) + `requirePermission({module:'accounting', doctype, action, scope})` + tenant **và company** filter. **Deny by default.** UI chỉ ẩn nút. Mã lỗi: 403 thiếu quyền/ngoài company · 404 ngoài tenant · 409 vi phạm bất biến/khóa sổ/kỳ đóng · 422 dữ liệu sai/chưa đủ duyệt · 401 hết phiên.

| Chức năng | Method | Endpoint | chief_acct | gen_acct | viewer | admin | Chặn ở SERVER |
|---|---|---|---|---|---|---|---|
| List/Get công ty | GET | `/companies`, `/companies/:id` | ✓ | ✓ | ✓ | ✓ | chỉ company user được gán (`user_companies`) |
| Tạo/Sửa công ty + gán user | POST/PATCH | `/companies`, `/companies/:id`, `/companies/:id/users` | — | — | — | ✓ | `company_manage` (tenant_admin) |
| List/Get COA | GET | `/accounts`, `/accounts/:id` | ✓ | ✓ | ✓(xem) | ✓ | `WHERE tenant_id=? AND company_id=?` |
| Tạo/Sửa COA | POST/PATCH | `/accounts`, `/accounts/:id` | ✓ | ✓ | — | — | `account_manage`; theo company; chặn sửa nếu đã có GL |
| List/Get voucher | GET | `/vouchers`, `/vouchers/:id` | ✓ | ✓ | ✓ | ✓ | tenant + company filter |
| Tạo nháp | POST | `/vouchers` | ✓ | ✓ | — | — | `voucher_create`; gán company từ context |
| Sửa nháp | PATCH | `/vouchers/:id` | ✓ | ✓ | — | — | `voucher_update_draft`; chỉ status=draft |
| **Duyệt (từng cấp)** | POST | `/vouchers/:id/approve` | ✓ | ✓(cấp general) | — | — | `voucher_approve`; đúng `required_role` của cấp hiện hành; chỉ status=pending_approval; đủ cấp cuối → approved |
| **Từ chối** | POST | `/vouchers/:id/reject` | ✓ | ✓ | — | — | `voucher_approve`; note bắt buộc; về draft |
| **Post** | POST | `/vouchers/:id/post` | ✓ | ✓ | — | — | `voucher_post`; kiểm cân+niên độ+kỳ+khóa sổ+đủ duyệt |
| **Cancel** | POST | `/vouchers/:id/cancel` | ✓ | ✓(≤hạn mức) | — | — | `voucher_cancel`; reason bắt buộc; sinh GL đảo |
| Kết chuyển | POST | `/period-allocation` | ✓ | — | — | — | `period_allocate`; theo company; chặn kỳ chồng |
| Đóng/Mở kỳ | POST | `/periods/:id/close`, `/periods/:id/open` | ✓ | — | — | — | `period_close`; mở kỳ cần reason |
| Cấu hình hạn mức duyệt | GET/POST/PATCH | `/approval-rules` | ✓(xem) | — | — | ✓ | `approval_rule_manage` (tenant_admin) |
| Khóa/Bỏ khóa | POST | `/books-closing`, `/books-closing/unlock` | ✓ | — | — | — | `books_close`; theo company; chỉ dời tiến / reason |
| General ledger | GET | `/gl` | ✓ | ✓ | ✓ | ✓ | `ledger_view` |
| Trial balance | GET | `/trial-balance` | ✓ | ✓ | ✓ | ✓ | `trial_balance_view` |
| BCTC B01/B02 | GET | `/financial-statements` | ✓ | ✓ | ✓ | ✓ | `fs_view` |

> **KHÔNG expose endpoint DELETE** cho voucher/GL (bất biến). COA/master data/company xóa = soft-delete + chặn nếu đã dùng. Mọi endpoint nghiệp vụ (trừ `/companies*`) đều bắt buộc header `X-Company-Id` hợp lệ.

## 7. Thông số màn hình

> **NGUỒN THIẾT KẾ (design reference) = FE Vue MISA AMIS / `vn_accounting`** (`C:\Toka\vn_accounting\frontend`) — chỉ lấy **bố cục / luồng / UX / vocabulary Nợ-Có**. **STACK THỰC THI = React + shadcn/ui** (chuẩn AppWeb) trên **REST Cloudflare Worker + D1** sạch (KHÔNG Frappe, KHÔNG port code Vue). Nguyên tắc: *"giữ UX MISA, code lại React/shadcn"*.
> **Chi tiết màn hình bám FE Vue thật → tài liệu song hành `44_SCREEN_BLUEPRINT_FROM_MISA.md`** (mỗi màn: nguồn Vue tham chiếu, bố cục + map component shadcn, cột/field, thao tác, luồng, map endpoint REST). Mục 7 dưới đây là **tóm tắt canonical**; khi cần dựng chi tiết → đọc file 44.

> SHELL desktop: Sidebar thu gọn 234/64px + Topbar (**company switcher** chọn công ty đang làm việc → set `X-Company-Id`, Ctrl+K, user menu, theme 3 chế độ, chuông) + data table — **khung bám App.vue/AppSidebar/AppTopbar của MISA, dựng bằng SidebarProvider + Tabs + DropdownMenu shadcn**. MOBILE: MobileTopbar (có company switcher) + BottomNav + FAB (+). Mỗi màn đủ **6 trạng thái**: loading skeleton / empty-chưa-có / empty-lọc-không-ra / error (tiếng Việt, nút Thử lại) / permission-denied / success-toast. Design tokens giữ từ MISA (primary `#1B4DFF`, **khoá sổ tím `#7A5AF8`**, card radius 10px, badge pill có dot). Company switcher đổi công ty → reload dữ liệu theo company; user chỉ thấy công ty được gán.

### 7A. Nghiệp vụ kế toán *(bám UX Vue MISA — chi tiết ở file 44 Nhóm C/D/F/G)*
- **7A.1 Chart of Accounts** *(MISA `MasterGenericList.vue` → tree table, file 44 §C.3)* — Route `/accounting/accounts`. Cây COA (**TanStack Table dạng cây** theo `parent_account_id`): checkbox → STT → số hiệu → tên TK → loại/root_type → is_group → hành động. Filter root_type, is_group giữ qua URL. Mobile: card list theo nhóm. `Sheet`/FormDrawer: link-field `parent_account` (`Combobox` searchable). Chặn sửa số hiệu nếu đã có GL. Hub danh mục + Party (KH/NCC TK 131/331) theo `MasterHub.vue`/`MasterGenericList.vue` (file 44 §C.1–C.2).
- **7A.2 Vouchers (danh sách + form)** *(MISA `CashListTab.vue` + `CashVoucherFormPage.vue`, file 44 §D.2–D.9 — MÀN LÕI)* — Route `/accounting/vouchers?type=&status=`. **Danh sách bám CashListTab**: 3 thẻ chỉ số (thu/chi/tồn quỹ) + toolbar split-button "Thu tiền ▾/Chi tiền ▾" + filter Kỳ/Trạng thái + search + ẩn/hiện cột; **TanStack Table** sticky cột đầu (checkbox+số phiếu) & cuối (trạng thái+actions): checkbox → STT → số phiếu (badge lock nếu khoá) → ngày → loại → diễn giải → thu/chi (format nghìn, phải) → status badge (draft/pending_approval/approved/posted/cancelled, pill+dot) → hành động (submit/approve/reject/post/cancel theo status+quyền+cấp). Bulk action bar nổi: post/huỷ/in/xoá (enable theo trạng thái hợp lệ). Mobile: card. **Form nhập chứng từ = full-page bám CashVoucherFormPage**: topbar breadcrumb + badge trạng thái + banner khoá; thân = **2 header card** (đối tượng `Combobox` + ngày/số phiếu) + **lưới hạch toán Nợ/Có `<JournalGrid>`** (account picker `Popover`+`Command`, Nợ/Có integer phân cách nghìn, ép ≥1 dòng, **chênh lệch Nợ−Có realtime, disable Post tới khi cân**) + **footer sticky** (đính kèm R2 kéo-thả + tổng tiền + bằng chữ + split-button Cất Ctrl+S). Panel Xem nhanh = `Sheet` phải (file 44 §D.3). Nếu tới ngưỡng duyệt: **timeline các cấp duyệt** (`voucher_approvals`) + nút Duyệt/Từ chối đúng cấp. Nút bước tiếp: Lưu nháp → Gửi duyệt / Ghi sổ.
- **7A.3 Kết chuyển lãi lỗ** *(MISA `gl/AllocationTab.vue`, file 44 §G.1)* — Route `/accounting/period-allocation`. Dropdown "Kỳ kết chuyển" → nút "Lấy số liệu" → `Table` preview dòng kết chuyển (Diễn giải, TK Nợ, TK Có, **Số tiền sửa được**, số dư trước/sau) + footer tổng doanh thu/chi phí/lãi-lỗ (bold, xanh/đỏ) → "Cất — sinh chứng từ PA". Chặn kỳ đã kết chuyển.
- **7A.4 Kỳ kế toán & Khóa sổ** *(MISA `gl/ClosingTab.vue`, file 44 §G.2)* — Route `/accounting/periods` + `/accounting/books-closing`. Lưới 2 cột: trái = **Card khoá sổ rolling-date có timeline trực quan** (chấm "đang khoá đến {date}" — pill "{n} chứng từ sẽ khoá" — ngày khoá mới `DatePicker`) + nút Khoá (đỏ) / Bỏ khoá (**xác nhận 2 bước inline, bắt buộc lý do**) + Card lịch sử `books_closing_log` + Bảng kỳ (tháng/quý) status open/closed + Đóng/Mở kỳ (mở bắt buộc lý do); phải = Card khoá tự động (`Switch` + offset N ngày) + Card breakdown số chứng từ bị khoá theo nhóm.
- **7A.5 Cấu hình hạn mức duyệt** *(tenant_admin — bám mẫu bảng config MISA)* — Route `/accounting/approval-rules`. `Table` bậc thang theo company + voucher_type: level, khoảng min–max, `required_role`, sort_order; thêm/sửa/xoá bậc qua `Sheet`.
- **7A.6 Số dư đầu kỳ** *(MISA `OpeningBalancePage.vue`, file 44 §H.1)* — Route `/accounting/opening`. Header 2 badge (tiến độ khai trình `Progress` + **cân đối Nợ=Có realtime** viền xanh/đỏ); lưới `Card` nhóm TK (Tiền mặt/Ngân hàng/131/331/khác) mỗi card badge Hoàn tất/Chưa nhập + nút [Nhập tay | Excel]. Modal Nhập tay = `<JournalGrid>` bút toán mở sổ; Modal Excel = **wizard 4 bước** (Tệp → Ghép cột → Kiểm tra → Ghi sổ) có stepper + hoàn tác.

### 7B. Báo cáo *(MISA master-detail — file 44 Nhóm I: catalog + 1 Report Viewer generic)*
> **Kiến trúc bám MISA:** Sổ cái / Trial Balance / BCTC **KHÔNG code từng màn riêng** — đều là entry catalog chạy qua **1 Report Viewer generic** (`reports/ReportViewer.vue`), bảng dựng động từ `{columns, rows, summary}` server trả về; thay `frappe query_report.run` bằng `GET /reports/:code`.
- **7B.0 Trung tâm báo cáo** *(MISA `ReportCenterPage.vue` + `ReportListPanel.vue`)* — Route `/accounting/reports?sel=<code>`. 2 cột: panel danh mục trái (badge mã + ⭐ yêu thích + tìm bỏ dấu) + Report Viewer phải (filter chip pill + bảng sticky, cột số phải tabular-nums âm bọc ngoặc, drill-down `indent*16px`, Xuất Excel client + In `@media print`).
- **7B.1 Sổ cái (GL)** — Route `/accounting/gl?account=&from=&to=`. Bảng phát sinh, filter TK + khoảng ngày, phân trang server X-Y/Z. Export. Render qua Report Viewer.
- **7B.2 Trial Balance** — Route `/accounting/trial-balance?from=&to=`. Bảng: TK | tên | phát sinh Nợ | phát sinh Có | số dư; dòng tổng kiểm Nợ=Có. Export.
- **7B.3 BCTC** — Route `/accounting/financial-statements?type=B01|B02&period=`. Render qua Report Viewer theo FSTemplate, indent/bold, cột nhiều kỳ. B02 loại chứng từ chạm 911. Ô "Nhập tay" mở form FS Manual Value.

### 7C. Màn lõi (dùng chung nền)
Login · **Dashboard kế toán** *(MISA `DashboardPage.vue`, file 44 §B.1)* — segmented chọn kỳ + 3–6 stat card bấm được (số voucher nháp, tổng phát sinh kỳ, lãi/lỗ tạm tính, ngày khoá sổ) với sparkline + 1–3 chart Recharts (doanh thu/chi phí `ComposedChart`, aging, donut cơ cấu) · Trung tâm thông báo · Người dùng & phân quyền · Hồ sơ & đổi mật khẩu · Cài đặt kế toán (niên độ, naming series, mẫu BCTC) · Nhật ký/Audit (admin, diff before/after) · **Command Palette Ctrl+K** *(MISA `CommandPalette.vue` → shadcn `Command`/cmdk)* + Toast (`Sonner`) + khung PWA. **PWA offline: KHÔNG cho post/cancel/khóa sổ khi offline** (tránh lệch số phiếu).

> **Ngoài core MVP (giữ UX MISA làm chuẩn, dựng khung disable trung thực, bật phase sau — đánh dấu `[design-ref]` ở file 44):** Dự báo dòng tiền, Đối chiếu ngân hàng mẫu I–VI, Trả/Thu theo hoá đơn, Quyết toán tạm ứng, Lịch gửi báo cáo qua email, Trợ lý AI nhận định, Phân tích tài chính (CSTC), kết chuyển VAT. Lý do scope xem Mục 8.

## 8. Ngoài phạm vi (MVP Core)

- **Kho / giá thành / phương pháp giá xuất kho (FIFO/BQGQ).** Lý do: module riêng, cần valuation engine. Tạm: nhập chứng từ tay qua JV.
- **TSCĐ / CCDC / chi phí trả trước & phân bổ.** Module riêng.
- **Payroll / lương / bảng lương.** Module riêng.
- **Bán hàng / mua hàng / hóa đơn thương mại.** Chỉ nhận bút toán tổng qua JV/RV/PV.
- **Thuế GTGT / tờ khai thuế / HĐĐT / chữ ký số.** Ngoài core (lưu ý tờ khai không sinh bút toán).
- **Đa tiền tệ / tỷ giá.** Chỉ VND.
- **Báo cáo HỢP NHẤT nhiều pháp nhân (consolidation).** Ngoài core — KHÔNG làm báo cáo gộp ở MVP. Tuy nhiên dữ liệu đã gắn `company_id` nên **đã sẵn sàng** để cộng gộp ở phase báo cáo tương lai.
- **Report builder / BI / workflow duyệt tùy biến bằng UI kéo thả.** Ngoài core. Duyệt chi đa cấp ĐÃ CÓ nhưng theo **cấu hình bậc thang hạn mức** (`approval_rules`), không phải trình thiết kế workflow tự do; BCTC cố định B01/B02.
- **Dimension phân tích (cost center / khoản mục / công trình).** Cột `cost_center_id` để trống ở MVP (chuẩn bị schema, chưa dùng) — xem Mục 11.

## 9. Ràng buộc đã chốt

- **Tiền:** INTEGER đồng VND; nhập có phân cách nghìn; `amount_in_words` sinh lúc POST; format tập trung `shared/format.ts`.
- **Ngày:** hiển thị dd/MM/yyyy, lưu ISO `YYYY-MM-DD`/UTC; múi giờ **Asia/Ho_Chi_Minh** cho khóa sổ/kỳ.
- **Đa pháp nhân (ĐÃ CHỐT Q1):** 1 tenant = nhiều company; mọi bảng ledger/niên độ/kỳ/naming/khóa sổ có `company_id` NOT NULL; UNIQUE gồm company_id; user gán company qua `user_companies`; context qua `X-Company-Id`. Hợp nhất out-of-scope, chỉ chuẩn bị dữ liệu.
- **Naming series (ĐÃ CHỐT Q3):** `{TYPE}-{YYYY}-{seq 4 số}` (vd `JV-2026-0001`), cấp atomic lúc POST, key (company, type, **năm**), **reset theo năm**.
- **Kỳ kế toán (ĐÃ CHỐT Q2):** bảng cứng `accounting_periods` (month|quarter) theo company+niên độ; POST gắn `period_id`; kỳ `closed` chặn POST/sửa/hủy.
- **Duyệt chi (ĐÃ CHỐT Q4):** đa cấp theo hạn mức cấu hình ở `approval_rules`; vết duyệt ở `voucher_approvals`; luồng draft → pending_approval → approved → posted.
- **COA:** khai theo từng company, nạp TT99 từ seed JSON (template chung); loại 1–9 quyết định root_type/tính chất số dư; TK đích 911/4212 theo tiền tố, is_group=0.
- **TK lưỡng tính** 131/331: tách `:DU_NO`/`:DU_CO` theo (account, party_type, party).
- **Khóa sổ:** rolling-date theo company; chỉ dời tiến; bỏ khóa bắt buộc lý do; auto-close = today − offset_days.
- **Kết chuyển:** 1 lần/kỳ; voucher PA riêng, không dùng Period Closing của ERPNext.
- **Bất biến:** voucher posted không sửa/xóa; cancel = GL đảo; master data soft-delete.
- **Vai trò mặc định khi tạo user:** `accountant_viewer` (nâng quyền + gán company thủ công).
- **Permission mặc định:** System/tenant_admin (config + quản company/approval_rules, không post) + chief_accountant (full trong company được gán) + general_accountant (read/write/post trong company được gán).

## 10. Phi chức năng & màu

- **(A) Hiệu năng:** lazy-load xlsx/Recharts, vendor split, index GL đầy đủ, phân trang server-side "Hiển thị X-Y/Z", filter giữ URL, scheduler khóa sổ idempotent.
- **(B) Bảo mật:** session HttpOnly, hash Argon2id/bcrypt (không trả `password_hash`), rate-limit, **RBAC row/tenant enforce server**, audit append-only before/after, bất biến chứng từ (403/409). Test phân quyền bằng **gọi thẳng API bypass UI**.
- **(C) Sao lưu & vận hành:** D1 Time Travel / dump R2 ≥ 30 ngày; tách PLATFORM_DB (auth/config/audit) và CUSTOMER_DB (ledger); PWA offline chặn post; Ctrl+K bắt buộc.
- **(D) Màu:** Primary theo brand nền Hello world; bộ trạng thái độc lập primary: success emerald / warning amber / danger red / info sky / neutral slate — khai `shared/format.ts`, biến CSS dark mode, theme 3 chế độ. Số dư âm hiển thị đỏ, format kế toán `(1.234)`.

## 11. Quyết định ĐÃ CHỐT (2026-07-07)

**4 quyết định lõi đã chốt — áp dụng nhất quán toàn tài liệu (và file 43):**

1. **Q1 — 1 tenant = NHIỀU PHÁP NHÂN (multi-company).** Thêm bảng cứng `companies` + cột `company_id` NOT NULL (FK + index) vào accounts, fiscal_years, accounting_periods, accounting_vouchers, general_ledger_entries, accounting_sequences, books_closing (lines kế thừa qua voucher). Mọi UNIQUE/index/WHERE gồm `company_id`. COA khai theo từng company (seed từ template TT99 chung). Phân quyền theo company qua `user_companies`; context qua header `X-Company-Id` + company switcher. **Hợp nhất (consolidation) = out-of-scope core**, chỉ chuẩn bị dữ liệu (đã gắn company_id).
2. **Q2 — CÓ `accounting_periods` (kỳ tháng/quý).** Bảng cứng theo company + niên độ; khóa sổ hoạt động **theo kỳ** (đóng/mở kỳ) song song rolling-date hard-lock. GL gắn `period_id`; POST vào kỳ `closed` bị chặn (`409 PERIOD_CLOSED`).
3. **Q3 — Số chứng từ RESET THEO NĂM.** `accounting_sequences` key = (company_id, voucher_type, year); format `{TYPE}-{YYYY}-{NNNN}` (vd `JV-2026-0001`); cấp atomic lúc POST.
4. **Q4 — Phê duyệt chi ĐA CẤP theo hạn mức.** `approval_rules` (bậc thang mức tiền → `required_role`) + `voucher_approvals` (vết từng cấp). Trạng thái voucher: `draft → pending_approval → approved → posted` (hoặc `draft → posted` nếu dưới ngưỡng); reject → về `draft`.

**Còn treo (chưa khóa):**

5. **`cost_center_id`/dimension phân tích** — **tạm chốt: để NULLABLE, chưa dùng ở MVP** (chuẩn bị schema, bật sau).
6. **COA TT99 seed** — file hiện DRAFT từ nguồn thứ cấp; **CẦN KẾ TOÁN TRƯỞNG xác nhận nguyên văn Phụ lục II TT99/2025** trước khi khóa. **CÒN TREO.**

**Đã mặc định (minor, không chặn build):** thông báo hạn/nhắc = **in-app**; brand/logo/màu Primary = **kế thừa nền Hello world**.

## 12. Addendum — rà soát toàn vẹn

### 12.0 Bảng lỗ hổng → quyết định
| Mức | Lỗ hổng phát hiện | Quyết định chốt |
|---|---|---|
| **critical** | Base dùng `REAL` cho tiền, so `!==` | Đổi tiền sang INTEGER toàn bộ (migration + service + repo). NỢ 1. |
| **critical** | `postVoucher` không transaction → GL rác | Gói insert N GL + update header vào **1 D1 batch**. NỢ 2. |
| **critical** | `cancelVoucher` hard-delete GL | Thay bằng **GL đảo dấu** `is_reversal=1`, giữ bản gốc. NỢ 3. |
| **critical** | RBAC chưa wire vào service | Thêm `requirePermission` mọi route, deny by default. |
| **major** | Bug `fiscal_year_id` luôn NULL | Dùng `fy.id` (ngoài data_json). NỢ 4. |
| **major** | Thiếu naming series + thiếu sửa draft | Thêm `accounting_sequences` + `updateDraftVoucherService`. NỢ 5. |
| **major** | Thiếu khóa sổ | Thêm `books_closing` + `books_closing_log` + guard hook post/cancel. |
| **major** | Thiếu kết chuyển lãi lỗ | Thêm voucher type PA + service 5/7→911, 6/8→911, 911→4212. |
| **minor** | Thiếu `root_type`/`account_number` trên accounts | Thêm cột + nạp COA TT99. |
| **minor** | Cột spec chưa dựng: `cost_center_id`, `balance_effect` | `cost_center_id` nullable (tạm chốt chưa dùng); `is_reversal` thay `balance_effect`. |
| **decision (2026-07-07)** | Multi-company / kỳ kế toán / reset số theo năm / duyệt đa cấp còn treo | **CHỐT Q1–Q4** (xem Mục 11): thêm `companies`+`company_id`, `accounting_periods` (bảng cứng), `accounting_sequences` key theo năm, `approval_rules`+`voucher_approvals`. |

### 12.1 Route map canonical
| Màn | Route FE | API chính | Vai trò |
|---|---|---|---|
| Công ty (pháp nhân) | `/accounting/companies` | `/companies*` | tất cả xem (ghi: admin) |
| COA | `/accounting/accounts` | `/accounts` | tất cả (ghi: chief/gen) |
| Vouchers (+ duyệt) | `/accounting/vouchers` | `/vouchers*` (`/approve`,`/reject`,`/post`,`/cancel`) | tất cả |
| Kết chuyển | `/accounting/period-allocation` | `/period-allocation` | chief |
| Kỳ kế toán + Khóa sổ | `/accounting/periods`, `/accounting/books-closing` | `/periods/:id/close|open`, `/books-closing*` | chief |
| Hạn mức duyệt | `/accounting/approval-rules` | `/approval-rules` | admin (chief xem) |
| Sổ cái | `/accounting/gl` | `/gl` | tất cả |
| Trial balance | `/accounting/trial-balance` | `/trial-balance` | tất cả |
| BCTC | `/accounting/financial-statements` | `/financial-statements` | tất cả |

> Mọi route nghiệp vụ (trừ `/companies*`) bắt buộc header `X-Company-Id`.

### 12.2 Thực thể bổ sung chốt
Bảng cứng mới: `companies`, `user_companies`, `accounting_periods`, `accounting_sequences`, `books_closing`, `books_closing_log`, `approval_rules`, `voucher_approvals`. Cột thêm: **`company_id`** (accounts, fiscal_years, accounting_periods, vouchers, gl, accounting_sequences, books_closing/log), `period_id` (vouchers, gl), `accounts.root_type/account_number`, `vouchers.reversal_of/cancel_reason/amount_in_words` + status mở rộng (`pending_approval`,`approved`), `gl.is_reversal`. UNIQUE gồm company_id: `accounts(company_id,account_code)`, `vouchers(company_id,voucher_type,voucher_no)`, `accounting_sequences(company_id,voucher_type,year)`, `accounting_periods(company_id,fiscal_year_id,period_type,period_no)`. Party/FSTemplate giữ **doctype**; FiscalYear giữ doctype nhưng **thêm trường `company_id`**. **KHÔNG** tạo FK xuyên PLATFORM_DB↔CUSTOMER_DB (không khả thi trên D1) — xem data model.

### 12.3–12.6 
Màn bổ sung (Khóa sổ, Kết chuyển) theo đúng khuôn 6 trạng thái (12.3). API + quy tắc post/cancel/khóa (12.4/12.5) theo Mục 5–6. Chốt kiến trúc DB (12.6): ledger ở CUSTOMER_DB; auth/config/audit ở PLATFORM_DB; cân nhắc Phase sau gộp để FK hợp lệ. **Mục 12 là thẩm quyền cuối.**
