# 56 — THUẾ (deep) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/TA` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 9.
> KeToan có 01/GTGT (tax.ts) — thiếu quyết toán TNCN/TNDN + giấy nộp tiền + đối chiếu TCT.

## 1. Khai thuế (tab) — danh sách tờ khai đã đăng ký
- **Đầu vào:** Thiết lập thông tin cơ quan thuế/đại lý thuế · **Đăng ký tờ khai sử dụng** (chọn loại tờ khai
  DN phải nộp) · Thêm bằng AI. Kết nối **MISA mTax** (nộp tờ khai điện tử).
- **Tờ khai tháng/quý:** **01/GTGT** — Tờ khai thuế GTGT khấu trừ (mẫu 01/GTGT TT80): ~40 chỉ tiêu (HHDV mua
  vào [23-25], bán ra [26-35] theo thuế suất 0/5/8/10%, thuế phải nộp [40], còn được khấu trừ [43]...).
  + **05/KK-TNCN** (khấu trừ TNCN tháng/quý).
- **Tờ khai năm:** **05/QTT-TNCN** (quyết toán thuế TNCN) · **03/TNDN** (quyết toán thuế TNDN — kèm phụ lục
  03-1A kết quả kinh doanh, chuyển lỗ...).
- Nút **Lập tờ khai** cho từng loại → form tờ khai (bảng chỉ tiêu tự tổng hợp từ hóa đơn/GL + cho sửa) →
  kết xuất XML nộp qua mTax.

## 2. Giấy nộp tiền (tab) — KeToan CHƯA có
- Chứng từ nộp thuế vào NSNN: mã chương/tiểu mục/nội dung kinh tế · số tiền · TK kho bạc → Nợ 3331/3334/3335/
  Có 111/112. Tổng hợp theo sắc thuế.

## 3. Đối chiếu dữ liệu tờ khai với Tổng cục Thuế [Mới] — KeToan CHƯA có
- So khớp số liệu tờ khai đã nộp ↔ dữ liệu TCT (hóa đơn điện tử, tờ khai) → cảnh báo lệch.

## 4. Danh sách NCC có rủi ro — KeToan CHƯA có
- Danh sách NCC có dấu hiệu rủi ro hóa đơn (từ TCT) → cảnh báo khi khấu trừ thuế đầu vào.

## 5. Gap tổng Thuế
| Tờ khai/chức năng | KeToan | Cần |
|---|---|---|
| **01/GTGT** khấu trừ + bảng kê + kết chuyển 3331/133 | ✓ (tax.ts) | rà đủ chỉ tiêu TT80 |
| **05/KK-TNCN** khấu trừ tháng/quý | ✗ | tổng hợp từ payroll |
| **05/QTT-TNCN** quyết toán năm | ✗ | tổng hợp cả năm + giảm trừ |
| **03/TNDN** quyết toán năm (+ phụ lục KQKD/chuyển lỗ) | ✗ | tính thuế TNDN từ lãi kế toán ± điều chỉnh |
| **Giấy nộp tiền** (chứng từ nộp NSNN) | ✗ | chứng từ nộp thuế 333x→112 |
| **Đối chiếu tờ khai ↔ TCT** (mTax) | ✗ | [phase sau, tích hợp mTax] |
| **NCC rủi ro** | ✗ | [phase sau, nguồn dữ liệu TCT] |
| Kết nối nộp tờ khai điện tử (mTax) | ✗ | [phase sau] |
