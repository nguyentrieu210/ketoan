# 54 — TSCĐ + CCDC (deep, từng loại chứng từ) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/FA` + `/app/SU` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 6–7.
> KeToan có khấu hao đường thẳng (0006) + phân bổ 242/CCDC (0005) — đây là delta chiều sâu.

> **✅ TRẠNG THÁI 2026-07-09:** ĐÃ LÀM TSCĐ Điều chuyển/Đánh giá lại/Kiểm kê (v0.33.0) + **CCDC/242 Điều chuyển/Điều chỉnh kỳ/Kiểm kê** (v0.39.0). **[phase sau]:** chuyển TS thuê TC→sở hữu (212→211), thẻ TSCĐ in.

## A. TÀI SẢN CỐ ĐỊNH (`/app/FA`)

### A.1 Ghi tăng TSCĐ (`FAIncrementDetail`) — thẻ tài sản (giàu)
- **Header:** Số CT ghi tăng (GTTS00001) · Ngày ghi tăng · **Loại tài sản** (＋ → danh mục loại TSCĐ) · Mã tài
  sản · **Đơn vị sử dụng** (org) · Tên tài sản · checkbox **Không tính khấu hao**.
- **6 tab:**
  - **Thông tin khấu hao:** TK nguyên giá (**211**) · **Nguyên giá** · Tỷ lệ tính KH tháng/năm (%) · TK khấu
    hao (**214**) · Giá trị tính khấu hao · **Giá trị KH tháng/năm** · **Ngày bắt đầu tính KH** · **Hao mòn
    lũy kế** · **Giá trị còn lại** · **Thời gian sử dụng** (số + Năm) · ☐ **Giới hạn giá trị tính KH theo luật
    thuế TNDN** (+ Giá trị tính KH theo luật · Giá trị KH tháng theo luật) — **cho xe >1.6 tỷ**: phần vượt →
    chi phí KHÔNG hợp lý.
  - **Thiết lập phân bổ:** phân bổ chi phí khấu hao cho **nhiều bộ phận/đối tượng THCP** (theo %).
  - **Nguồn gốc hình thành:** vốn CSH / vay / ngân sách...
  - **Bộ phận cấu thành:** các thành phần con của tài sản.
  - **Dụng cụ, phụ tùng kèm theo.**
  - **Thông tin khác.**
- **Bút toán:** Nợ 211 / Có (111/112/331/241...). Footer: Hủy · **Ghi tăng · Ghi tăng và Thêm**.

### A.2 Các chứng từ TSCĐ khác
- **Tính khấu hao** (kỳ): Nợ 627/641/642 (theo phân bổ) / Có 214. Bảng khấu hao mọi TS trong kỳ.
- **Đánh giá lại** — KeToan ✗: điều chỉnh nguyên giá/hao mòn (chênh lệch → 412).
- **Điều chuyển** — KeToan ✗: đổi đơn vị sử dụng/bộ phận (đổi đối tượng phân bổ KH).
- **Ghi giảm** (thanh lý/nhượng bán): Nợ 214 (hao mòn) + Nợ 811 (còn lại) / Có 211; thu thanh lý Nợ 111/Có 711.
- **Kiểm kê tài sản** — KeToan ✗: đối chiếu sổ TS vs thực tế.
- **Chuyển TS thuê tài chính → sở hữu** — KeToan ✗: 212→211.
- **Thẻ tài sản cố định** (in), **S21-DN Sổ TSCĐ**, đối chiếu TS↔sổ cái.

## B. CÔNG CỤ DỤNG CỤ (`/app/SU`)
- **Ghi tăng CCDC:** như TSCĐ nhưng TK 153/242 + kỳ phân bổ (thay khấu hao). Thẻ CCDC + phân bổ nhiều bộ phận.
- **Phân bổ** (kỳ): Nợ 627/641/642 / Có 242. **Điều chuyển** — KeToan ✗. **Điều chỉnh** giá trị/kỳ PB. **Ghi
  giảm.** **Kiểm kê CCDC** — KeToan ✗. + Chi phí trả trước (242 thuần).

## C. Gap tổng TSCĐ + CCDC
| Hạng mục | KeToan | Cần |
|---|---|---|
| Ghi tăng + khấu hao đường thẳng | ✓ (0006/0005) | — |
| **Giới hạn KH theo luật thuế TNDN** (xe >1.6 tỷ) | ✗ | field + tách CP hợp lý/không hợp lý |
| **Phân bổ KH/CCDC nhiều bộ phận** (theo %) | ✗ (1 TK CP) | bảng con phân bổ (bộ phận, %) |
| **Bộ phận cấu thành / phụ tùng kèm theo** | ✗ | bảng con |
| **Đánh giá lại** (nguyên giá/hao mòn → 412) | ✗ | chứng từ đánh giá lại |
| **Điều chuyển** (đổi đơn vị/bộ phận) | ✗ | chứng từ điều chuyển |
| **Kiểm kê TS/CCDC** | ✗ | biên bản kiểm kê |
| **Chuyển TS thuê TC→sở hữu** | ✗ | chứng từ 212→211 |
| Thẻ TSCĐ / S21-DN / đối chiếu TS↔GL | một phần | báo cáo thẻ + đối chiếu |
