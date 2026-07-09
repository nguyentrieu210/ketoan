# 59 — TỔNG HỢP / GL (deep) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/GL` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 12.
> KeToan phủ toàn bộ (NVK/kết chuyển/khóa sổ/BCTC) — đây là chi tiết + delta nhỏ.

## 1. Chứng từ nghiệp vụ khác — NVK (`GLVoucherDetail`) — KeToan có
- **Loại (dropdown "4. Khác"):** 1. Bù trừ công nợ · 2. Hạch toán ngoại tệ/chênh lệch tỷ giá · 3. ... · 4. Khác.
- **Header:** Diễn giải · Hạn thanh toán · Tham chiếu · Ngày HT · Ngày CT · **Số chứng từ (NVK000016)**.
- **2 tab:** **Hạch toán** · **Kê khai hóa đơn và hạch toán thuế** (khai HĐ + thuế GTGT ngay trong NVK).
- checkbox **Hạch toán gộp nhiều hóa đơn** · **AVA Kế toán** (AI).
- **Lưới Hạch toán:** `# · Diễn giải · TK Nợ · TK Có · Số tiền · Nghiệp vụ · Đối tượng Nợ · Tên đối tượng nợ ·
  Đối tượng có · Tên đối tượng có · 🗑`. checkbox **Không lên bảng kê thuế GTGT**.
- **Khác KeToan:** MISA có **đối tượng Nợ VÀ đối tượng Có riêng** (dimension 2 vế), cột **Nghiệp vụ**, tab **kê
  khai hóa đơn + hạch toán thuế** trong NVK, **gộp nhiều hóa đơn**. KeToan JournalGrid có đối tượng 1 chiều.

## 2. Quyết toán tạm ứng — KeToan có (advances.ts)
- Bù trừ tạm ứng 141: chi phí Nợ 6xx/Có 141 + hoàn/thu thêm. → KeToan ✓.

## 3. Kết chuyển lãi lỗ — KeToan có (allocation.ts)
- Cuối kỳ: 5→911 (Nợ 511/515/711/Có 911), 6/8→911 (Nợ 911/Có 632/641/642/811), 911→4212 (lãi Nợ 911/Có 4212
  hoặc lỗ ngược). MISA có cấu hình **Tài khoản kết chuyển** ([[48]] `DIAccountTransfer`) — KeToan hardcode. → gap cấu hình.

## 4. Khóa sổ kỳ kế toán — KeToan có (books-closing rolling date + cron)
- Đặt ngày khóa; chặn sửa chứng từ ≤ ngày khóa. MISA + khóa theo kỳ/phần hành. → KeToan ✓ (rolling + auto-close).

## 5. Lập báo cáo tài chính — KeToan có (B01/B02/B03/B09 qua FSTemplate)
- BCTC: **B01-DN** (CĐKT/tình hình tài chính) · **B02-DN** (KQKD) · **B03-DN** (LCTT) · **B09-DN** (thuyết minh)
  · **B01a-DN** (giữa niên độ). MISA có nhiều bộ (TT200/TT133/TT99/QĐ48...) + hợp nhất. → KeToan có TT99 B01-B09;
  thiếu **B01a giữa niên độ**, **hợp nhất tập đoàn**, chọn chế độ TT200/TT133.

## 6. Báo cáo GL
- **Sổ chi tiết các tài khoản · Sổ nhật ký chung · Sổ cái · Bảng cân đối phát sinh** · Tổng hợp công nợ NV/đối
  tượng · **B01a-DN giữa niên độ**. → KeToan có (books.ts + reports.ts).

## 7. Gap tổng GL
| Hạng mục | KeToan | Cần |
|---|---|---|
| NVK (JV tự do) | ✓ | thêm **đối tượng Nợ/Có riêng 2 vế** + cột Nghiệp vụ + tab kê khai HĐ/thuế trong NVK |
| Quyết toán tạm ứng | ✓ | — |
| Kết chuyển lãi lỗ | ✓ (hardcode) | cấu hình qua **Tài khoản kết chuyển** ([[48]] 4C.1) |
| Khóa sổ | ✓ (rolling+cron) | — |
| BCTC B01/B02/B03/B09 | ✓ | thêm **B01a giữa niên độ**, chế độ TT200/TT133, **hợp nhất** |
| Loại chứng từ NVK (bù trừ/tỷ giá...) | 1 kiểu | thêm subtypes (bù trừ công nợ, đánh giá ngoại tệ) |
| Đánh giá lại ngoại tệ cuối kỳ (413) | ? | chứng từ đánh giá chênh lệch tỷ giá 413 |
