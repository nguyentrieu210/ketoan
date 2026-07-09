# Checklist trinh sát 360° — soi 1 phân hệ MISA qua 10 lớp

Mục tiêu của file này: cho bạn một **danh sách tick có bằng chứng** để không sót
ngóc ngách nào. Cách dùng: với **mỗi màn hình** trong phân hệ, đi hết 10 lớp dưới;
mỗi ý cần một ảnh chụp hoặc một dòng ghi chú (nếu "chưa quan sát được" thì ghi lý do).

> Triết lý: MISA giấu rất nhiều nghiệp vụ **sau dropdown, sau nút "＋", sau tab
> "Khác", trong tùy chọn hệ thống, và trong các bút toán tự sinh khi ghi sổ**. Một
> ảnh chụp list view suông gần như vô giá trị. Giá trị nằm ở việc **mở** mọi thứ ra.

---

## ⭐ QUY TẮC VÀNG — QUÉT SẠCH NÚT BẤM (không sót nút nào)
**Mỗi tính năng của MISA nấp sau một nút. Bỏ sót một nút = bỏ sót một tính năng =
BRD thiếu.** Vì vậy, với **mỗi màn hình**, bạn phải làm đủ 3 bước sau trước khi rời:

1. **Liệt kê 100% control có thể bấm.** Dùng `read_page`/`get_page_text` để lấy DOM
   và kê ra **mọi** phần tử tương tác: `button`, `[role=button]`, `a`/link, `[role=menuitem]`,
   caret ▾, icon-only (refresh/gear/print/barcode/"?"/"i"), tab, toggle/switch,
   checkbox, breadcrumb, hyperlink trong ô bảng, nút hiện-khi-hover trên dòng. Icon
   không nhãn thì đọc `title`/`aria-label`/tooltip để biết tên.
2. **Bấm thử TỪNG nút để xem nó làm gì** (theo phân loại an toàn ở dưới) và **chụp
   kết quả**: mở dropdown → chụp options; mở menu → chụp các mục con; mở dialog/wizard
   → chụp; đổi tab → chụp; caret ▾ của split-button → chụp menu biến thể.
3. **Ghi vào Bảng kiểm kê nút bấm** (một dòng/nút): `Nhãn/icon · Vị trí · Loại · Bấm
   ra gì · Tính năng nó mở · KeToan đã có?`. Bảng này đổ thẳng vào BRD (mục 3b).

### Phân loại an toàn khi bấm (làm trên MISA thật của user)
- 🟢 **Nút MỞ/HIỂN THỊ — bấm thoải mái, bấm HẾT:** dropdown, caret ▾, menu "Khác/…",
  tab, filter, gear, "Thực hiện hàng loạt ▾", "Tiện ích ▾", "Thêm ▾", "＋ tạo nhanh",
  mở form **thêm mới trống**, mở form **sửa để xem** (không bấm Cất), link chi tiết,
  báo cáo, thiết lập. Đây là nơi 90% tính năng ẩn — phải quét bằng hết.
- 🟡 **Nút GHI/HỦY/DUYỆT/GỬI/KHÓA (Cất, Ghi sổ, Duyệt, Gửi, Khóa sổ, In-thật):** bấm
  để **mở tới bước xác nhận / dialog** rồi **ĐỌC + CHỤP dialog đó**, sau đó **Hủy/Đóng**
  — KHÔNG xác nhận trên dữ liệu thật. Ghi lại tính năng từ chính dialog xác nhận.
- 🔴 **Nút XÓA / phá hủy:** chỉ mở tới hộp xác nhận để đọc cảnh báo rồi **Hủy**. Tuyệt
  đối không xác nhận xóa dữ liệu thật của user. (Muốn thử trọn vòng ghi sổ/xóa thì
  hỏi user có bản demo/sandbox không.)

> Không nút nào được bỏ qua chỉ vì "chắc là không quan trọng". Nếu một nút bị vô
> hiệu (disabled) → ghi lại nút đó + điều kiện để nó bật (thường lộ tính năng nghiệp
> vụ, vd "Ghi sổ chỉ bật khi ở trạng thái Nháp"). Nút chưa bấm được → ghi "chưa bấm
> được: <lý do>", cấm bỏ trắng.

---

## Lớp 0 — Bản đồ phân hệ (làm 1 lần, đầu tiên)
- [ ] Mở phân hệ, chụp trang chủ / workspace của nó.
- [ ] Liệt kê **mọi tab ngang** + **mọi mục trong menu "Khác"/dropdown** + mọi màn
      con. Đây là mục lục — mọi màn trong danh sách này phải được đào ở dưới.
- [ ] Ghi cây điều hướng: Phân hệ → Tab → Màn → (Form/Popup/Wizard).

## Lớp 1 — Nghiệp vụ & quy trình
- [ ] Phân hệ này giải quyết nghiệp vụ gì? Ai dùng (vai trò)?
- [ ] Quy trình end-to-end gồm những bước nào? (vd Bán hàng: Báo giá → Đơn hàng →
      Xuất kho → Hóa đơn → Thu tiền.)
- [ ] Có tab "Quy trình" trong MISA không? Chụp sơ đồ đó.
- [ ] **Vòng đời trạng thái** của chứng từ chính (nháp / chờ duyệt / đã ghi sổ /
      hủy / khóa sổ...). Nút nào chuyển trạng thái nào?

## Lớp 2 — Danh sách màn hình / list view
Với mỗi list view:
- [ ] Chụp toàn bảng. Ghi **mọi cột** (tên + kiểu hiển thị: số/ngày/badge/tiền).
- [ ] Các **KPI tile / thẻ chỉ số** phía trên (công thức suy ra từ đâu?).
- [ ] **Toolbar**: mọi nút (Thêm ▾, Lọc ▾, Tìm kiếm, Xuất Excel, gear ẩn/hiện cột,
      Thực hiện hàng loạt, In, refresh, barcode, "Thêm bằng AI"...). Mở từng dropdown.
- [ ] **Bộ lọc**: các tham số lọc (kỳ, trạng thái, đối tượng...). Mở ra chụp.
- [ ] **Dải bulk action** khi tick nhiều dòng (Ghi sổ / Hủy / Xóa / In) — điều kiện
      bật/tắt theo trạng thái.
- [ ] **Menu hành động trên dòng** (hover / nút ▾ cuối dòng): Sửa, Xem, Nhân bản,
      Ghi sổ, In, Xóa... Chụp menu mở.
- [ ] Dòng **Tổng** cuối bảng (cộng cột nào).
- [ ] Phân trang (client hay server? "X–Y / Z" hay "Tải thêm").

## Lớp 3 — Từng field trong form (field-by-field)
Mở form thêm/sửa **thật** (không chỉ nhìn list). Với **mỗi field**:
- [ ] Nhãn field + có dấu `*` (bắt buộc) không.
- [ ] Kiểu: text / số / tiền (định dạng nghìn) / ngày / dropdown / checkbox /
      textarea / lưới con (grid) / upload / tag nhiều giá trị.
- [ ] Giá trị **mặc định** (prefill) khi mở form mới.
- [ ] **Auto-tính / auto-fill**: field nào tự điền từ field khác (vd chọn KH →
      tự điền tên/địa chỉ/công nợ; số lượng × đơn giá = thành tiền; thuế suất → tiền thuế).
- [ ] **Ẩn/hiện theo điều kiện** (vd chọn loại phiếu khác → hiện/ẩn nhóm field;
      field chỉ hiện khi dòng chạm TK 141/334).
- [ ] Read-only field (nền xám) vs field nhập được.
- [ ] Field khóa khi sửa (`lockOnEdit` — vd mã sau khi tạo).
- [ ] **Lưới con / bảng dòng** trong form (vd dòng hàng hóa, dòng định khoản Nợ/Có,
      lưới TK ngân hàng, lưới người phụ thuộc): chụp + bóc từng cột của lưới, nút
      "Thêm dòng / Xóa hết dòng".
- [ ] Các **section gập/mở** (collapsible) trong form — mở hết ra chụp.

## Lớp 4 — LINK FIELDS (trường tham chiếu danh mục) — quan trọng nhất
Đây là mục user nhấn mạnh. Với **mỗi dropdown/combobox trỏ tới một danh mục**:
- [ ] **Mở dropdown ra chụp** danh sách giá trị.
- [ ] Trỏ tới **danh mục nào** (Khách hàng/NCC, Hàng hóa, Tài khoản, Kho, Nhân viên,
      Đơn vị tính, Khoản mục chi phí, Công trình/dự án, Hợp đồng, Ngân hàng, Mã
      thống kê, Điều khoản thanh toán...).
- [ ] Có **ô tìm kiếm** trong dropdown không? Lọc theo gì (mã/tên)?
- [ ] Có nút **"＋ Thêm mới / Tạo nhanh"** ngay trong dropdown không? Bấm → chụp
      form tạo nhanh (quick-create) hiện ra.
- [ ] Chọn xong thì **auto-fill** những field nào khác (tên, địa chỉ, TK ngầm định,
      giá, thuế suất...).
- [ ] Có **lọc phụ thuộc** không (vd chọn kho trước mới hiện hàng trong kho đó;
      TK ngân hàng lọc theo 112).
- [ ] Với link-field là **Tài khoản (COA)**: có gợi ý theo tiền tố không (5111 doanh
      thu, 632 giá vốn, 156 kho...). Ghi lại TK mặc định gợi ý.

→ Kết quả lớp này đổ thẳng vào **Bảng cơ chế link field** của BRD.

## Lớp 5 — Bút toán / hạch toán (định khoản)
Với mỗi loại chứng từ:
- [ ] Khi **ghi sổ**, sinh bút toán Nợ/Có nào? (Chụp tab "Hạch toán" / panel định
      khoản trong form; hoặc mở lại chứng từ đã ghi sổ để xem định khoản.)
- [ ] TK **định khoản mặc định** theo loại nghiệp vụ (loại phiếu → dòng Nợ/Có mẫu).
- [ ] Bút toán phụ (thuế GTGT, chiết khấu, giá vốn tự động khi bán, chênh lệch...).
- [ ] Ảnh hưởng **sổ sách** nào (Sổ cái, Sổ quỹ, Sổ kho, Công nợ, Thuế).
- [ ] Ràng buộc **cân Nợ = Có** khi ghi sổ.

## Lớp 6 — Luồng chứng từ liên kết (lập từ / lập kèm)
- [ ] Chứng từ này **lập từ** chứng từ nào (vd Hóa đơn lập từ Đơn hàng; Phiếu nhập
      lập từ Đơn mua)? Chụp nút/menu "Lập từ...".
- [ ] Chứng từ này **sinh ra / lập kèm** chứng từ nào (vd Bán hàng lập kèm Phiếu
      xuất kho + Hóa đơn; Thu tiền theo hóa đơn)?
- [ ] Cơ chế **đối trừ công nợ / gán hóa đơn** (chọn hóa đơn còn nợ để trừ).
- [ ] Bản đảo / hủy có sinh bút toán đảo không.

## Lớp 7 — Báo cáo liên quan
- [ ] Phân hệ có tab "Báo cáo" / báo cáo riêng nào? Liệt kê + chụp danh mục báo cáo.
- [ ] Với báo cáo chính: tham số lọc (kỳ, TK, đối tượng), các cột, có drill-down cây không.
- [ ] Báo cáo nào là **sổ sách bắt buộc** (Sổ cái, Sổ chi tiết, Bảng kê...).

## Lớp 8 — Thiết lập / tùy chọn ảnh hưởng hành vi
- [ ] Vào **Thiết lập** của phân hệ (hoặc Hệ thống → Tùy chọn): option nào đổi hành
      vi nghiệp vụ (vd cho phép âm kho, tính giá xuất kho theo phương pháp nào, đánh
      số chứng từ, bắt buộc duyệt, hạn mức công nợ).
- [ ] **Quy tắc đánh số chứng từ** (naming series): tiền tố, format, số tiếp theo.
- [ ] Mẫu in / mẫu chứng từ (có thì ghi nhận, không cần chụp chi tiết ở MVP).

## Lớp 9 — Phân quyền
- [ ] Vai trò nào thao tác được (kế toán viên / kế toán trưởng / thủ quỹ / thủ kho).
- [ ] Hành động nhạy cảm cần quyền cao (ghi sổ, hủy, khóa sổ, sửa TK hạch toán).

## Lớp 10 — Ràng buộc & quy tắc nghiệp vụ
- [ ] Kiểm tra tồn kho (không cho xuất quá tồn?), âm quỹ (cảnh báo?).
- [ ] Hạn mức công nợ khách hàng.
- [ ] Chặn theo **kỳ kế toán / khóa sổ** (không sửa chứng từ đã khóa).
- [ ] Ràng buộc số chứng từ (cấp lúc ghi sổ, không trùng).
- [ ] Validation dữ liệu (mã trùng, ngày hợp lệ, số dương...).

---

## Kỷ luật đặt tên & lưu ảnh
- Lưu vào `docs/design/misa-recon/<module-slug>/screenshots/`.
- Tên ảnh: `NN_<screen>_<detail>.png` — NN 2 chữ số theo thứ tự chụp.
  - Ví dụ: `01_workspace-banhang.png`, `05_form-hoadon_full.png`,
    `06_form-hoadon_dropdown-khachhang.png`, `07_form-hoadon_quickadd-kh.png`,
    `12_hoadon_hachtoan-nocO.png`, `18_baocao_danhmuc.png`.
- Mỗi ảnh có một dòng trong "Album screenshot" của BRD, giải thích nó chứng minh điều gì.

## Tự kiểm trước khi rời Pha 1 ("đã sót gì chưa?")
- [ ] **QUÉT NÚT:** mỗi màn đã liệt kê 100% control (Quy tắc Vàng bước 1) và đã bấm
      thử từng nút 🟢, mở tới xác nhận từng nút 🟡/🔴? **Còn nút nào chưa bấm không?**
      Nếu còn → liệt kê tên nút chưa bấm + lý do.
- [ ] Bảng kiểm kê nút bấm đã đầy cho mọi màn (kể cả caret ▾, icon-only, menu "Khác",
      menu hành động trên dòng, context-menu)?
- [ ] Mọi màn trong Lớp 0 đều đã có ảnh list + form?
- [ ] Mọi dropdown/link-field đều đã mở ra chụp + biết trỏ danh mục nào?
- [ ] Đã xem bút toán thật của ít nhất mỗi loại chứng từ chính?
- [ ] Đã vào Thiết lập/Tùy chọn của phân hệ + mở hết nút trong đó?
- [ ] Mọi ô "chưa quan sát được / chưa bấm được" đều có ghi lý do (không có ô trắng lặng lẽ)?
