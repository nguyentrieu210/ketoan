# 55 — TIỀN LƯƠNG (deep) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/PA` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 8.
> KeToan có payroll cơ bản (0009: gross+BH+TNCN→JV) — thiếu chấm công + bảng lương đa loại.

> **✅ TRẠNG THÁI 2026-07-09:** ĐÃ LÀM Chấm công (v0.35.0) + **Nộp bảo hiểm (338→112) + 05/KK-TNCN tháng** (v0.41.0) + 03/TNDN/05/QTT (v0.34.0). **[phase sau]:** 2 loại bảng lương (cố định/thời gian), quy định lương cấu hình.

## 1. Luồng: Chấm công → Tổng hợp chấm công → Tính lương → Hạch toán chi phí → Nộp BH / Trả lương / Khấu trừ TNCN

## 2. Chấm công (`Chấm công` tab) — KeToan CHƯA có
- Bảng công theo **ký hiệu chấm công** ([[48]] `DITimeSheetSign`: +, -, Ô, H, KL, LĐ, LT...) × ngày × nhân
  viên. **Tổng hợp chấm công** → số công thực tế, nghỉ phép, làm thêm → đổ vào tính lương thời gian.

## 3. Tính lương (`PASalarySheetParams`) — bảng lương
- **Dialog tạo:** **Loại bảng lương** = **Lương cố định (không dựa bảng chấm công)** / **Lương thời gian (dựa
  bảng chấm công)** · Tháng · Năm · Từ ngày · Đến ngày · Tên bảng lương (auto) · ☐ Tạo dựa trên bảng lương
  khác · **chọn đơn vị** (bảng org Mã/Tên đơn vị/Cấp tổ chức, tick nhiều phòng ban) → Đồng ý sinh bảng.
- **Bảng lương** (grid theo NV, cột động): Lương thỏa thuận/cơ bản · Ngày công · Lương thực tế · Phụ cấp ·
  **Tổng thu nhập** · **BH NLĐ** (BHXH 8% + BHYT 1.5% + BHTN 1% = 10.5%) · **Giảm trừ bản thân + người phụ
  thuộc** · **Thu nhập tính thuế** · **Thuế TNCN** (biểu lũy tiến) · **Thực lĩnh** · **BH DN** (21.5%).

## 4. Hạch toán chi phí lương — KeToan có (0009)
- Nợ 622/627/641/642 (lương + BH DN) / Có 334 (gross); Nợ 334 (BH NLĐ + TNCN) / Có 3383/3384/3386 + 3335.

## 5. Nộp bảo hiểm — KeToan CHƯA có (chứng từ riêng)
- Chứng từ nộp BH: Nợ 3383/3384/3386 / Có 112 (nộp cơ quan BHXH).

## 6. Khấu trừ thuế TNCN (`Khấu trừ thuế TNCN` tab) — KeToan CHƯA có
- Bảng khấu trừ TNCN theo NV → tổng hợp lên **tờ khai 05/KK-TNCN** (khấu trừ tháng/quý) + **05/QTT-TNCN**
  (quyết toán năm) — xem [[56_thue_deep_misa]].

## 7. Gap tổng
| Hạng mục | KeToan | Cần |
|---|---|---|
| Tính lương gross+BH+TNCN→JV | ✓ (0009) | — |
| **Chấm công** (ký hiệu × ngày × NV) + tổng hợp | ✗ | module chấm công → công thực tế |
| **2 loại bảng lương** (cố định / thời gian dựa chấm công) | 1 kiểu | thêm loại thời gian |
| **Bảng lương theo đơn vị** (chọn phòng ban) | gộp | scope theo org |
| Phụ cấp / giảm trừ chi tiết | một phần | cột phụ cấp + giảm trừ NPT |
| **Nộp bảo hiểm** (chứng từ 338→112) | ✗ | chứng từ nộp BH |
| **Khấu trừ TNCN** → tờ khai 05 | ✗ | bảng khấu trừ + 05/KK + 05/QTT |
| **Quy định lương** (bậc/hệ số cấu hình) | ✗ | danh mục quy định lương |
