# Lái claude-in-chrome để trinh sát + chụp MISA AMIS

MISA AMIS Kế toán là **SPA** (single-page app) chạy trong phiên đăng nhập của user.
Skill làm việc **trong tab user đã mở & đăng nhập** — không tự đăng nhập, không đoán URL.

## Nạp tool (một lần, gộp 1 lệnh)
Nếu tool claude-in-chrome đang deferred, nạp gộp trong MỘT ToolSearch:
```
select:mcp__claude-in-chrome__tabs_context_mcp,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__find,mcp__claude-in-chrome__get_page_text
```
Cần thêm khi gặp: `form_input` (điền form), `read_console_messages` /
`read_network_requests` (debug), `tabs_create_mcp` (mở tab mới nếu cần).

## Vào đúng tab MISA
1. `tabs_context_mcp` → tìm tab có tiêu đề/host MISA AMIS mà user đã đăng nhập.
2. Nếu không thấy tab AMIS đăng nhập → **dừng, nhờ user** mở AMIS + đăng nhập +
   vào đúng phân hệ cần đào, rồi báo lại. Đừng cố tự login.
3. Chỉ điều hướng **trong domain AMIS**. Không mở link lạ.

## Nhịp đào một màn (lặp cho từng màn trong bản đồ phân hệ)
1. `read_page` / `get_page_text` để hiểu cấu trúc DOM + nhãn field trước khi chụp
   (đọc nhanh hơn, chính xác tên field hơn là chỉ nhìn ảnh).
2. **Liệt kê 100% nút bấm trước khi bấm (quét sạch).** Từ DOM `read_page`, kê ra
   MỌI phần tử tương tác để không sót: `button`, `[role=button]`, `a`/link,
   `[role=menuitem]`, `[role=tab]`, `input[type=checkbox]`, toggle/switch, và các
   icon-only (đọc `title`/`aria-label`/tooltip để lấy tên: refresh, gear ⚙, print,
   barcode, "?", "i", caret ▾). Với nút hiện-khi-hover trên dòng bảng, dùng `find`
   để định vị. Đối chiếu danh sách này với những nút bạn đã bấm → **còn nút nào chưa
   bấm thì bấm nốt.**
3. `computer` (screenshot) chụp bằng chứng — lưu vào
   `docs/design/misa-recon/<module-slug>/screenshots/NN_<screen>_<detail>.png`.
4. **Bấm từng nút theo phân loại an toàn** (xem checklist "Quy tắc Vàng"): 🟢 nút
   mở/hiển thị (dropdown, caret ▾, menu "Khác", tab, ⚙, "＋", mở form trống, link
   chi tiết) → bấm HẾT + chụp; 🟡 Cất/Ghi sổ/Duyệt/Gửi/Khóa và 🔴 Xóa → chỉ bấm tới
   **dialog xác nhận**, đọc + chụp, rồi **Hủy** (không xác nhận lên dữ liệu thật).
5. Với form: mở form thêm/sửa **thật** rồi mới bóc field. Đừng suy field từ list view.
6. Với bút toán: mở lại một chứng từ đã ghi sổ, xem tab "Hạch toán"/định khoản → chụp.

## Mẹo
- MISA nhiều bảng cuộn ngang/dọc — cuộn (`computer` scroll) để chụp hết cột; ghi
  chú cột bị khuất nếu ảnh không phủ hết.
- Dropdown dài: chụp phần đầu + ghi "còn N mục" nếu quá dài; điều quan trọng là
  biết nó **trỏ danh mục nào** + có ô tìm + có nút tạo nhanh.
- Dùng `find` để định vị nhanh nút/label theo text tiếng Việt.
- **KHÔNG thao tác ghi dữ liệu thật lên MISA của user** (không bấm Cất/Ghi sổ/Xóa
  trên dữ liệu thật). Chỉ *mở để xem & chụp*. Nếu cần xem form trống thì mở form
  mới rồi thoát, không lưu.
- Nếu một khu vực cần data mẫu mà user chưa có (vd chưa có hóa đơn nào) → ghi "chưa
  quan sát được: chưa có dữ liệu mẫu" vào BRD, đừng bịa.

## Ranh giới an toàn
- Chỉ đọc/chụp. Mọi hành động thay đổi dữ liệu trên tài khoản MISA thật của user
  đều phải hỏi user trước.
- Không tải/nhập file, không đổi thiết lập tài khoản MISA của user.

## Bài học thực chiến (MISA AMIS Kế toán — cập nhật 2026-07-09, phiên đào Danh mục)
- **URL:** app kế toán ở **`https://actapp.misa.vn`** (SSO dùng chung cookie từ
  `amis.misa.vn`). `amis.misa.vn` chỉ là **trang marketing** (có nút Đăng nhập) —
  đừng nhầm là chưa login. Vào thẳng `actapp.misa.vn`; hub Danh mục = `/app/DI`,
  mỗi danh mục có route riêng (vd `/app/DI/DICustomer`).
- **Zoom trang DAO ĐỘNG giữa các screenshot** → tọa độ cố định hay trượt. Cách chắc
  ăn: lấy phần tử bằng **`find`** rồi click bằng **`ref`** (`{action:"left_click",
  ref:"ref_25"}`), hoặc `read_page filter=interactive` để lấy ref các tab/nút.
  Ref bền hơn tọa độ. Với dropdown/menu bung ra (không có ref) mới dùng tọa độ.
- **Cây a11y NGHÈO nhãn** (Vue custom): `read_page` trả nhiều `button` không tên và
  icon không mô tả → **không thể chỉ dựa DOM** để biết nút làm gì. Bắt buộc chụp ảnh
  + mở từng nút để xác định. (Nhưng `read_page` vẫn hữu ích để lấy **ref** click.)
- **Renderer thỉnh thoảng freeze** → `Page.captureScreenshot` timeout ~30s. Không
  phải lỗi thật: **chụp lại** (gọi screenshot đơn) là được. Trong `browser_batch`,
  để screenshot ở cuối; nếu batch fail ở bước screenshot, chụp lại riêng.
- **Menu bulk ("Thực hiện hàng loạt")** thường **disabled tới khi tick chọn dòng** —
  tick checkbox dòng trước rồi mới mở. Nếu vẫn không bung (glitch), ghi "chưa mở được".
- **Split-button caret ▾** tách biệt với nút chính: nút chính = hành động mặc định
  (vd mở form Thêm), caret = menu biến thể (vd "Nhập từ Excel"). Phải bấm **caret**
  riêng, không bấm nhầm nút chính.
- **Form nghiệp vụ MISA nhiều TAB** — mỗi tab một cụm field/lưới; phải mở **hết tab**
  (ref các tab liền nhau, vd ref_307..312). Radio phân loại (Tổ chức/Cá nhân, loại
  chứng từ) **đổi bộ field** → chụp cả các biến thể.
- **Section GẬP (accordion `▸/▼`)** trong form (vd form Vật tư: Thông tin ngầm định,
  Chiết khấu, Đơn vị chuyển đổi, Công thức tính số lượng, Thông tin bổ sung) — phần
  giàu nhất thường **nằm trong accordion đóng sẵn**. Mở **HẾT**. Mẹo: mở **từ dưới
  lên** (click header thấp nhất trước) để các header phía trên giữ nguyên tọa độ khi
  nội dung bung ra; rồi cuộn trong sheet để chụp từng phần.
- **Picker trước form** — một số danh mục (Vật tư hàng hóa) bấm Thêm ra **màn chọn
  loại/tính chất** (right-sheet 6 lựa chọn) TRƯỚC khi vào form; form đổi theo loại
  chọn. Chụp cả picker + ít nhất loại giàu nhất (và ghi khác biệt các loại còn lại).
- **List danh mục điều hướng thẳng URL** `/app/DI/DI<Name>` (DICustomer, DIVendor,
  DIEmployee, DIInventoryItems, DIAccount, DIStock, DIVoucherType, DICurrency...) —
  lấy hết href một lần từ `read_page` trên hub `/app/DI`, rồi navigate trực tiếp +
  batch 2–3 màn/lượt: nhanh & ổn định hơn click từ hub nhiều.
- **Nút Thêm đôi khi phải bấm 2 lần** (lần 1 không mở form) — kiểm ảnh, bấm lại
  bằng ref nếu form chưa hiện; empty-state có nút "Thêm" riêng ở giữa màn.
