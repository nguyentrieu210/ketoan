# 52 — TIỀN MẶT (QUỸ) + TIỀN GỬI (NGÂN HÀNG) deep — MISA AMIS 360° → KeToan

> Deep-dive live `/app/CA` + `/app/BA` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 3–4.
> KeToan đã có form phiếu thu/chi 1:1 ([[44_SCREEN_BLUEPRINT_FROM_MISA]] nhóm D) — chủ yếu xác nhận + delta.

> **✅ TRẠNG THÁI 2026-07-09 (v0.38.0):** ĐÃ LÀM **Kiểm kê quỹ** (đếm 111 → thừa Nợ111/Có3381, thiếu Nợ1381/Có111). **[phase sau]:** khế ước vay/cho vay (341/128 + lịch gốc-lãi), đối chiếu ngân hàng, ngân hàng điện tử.

## 1. QUỸ — Phiếu thu (`/app/popup/CAReceiptDetail`)
- Tiêu đề "Phiếu thu **PT00005**" + **dropdown loại (5 subtypes):**
  1. **Thu tiền khách hàng (không theo hóa đơn)** → Có 131
  2. **Thu hoàn ứng nhân viên** → Có 141
  3. **Thu tiền gửi về nhập quỹ** → Có 112 (rút TGNH về quỹ)
  4. **Thu hồi các khoản cho vay** → Có 128/1288
  5. **Thu khác** → tự do
  + ＋ (tạo loại) + ô "Nhập số phiếu chi từ chi nhánh khác chuyển đến" (thu nội bộ liên chi nhánh).
- **Header:** Mã đối tượng (＋) · Tên đối tượng · Người nộp · Địa chỉ · Nhân viên · **Lý do nộp** · Kèm theo
  (Số lượng chứng từ gốc) · Ngày HT · Ngày phiếu thu · **Số phiếu thu (PT00005)** · Tham chiếu.
- **Lưới "Hạch toán":** `# · Diễn giải · TK Nợ (111) · TK Có · Số tiền · Đối tượng · Tên đối tượng · 🗑` +
  Thêm dòng/Xóa hết dòng. **AVA Kế toán** (AI). Đính kèm ≤5MB.
- **Bút toán:** Nợ **111** / Có (131/141/112/128/…). Footer: Hủy · Hiển thị tài khoản · Cất · **Cất và Thêm ▾**.

## 2. QUỸ — Phiếu chi (đối xứng)
- Loại (5 subtypes tương ứng): Chi trả NCC · Chi tạm ứng NV · Chi nộp tiền vào NH · Chi cho vay · Chi khác.
- **Bút toán:** Nợ (331/141/112/128/…) / Có **111**. Header có **"Chi cho nhà cung cấp/nhân viên"**; cảnh báo âm quỹ.

## 3. QUỸ — Kiểm kê quỹ (tab Kiểm kê) — KeToan CHƯA có
- Biên bản kiểm kê tiền mặt: bảng mệnh giá × số tờ = tổng thực đếm, đối chiếu **số dư sổ 111** → chênh lệch
  → xử lý thừa/thiếu (Nợ/Có 3381/1381). Thành viên hội đồng kiểm kê.

## 4. NGÂN HÀNG — Thu/Chi tiền gửi (mirror Quỹ, TK 112)
- Form giống Phiếu thu/chi nhưng **TK 112** + chọn **Tài khoản ngân hàng** (từ danh mục bank_accounts).
- Subtypes thu: thu KH, thu quỹ nộp vào NH, thu lãi tiền gửi, thu vay, thu khác. Chi: trả NCC, rút về quỹ,
  trả nợ vay, chi khác. Bút toán Nợ/Có **112x**.

## 5. NGÂN HÀNG — Đối chiếu ngân hàng — KeToan [design-ref]
- Nhập/import sao kê → đối chiếu từng dòng sổ 112 ↔ sao kê → đánh dấu đã khớp / chênh lệch (I–VI).

## 6. NGÂN HÀNG — Khế ước đi vay / cho vay — KeToan CHƯA có (module mới)
- **Khế ước đi vay:** hợp đồng vay (số tiền, lãi suất, kỳ hạn, lịch trả gốc-lãi) → giải ngân (Nợ 112/Có 341)
  → trả gốc (Nợ 341/Có 112) + trả lãi (Nợ 635/Có 112) theo lịch. Báo cáo tổng hợp khế ước.
- **Khế ước cho vay:** đối xứng (Nợ 128/1288/Có 112; thu lãi Có 515). → **Module `loan_agreements` + lịch gốc/lãi.**

## 7. Gap tổng (Quỹ + Ngân hàng)
| MISA | KeToan | Cần |
|---|---|---|
| **Loại phiếu thu/chi (5) → định khoản mặc định** | form tự do, không preset | gắn "Tài khoản ngầm định" ([[48]] 4C.1) theo loại phiếu |
| Thu/chi nội bộ liên chi nhánh (nhận số phiếu từ CN khác) | ✗ | [phase sau, đa chi nhánh] |
| **Kiểm kê quỹ** (biên bản mệnh giá + xử lý thừa/thiếu) | ✗ | form kiểm kê 111 → 1381/3381 |
| **Đối chiếu ngân hàng** (sao kê ↔ 112) | [design-ref] | import sao kê + match |
| **Ngân hàng điện tử** (e-banking auto chứng từ) | ✗ | [phase sau] |
| **Khế ước vay/cho vay** (341/128 + lịch gốc-lãi) | ✗ | module mới (giá trị cao cho DN có vay) |
| Dự báo dòng tiền | [design-ref] | [phase sau] |
