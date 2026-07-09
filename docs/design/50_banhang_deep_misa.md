# 50 — BÁN HÀNG (deep, từng loại chứng từ) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/SA` (chụp 2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 1. Ghi tận từng
> field/tab/cột/bút toán/nút của **chứng từ Bán hàng** (form lõi). Các loại chứng từ khác của phân hệ
> (Báo giá, Đơn đặt hàng, Hợp đồng, Hóa đơn, Trả lại, Giảm giá) tóm ở cuối.

> **✅ TRẠNG THÁI 2026-07-09 (v0.36.0, mig 0032):** ĐÃ LÀM phần lõi (1.2 + 1.3) —
> **1 chứng từ bán = doanh thu (131/511/3331) + GIÁ VỐN TỰ ĐỘNG (632/156 BQGQ) + trừ kho**,
> có đảo khi hủy. Dòng hóa đơn gắn `item_id`/`warehouse_id`; dòng dịch vụ bỏ qua giá vốn;
> pre-check tồn trước khi ghi doanh thu. **CÒN [phase sau]:** kiêm phiếu xuất số riêng (XK)
> + lập kèm HĐĐT pháp lý (1.4/1.5), 4 kịch bản XK/đại lý/ủy thác, chiết khấu thương mại/dòng,
> thu tiền ngay kèm phiếu thu, field sàn TMĐT, gợi ý hồ sơ/thuế (AI), chuỗi Báo giá→Đơn hàng.

## 1. Chứng từ BÁN HÀNG (`/app/popup/SAVoucherDetail`) — form lõi

### 1.1 Thanh tiêu đề & chế độ
- Tiêu đề "Chứng từ bán hàng **BH00001**" + **dropdown loại (4 kịch bản):** 1. Bán hàng hóa trong nước ·
  2. Bán hàng xuất khẩu · 3. Bán hàng đại lý bán đúng giá · 4. Bán hàng ủy thác xuất khẩu · [⚙ thiết lập] ·
  ô "Nhập số phiếu xuất" · caret.
- **Radio thu tiền:** Chưa thu tiền / **Thu tiền ngay** (+ dropdown phương thức **Tiền mặt / CK**).
- Checkbox **Kiêm phiếu xuất** (sinh phiếu xuất kho) + **Lập kèm hóa đơn** (sinh hóa đơn GTGT).
- Badge trạng thái: **ĐÃ LẬP HÓA ĐƠN**. Nút: Hướng dẫn sử dụng · phím tắt · ⚙ · X.
- **→ Tabs chứng từ liên kết (theo checkbox):** `Chứng từ ghi nợ` · `Phiếu xuất` · `Hóa đơn` (nếu Thu tiền
  ngay thêm `Phiếu thu`/`Thu tiền gửi`). **1 lần lập = nhiều chứng từ.**

### 1.2 Tab "Chứng từ ghi nợ" (doanh thu)
- **Header:** Mã khách hàng (`Combobox` + ＋quick-add + **icon $ xem công nợ**) · Tên KH · **MST/CCCD** (lookup)
  · Người liên hệ · Địa chỉ · Nhân viên bán hàng (＋) · Diễn giải · Ngày hạch toán · Ngày chứng từ · Số chứng
  từ (BH00001) · **Tham chiếu** (…) · **▾ Điều khoản thanh toán** (＋) · Số ngày được nợ · Hạn thanh toán.
- **Lưới `Hàng tiền`** (toggle **"Hiển thị tài khoản"** để hiện cột TK):
  `# · Mã hàng · Tên hàng · Chiết khấu thương mại (%) · TK công nợ (131) · TK doanh thu (5111) · ĐVT · Số
  lượng · Đơn giá · Thành tiền · % Thuế GTGT · Tiền thuế GTGT · TK thuế GTGT (33311) · 🗑`. Nút **Thêm dòng ·
  Thêm ghi chú · Xóa hết dòng**. **Gợi ý hồ sơ** (AI) · **Chiết khấu** (dropdown: Không chiết khấu / ...).
- **Bút toán:** **Nợ 131 / Có 5111 / Có 33311** (thu ngay → Nợ 111/112 thay 131).
- Checkbox **Là hóa đơn thay thế** · field **sàn TMĐT** (Số đơn hàng hệ thống khác · Sàn TMĐT · Tên shop ·
  Ngày giao hàng thành công · Mã/Tên cửa hàng).
- **Tổng (phải):** Tổng tiền hàng · **Thuế GTGT** · **Tổng tiền thanh toán**.

### 1.3 Tab "Giá vốn" (COGS — tự động)
- **Lưới `Giá vốn`:** `# · Mã hàng · Tên hàng · Kho · TK giá vốn (632) · TK kho (156) · ĐVT · Số lượng · Đơn
  giá vốn (?) · Tiền vốn · 🗑`. **Bút toán: Nợ 632 / Có 156** (đơn giá vốn tự tính BQGQ khi ghi sổ).
- Phím tắt (footer): **Ctrl+3** xem số dư TK · **Ctrl+V / Ctrl+Shift+V** paste từ Excel (tách/không tách
  dòng) · **Ctrl+F3** tra cứu mặt hàng giảm thuế · F3 tìm nhanh · F9 thêm nhanh.

### 1.4 Tab "Phiếu xuất" (xuất kho — sinh cùng)
- Header: Mã KH · Tên KH · **Người nhận** · Địa chỉ · NV bán hàng · **Lý do xuất** ("Xuất kho bán hàng") ·
  **Số phiếu xuất (XK00001)** · **Kèm theo** (Số lượng chứng từ gốc) · Ngày HT/CT · Điều khoản TT.
- Lưới = **Giá vốn** (632/156). → Đây là phiếu xuất kho gắn liền, số riêng XK.

### 1.5 Tab "Hóa đơn" (HĐĐT — sinh cùng)
- Header hóa đơn: Mã KH · Tên KH · **MST/CCCD · Mã số ĐVQHNS · Số CCCD · Số hộ chiếu** · Địa chỉ · Điện thoại
  · **Người mua hàng** · **Hình thức thanh toán (TM/CK)** · **Tài khoản ngân hàng** · **Mẫu số HĐ · Ký hiệu
  HĐ · Số hóa đơn · Ngày HĐ**. → Thông tin hóa đơn GTGT hợp pháp.

### 1.6 Footer & nút
- **Hủy** · toggle **Hiển thị tài khoản** · **Cất** · **Cất và In ▾** (split: Cất/Cất và In/…).

### 1.7 Gap KeToan (deep) cho chứng từ bán hàng
| MISA | KeToan | Cần |
|---|---|---|
| **1 chứng từ = ghi nợ + phiếu xuất + hóa đơn** | invoices (sales) riêng, xuất kho riêng | gộp form đa-chứng-từ (kiêm phiếu xuất + lập kèm HĐ) |
| **Tab Giá vốn tự động (632/156) trong cùng CT** | xuất kho thao tác riêng | sinh dòng giá vốn tự động từ tồn BQGQ khi ghi sổ bán |
| 4 kịch bản (trong nước/XK/đại lý/ủy thác) | chỉ nội địa | thêm loại XK (thuế 0%), đại lý, ủy thác |
| Chiết khấu thương mại trên dòng + bậc | chưa | cột chiết khấu + tính lại tiền/thuế |
| Field sàn TMĐT (shop/đơn hàng/ngày giao) | ✗ | cột nguồn TMĐT [phase sau] |
| Gợi ý hồ sơ / gợi ý thuế (AI) | ✗ | tích hợp LLM [phase sau] |
| Thu tiền ngay (kèm phiếu thu 111/112) | tách bước pay | option thu ngay tạo RV kèm |
| Hình thức TT TM/CK + mẫu số/ký hiệu HĐ | invoices có số HĐ đơn giản | field HĐĐT đầy đủ (khi làm HĐĐT) |

## 2. Các loại chứng từ khác của phân hệ Bán hàng (tóm — deep đợt sau)
- **Báo giá** (Quote): chưa hạch toán, chỉ chào giá → chuyển thành Đơn đặt hàng.
- **Đơn đặt hàng** (Sales Order): cam kết bán, theo dõi giao/còn lại → lập Bán hàng từ đơn.
- **Hợp đồng bán hàng**: khung hợp đồng + điều khoản, theo dõi thực hiện.
- **Hóa đơn** (tab riêng): phát hành hóa đơn độc lập (không kèm bán hàng).
- **Tự động hạch toán HĐ [Mới]**: AI bóc HĐ → tự tạo bút toán.
- **Trả lại hàng bán**: đảo doanh thu (Nợ 5212/33311 / Có 131) + nhập lại kho (Nợ 156/Có 632).
- **Giảm giá hàng bán**: Nợ 5211/33311 / Có 131.
- **Công nợ**: theo dõi 131 theo KH (đối trừ, tuổi nợ).
> Mỗi loại trên có form header+lưới+bút toán riêng — sẽ deep tương tự mục 1 khi cần.
