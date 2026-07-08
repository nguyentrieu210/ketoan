# AI PROJECT CONTEXT — Kế Toán

## Tổng quan
Phần mềm kế toán doanh nghiệp Việt Nam (chuẩn **TT99/2025**), **nhân bản UX MISA AMIS** trên nền REST/D1 sạch. Đa pháp nhân (multi-company) trong 1 instance. Tiền = **INTEGER đồng VND** (không float).

## Kiến trúc
- **Frontend:** React 19 + shadcn/ui + TanStack Query/Table + RHF/Zod + SVG charts (không dùng Recharts). Alias `@` → `src/frontend`.
- **Backend:** Cloudflare Worker (Hono) — `src/worker/index.ts` mount `/api/*`. Cron `scheduled` = auto-close sổ.
- **Data:** D1 `PLATFORM_DB` (users/roles/rbac/user_companies/sessions/audit_logs) + `CUSTOMER_DB` (companies/accounts/vouchers/GL/periods/…/fs_templates). R2 `FILES`. **KHÔNG FK xuyên DB.**
- **Bất biến:** tiền INTEGER; GL chỉ sinh khi POST; chứng từ posted bất biến (sửa = cancel/đảo); cấp số atomic; mọi query ledger kèm `company_id`; deny-by-default RBAC.

## Trạng thái (2026-07-08) — Accounting Core **SPEC-COMPLETE**, chờ deploy
Đã hoàn thành toàn bộ spec lõi (docs/design 42–45), bám MISA:
- **50 endpoint** (companies+users, accounts/COA, fiscal-years, periods+generate, vouchers CRUD+submit/approve/reject/post/cancel+audit, GL, trial-balance, period-allocation, books-closing+auto+cron, opening+import, sequences, approval-rules, reports/:code generic, financial-statements, dashboard).
- **Engine kế toán kép**: post atomic (guarded GL insert chống double-post), cancel = GL đảo, cấp số atomic, guards FY/kỳ/khóa sổ, duyệt đa cấp POSITIONAL (clear khi resubmit), kết chuyển 5/7→911/6/8→911/911→4212, BCTC B01/B02 data-driven qua **FSTemplate** (giữ dấu cho lỗ), trial-balance có số dư đầu kỳ.
- **Frontend MISA**: workspace chứng từ + peek + bulk + reversal, form phiếu (party combobox/timeline duyệt/Ctrl+S/leave-guard), dashboard (aging/donut/checklist), số dư đầu kỳ + wizard Excel, Report Center generic, Ngân hàng, Quản trị hạn mức duyệt.
- **Kiểm thử**: 40 test API PASS (24 smoke + 7 duyệt + 9 regression cho 14 bug review); typecheck xanh; E2E trình duyệt thật (login→dashboard→chứng từ→BCTC) render live data 0 lỗi console.
- **Review đối kháng** (workflow 6 chiều × verify): 14 bug đã sửa (double-post/cancel không nhân đôi GL, approval clear+positional, B01 giữ dấu lỗ, B02 khoanh kỳ, opening không orphan, non-calendar FY, allocation 911 net-zero, companies users scope PII, setup token guard).

## Dev / verify local
```bash
npm install
npm run db:migrate                     # 0001 init + 0002 parties + 0003 fstemplate (platform + customer, local D1)
npm run dev                            # worker 8792 + web 5173 (proxy /api → 8792)
# POST /api/setup (idempotent) → owner@ketoan.local / KeToan@123, company ABC (COA TT99 + niên độ 2026 + 12 kỳ)
npm run check                          # tsc app + worker
```

## Việc tiếp — DEPLOY (bước cuối, cần Cloudflare thật)
1. `wrangler d1 create ketoan-platform` + `ketoan-customer` → điền `database_id` vào wrangler.toml (đang REPLACE_ME).
2. `wrangler r2 bucket create ketoan-files`.
3. `wrangler secret put PASSWORD_SALT` + `wrangler secret put SETUP_TOKEN` (bảo vệ /api/setup ở prod).
4. `npm run db:migrate:remote` → `npm run deploy:production`.
5. POST /api/setup (kèm header `X-Setup-Token`) để bootstrap owner + company.
- Module XL (kho/giá thành/TSCĐ/payroll/sales/HĐĐT) = ngoài Core, theo backlog docs/design/41 (nhiều tháng).
