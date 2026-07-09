# 51 — MUA HÀNG (deep, từng loại chứng từ) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/PU` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 2. Gương của Bán hàng
> ([[50_banhang_deep_misa]]) nhưng chiều mua (331/15x/133) + phân bổ chi phí mua.

> **✅ TRẠNG THÁI 2026-07-09 (v0.37.0):** ĐÃ LÀM lõi — hóa đơn mua có dòng hàng hóa tự **NHẬP KHO** theo giá mua (Nợ15x/Có331 sẵn, chỉ tăng tồn + last_purchase_price), đảo khi hủy. **[phase sau]:** nhập khẩu (thuế NK/TTĐB), tab phân bổ chi phí mua, chế độ làm việc theo vai, chuỗi Đơn mua→Hợp đồng, xử lý HĐĐT đầu vào.

## 1. Chứng từ MUA HÀNG (`/app/popup/PUVoucherDetail`) — form lõi

### 1.1 Tiêu đề & chế độ
- "Chứng từ mua hàng **NK00001**" + **dropdown loại (4 subtypes):** Mua hàng **trong nước nhập kho** · trong
  nước **không qua kho** · **nhập khẩu** nhập kho · nhập khẩu không qua kho. (2 trục: nội địa/nhập khẩu ×
  qua kho/không qua kho). + ⚙ + ô "Nhập số hợp đồng mua" + caret.
- **Radio: Chưa thanh toán / Thanh toán ngay** (+ Tiền mặt/CK) + dropdown **Nhận kèm hóa đơn**.
- **Tabs chứng từ liên kết:** `Phiếu nhập` · `Hóa đơn` (nhận kèm hóa đơn) [+ Phiếu chi nếu thanh toán ngay].
- **Dialog trước khi lập:** "Chọn chi nhánh làm việc" — Chi nhánh + **Chế độ làm việc: Kế toán / Thủ kho /
  Thủ quỹ** (form hiển thị theo vai).

### 1.2 Tab "Phiếu nhập" — Hàng tiền (nhập kho)
- **Header:** Mã NCC (＋ + $ công nợ) · Tên NCC · **Người giao hàng** · Địa chỉ · NV mua hàng (＋) · Diễn giải
  · Ngày HT · Ngày CT · **Số phiếu nhập (NK00001)** · **Kèm theo** (Số lượng chứng từ gốc) · Tham chiếu ·
  Điều khoản TT (＋) · Số ngày được nợ · Hạn thanh toán.
- **Lưới `Hàng tiền`:** `# · Mã hàng · Tên hàng · Kho · TK Kho (152/156) · TK Công nợ (331) · ĐVT · Số lượng
  · Đơn giá · Thành tiền · % Thuế GTGT · Tiền thuế GTGT · TK thuế (1331)`. **AVA Kế toán** (AI) · Chiết khấu.
- **Bút toán:** **Nợ 152/153/156/211/6xx (giá) + Nợ 1331 (thuế) / Có 331** (hoặc 111/112 nếu trả ngay).
  Nhập khẩu: thêm thuế NK (Nợ 15x/Có 3333), TTĐB (3332), GTGT hàng NK (Nợ 1331/Có 33312). "Không qua kho" →
  Nợ 6xx thay 15x.
- **Mã tra cứu HĐĐT · Đường dẫn tra cứu HĐĐT** (liên kết hóa đơn điện tử đầu vào). **Đính kèm** (≤5MB).

### 1.3 Tab "Chi phí" — PHÂN BỔ CHI PHÍ MUA (đặc thù, KeToan chưa có)
- **Lưới:** `# · Ngày hạch toán · Ngày chứng từ · Số chứng từ · Nhà cung cấp · Tổng chi phí · Lũy kế số đã
  phân bổ · Số phân bổ lần này`. Nút **Chọn chứng từ CP** · **Phân bổ CP mua hàng**.
- → Kéo các chứng từ chi phí (vận chuyển, bốc xếp, hải quan...) vào **phân bổ tăng giá nhập kho**. Tổng dưới:
  Tổng tiền hàng · Thuế GTGT · Tổng tiền thanh toán · **Chi phí mua hàng** · **Giá trị nhập kho** (= hàng + CP phân bổ).

### 1.4 Tab "Hóa đơn" — thông tin HĐĐT đầu vào (mirror Bán hàng)
- MST NCC · mẫu số/ký hiệu/số hóa đơn/ngày HĐ đầu vào · hình thức TT. Footer: Hủy · Hiển thị tài khoản ·
  Cất · **Cất và Đóng ▾**.

### 1.5 Gap KeToan (deep)
| MISA | KeToan | Cần |
|---|---|---|
| **Chế độ làm việc theo vai** (KT/Thủ kho/Thủ quỹ) | ✗ | chọn vai → form hiển thị field phù hợp |
| **Tab Chi phí — phân bổ CP mua vào giá nhập** | ✗ | bảng `purchase_cost_alloc` + tính giá nhập = hàng+CP |
| **Nhận kèm phiếu nhập + hóa đơn 1 CT** | tách bước | gộp form đa-chứng-từ |
| 4 subtypes (nội địa/NK × qua kho/không) | chỉ nội địa qua kho | thêm không-qua-kho (6xx) + nhập khẩu (3333/3332) |
| **Mã tra cứu HĐĐT đầu vào** | ✗ | field + link tra cứu (khi làm HĐĐT) |
| Phân bổ chiết khấu được hưởng | chưa | cột chiết khấu |

## 2. Các loại chứng từ khác của Mua hàng (tóm — deep đợt sau)
- **Đơn mua hàng** (PO): cam kết mua, theo dõi nhận/còn → lập Mua hàng từ đơn.
- **Hợp đồng mua hàng**: khung HĐ + điều khoản, theo dõi thực hiện + thanh toán.
- **Nhận hóa đơn**: nhận hóa đơn NCC tách khỏi nhập hàng (mua trước nhận HĐ sau) → khớp 331.
- **Trả lại hàng mua**: xuất trả (Nợ 331/Có 15x + Có 1331).
- **Giảm giá hàng mua**: Nợ 331/Có 15x (hoặc 632) + 1331.
- **Xử lý hóa đơn đầu vào [Mới]**: nhận HĐĐT (T-VAN) + AI bóc tách → tạo chứng từ mua.
- **Đối chiếu công nợ [Mới]**: biên bản đối chiếu 331 với NCC.
> Mỗi loại có form riêng — deep tương tự mục 1 khi cần.
