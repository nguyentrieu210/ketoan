# 57 — GIÁ THÀNH (deep) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/JC` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 10.
> KeToan chỉ có phương pháp **Giản đơn** (0011) — MISA có 6 phương pháp.

## 1. 6 phương pháp tính giá thành (tab theo phương pháp)
1. **Sản xuất liên tục - Giản đơn** — 1 đối tượng THCP → 1-vài thành phẩm, không hệ số. **KeToan có.**
2. **SXLT - Hệ số, tỷ lệ** — nhiều TP từ cùng quy trình, phân bổ CP theo **hệ số/tỷ lệ**. KeToan ✗.
3. **SXLT - Phân bước** — quy trình nhiều **giai đoạn** (nửa thành phẩm chuyển bước). KeToan ✗.
4. **Công trình** — giá thành theo **công trình/hạng mục** xây lắp (dở dang theo công trình). KeToan ✗.
5. **Đơn hàng** — giá thành theo **đơn đặt hàng** (job order costing). KeToan ✗.
6. **Hợp đồng** — giá thành theo **hợp đồng**. KeToan ✗.

## 2. Quy trình 9 bước (Giản đơn — chuẩn cho mọi phương pháp)
1. **Khai báo NVL và thành phẩm** (danh mục VTHH).
2. **Khai báo đối tượng tập hợp chi phí** (`cost_centers` — sản phẩm/phân xưởng/công trình).
3. **Khai báo chi phí dở dang đầu kỳ** (WIP đầu kỳ theo đối tượng) — **KeToan ✗**.
4. **Xuất kho NVL sản xuất** (Nợ 621/Có 152) → tập hợp về 154.
5. **Hạch toán chi phí phát sinh** (621 NVL, 622 nhân công, 627 SX chung → kết chuyển 154).
6. **Nhập kho thành phẩm sản xuất** (Nợ 155/Có 154 theo giá thành).
7. **Xác định kỳ tính giá thành** (chọn kỳ + đối tượng) — **KeToan ✗** (KeToan tính ngay khi hoàn thành lệnh).
8. **Tính giá thành thành phẩm** (giá thành ĐV = (dở đầu kỳ + CP phát sinh − dở cuối kỳ)/SL hoàn thành).
9. **Kết chuyển chi phí** (154 → 155/632).

## 3. Bút toán lõi
- Tập hợp: Nợ 621/622/627 / Có 152/334/338/214/... → kết chuyển Nợ 154/Có 621/622/627.
- Nhập kho TP: Nợ 155/Có 154 (giá thành). Xuất bán: Nợ 632/Có 155.
- Đánh giá **dở dang cuối kỳ** (621 theo NVL chính / hoặc ước lượng hoàn thành) → còn lại 154.

## 4. Gap tổng Giá thành
| Hạng mục | KeToan | Cần |
|---|---|---|
| Giản đơn (154 → giá thành ĐV) | ✓ (0011) | — |
| **Chi phí dở dang đầu/cuối kỳ (WIP)** | ✗ | bảng WIP theo đối tượng + phương pháp đánh giá dở |
| **Kỳ tính giá thành** (gom kỳ) | ✗ (tính theo lệnh) | khái niệm kỳ giá thành |
| **Hệ số/tỷ lệ** (nhiều TP phân bổ) | ✗ | phân bổ CP theo hệ số |
| **Phân bước** (giai đoạn, nửa TP) | ✗ | chuyển bước + nửa thành phẩm |
| **Công trình** (xây lắp) | ✗ | giá thành theo công trình + dở dang công trình |
| **Đơn hàng / Hợp đồng** | ✗ | job/contract costing |
| Phân bổ CP chung (622/627) theo tiêu thức | ? | tiêu thức phân bổ (SL/NVL/nhân công) |
