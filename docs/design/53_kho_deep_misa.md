# 53 — KHO (deep, từng loại chứng từ) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/IN` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 5. KeToan có BQGQ liên hoàn
> + đa kho + costing; đây là các loại chứng từ kho + delta.

> **✅ TRẠNG THÁI 2026-07-09:** ĐÃ LÀM Chuyển kho + Kiểm kê (v0.32.0) + **Lắp ráp/tháo dỡ BOM** (v0.40.0, xuất linh kiện→nhập TP, GL đa dòng cân). **[phase sau]:** FIFO/đích danh/BQ cuối kỳ, lệnh sản xuất phức.

## 1. Nhập kho (`INReceiptDetail`) — KeToan có
- Loại: Nhập mua, Nhập thành phẩm SX, Nhập khác, Nhập điều chuyển. Header: NCC/bộ phận · **Số phiếu nhập** ·
  lý do nhập. Lưới: Mã hàng · **Kho · TK Nợ (15x) · TK Có** · SL · Đơn giá · Thành tiền. **Bút toán Nợ 15x/Có
  (331/154/...)**. → KeToan `inventory` receipt ✓.

## 2. Xuất kho (`INDeliveryDetail`) — KeToan có
- Loại: Xuất bán, Xuất SX, Xuất khác. Lưới: Mã hàng · **Kho · TK Nợ (632/621/627) · TK Có (15x)** · SL · **Đơn
  giá vốn (BQGQ tự tính)**. **Bút toán Nợ 6xx/Có 15x**. → KeToan `inventory` issue ✓.

## 3. Chuyển kho (`INTransferDetail`) — KeToan CHƯA có ⭐
- **3 subtypes (radio):** Xuất kho kiêm vận chuyển nội bộ · Xuất kho gửi bán đại lý · Xuất chuyển kho nội bộ.
- **Header:** Lệnh điều động số · Ngày · Của · Về việc · **Mã/Tên/MST đơn vị nhận** (＋) · **Mã/Tên người vận
  chuyển** · **Hợp đồng vận chuyển · Phương tiện vận chuyển** · Ngày HT/CT · **Mẫu số · Ký hiệu · Số chứng từ**
  (Phiếu xuất kho kiêm vận chuyển nội bộ — chứng từ pháp lý thay hóa đơn khi điều chuyển).
- **Lưới:** Mã hàng · Tên hàng · **Xuất tại kho · Địa chỉ kho xuất · Nhập tại kho · Địa chỉ kho nhập · TK Nợ ·
  TK Có** · ĐVT · SL · Đơn giá vốn · Tiền vốn. Tổng tiền vốn.
- **Bút toán:** cùng công ty khác kho: Nợ 156(kho nhận)/Có 156(kho xuất) — giá trị giữ nguyên; liên chi nhánh:
  qua 1368/1388. → KeToan có đa kho (item_warehouse_stock) nhưng **thiếu chứng từ Chuyển kho + phiếu XKKVCNB**.

## 4. Lệnh sản xuất (`INProductionOrder`) — KeToan có một phần
- Khai báo lệnh SX (thành phẩm, số lượng, đối tượng THCP). Gắn với Giá thành. → KeToan `production_orders` (0011) ✓.

## 5. Lắp ráp, tháo dỡ (`INAssembly`) — KeToan CHƯA có ⭐
- **Lắp ráp:** nhiều linh kiện (xuất kho) → 1 thành phẩm (nhập kho). **Tháo dỡ:** 1 sản phẩm → nhiều bộ phận.
  Cần **định mức (BOM)**. Bút toán: xuất linh kiện Có 15x → nhập TP Nợ 15x (giá = tổng linh kiện). → KeToan có
  `combo_details` (0024) nhưng **chưa có chứng từ lắp ráp/tháo dỡ chạy engine**.

## 6. Kiểm kê (`INAuditList`) — KeToan CHƯA có ⭐
- **Dialog tạo:** **Kiểm kê kho** (Tất cả / kho cụ thể) + **Đến ngày**. → Sinh biên bản: hệ thống điền **SL
  sổ sách**, user nhập **SL thực đếm** → **chênh lệch thừa/thiếu** → hạch toán xử lý: thừa Nợ 156/Có 3381,
  thiếu Nợ 1381/Có 156. → KeToan **chưa có kiểm kê + điều chỉnh**.

## 7. Tính giá xuất kho (`INCalcPrice`) — khác phương pháp KeToan
- Cuối kỳ: tính lại giá vốn xuất theo phương pháp cấu hình (**Bình quân cuối kỳ / FIFO / Đích danh**). KeToan
  dùng **BQGQ liên hoàn (perpetual)** — không cần bước cuối kỳ. Gap: hỗ trợ FIFO/đích danh/BQ cuối kỳ nếu cần.

## 8. Gap tổng Kho
| Chứng từ | KeToan | Cần |
|---|---|---|
| Nhập/Xuất kho | ✓ (BQGQ) | — |
| **Chuyển kho** | ✗ (chỉ có đa kho ngầm) | chứng từ chuyển + phiếu XKKVCNB (mẫu số/ký hiệu) + 3 subtypes |
| **Kiểm kê kho** | ✗ | dialog kỳ→sinh biên bản SL sổ vs thực → điều chỉnh 1381/3381 |
| **Lắp ráp/tháo dỡ** | ✗ (có combo data) | chứng từ BOM lắp/tháo chạy engine kho |
| Tính giá xuất (FIFO/đích danh) | chỉ BQGQ | thêm phương pháp (config theo item/company) |
| Báo cáo đối chiếu kho↔sổ cái | có sổ chi tiết | thêm báo cáo đối chiếu 15x GL vs thẻ kho |
