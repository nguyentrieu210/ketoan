# 58 — QUẢN LÝ HÓA ĐƠN / HĐĐT (deep) — MISA AMIS 360° → KeToan

> Deep-dive live `/app/IP` (2026-07-09). Mở rộng [[49_nghiepvu_misa_360]] mục 11.
> KeToan quản lý hóa đơn nội bộ (`invoices`) nhưng **CHƯA có HĐĐT pháp lý** (T-VAN blocked). Module lớn phase sau.

## 1. Khung pháp lý & kết nối
- Phát hành theo **NĐ 70/2025/NĐ-CP + 123/2020/NĐ-CP**. Kết nối **MeInvoice** (T-VAN của MISA) để truyền
  Tổng cục Thuế (TCT). Thiết lập: **Email gửi HĐ · Chữ ký số · Lịch sử truyền nhận với TCT · Tùy chọn**.

## 2. Luồng nghiệp vụ HĐĐT
1. **Đăng ký/Thay đổi thông tin sử dụng HĐĐT** (mẫu 01/ĐKTĐ-HĐĐT gửi TCT).
2. **Khởi tạo mẫu** hóa đơn (mẫu số, ký hiệu, logo, trường tùy biến).
3. **Xuất và gửi hóa đơn** — từ chứng từ bán hàng → ký số → truyền TCT → gửi email KH. Trạng thái: chờ ký/đã
   ký/đã gửi TCT/TCT cấp mã/gửi KH.
4. **Thông báo hóa đơn lập sai** (mẫu 04/SS-HĐĐT).
5. **Xử lý hóa đơn không hợp lệ** · **Biên bản điều chỉnh/thay thế hóa đơn**.
6. **Lập hóa đơn điều chỉnh / thay thế / hủy** (theo NĐ123: điều chỉnh tăng/giảm, thay thế, hủy).

## 3. Báo cáo
- Bảng kê hóa đơn đã sử dụng · Thống kê số lượng hóa đơn đã phát hành · Danh sách hóa đơn điều chỉnh/thay thế
  · **Danh sách Hủy hóa đơn (NĐ123/2020/NĐ-CP)**.

## 4. Gap tổng HĐĐT
| Hạng mục | KeToan | Cần |
|---|---|---|
| Số hóa đơn nội bộ trên `invoices` | ✓ (số đơn giản) | — |
| **Đăng ký sử dụng HĐĐT (01/ĐKTĐ)** | ✗ | [phase sau] |
| **Khởi tạo mẫu hóa đơn** (mẫu số/ký hiệu/template) | ✗ | quản lý mẫu HĐ |
| **Ký số + truyền TCT (T-VAN/MeInvoice)** | ✗ | **tích hợp T-VAN provider** (chặn hiện tại) |
| **Điều chỉnh / thay thế / hủy** (NĐ123) | ✗ | quy trình xử lý sai sót |
| **Biên bản điều chỉnh/thay thế** + 04/SS-HĐĐT | ✗ | mẫu biên bản |
| Gửi email HĐ cho KH | ✗ | tích hợp email |
| Lịch sử truyền nhận TCT | ✗ | log giao dịch T-VAN |

> **Kết luận:** đây là **module lớn phụ thuộc T-VAN provider** (MeInvoice/hóa đơn điện tử). KeToan phải tích
> hợp T-VAN để phát hành hợp pháp — [phase sau, ưu tiên khi khách cần xuất HĐĐT thật]. Trước mắt KeToan chỉ
> lưu thông tin hóa đơn (số/mẫu/ký hiệu) trên `invoices` để hạch toán, không phát hành pháp lý.
