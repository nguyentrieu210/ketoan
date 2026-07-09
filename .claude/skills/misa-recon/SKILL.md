---
name: misa-recon
description: >-
  Trinh sát nghiệp vụ MISA AMIS để chưng cất 360° MỘT phân hệ và viết BRD hoàn
  chỉnh (backend + frontend + cơ chế link field + liên kết chéo + gap analysis)
  cho app kế toán KeToan (Cloudflare Worker/D1 tại C:\AppWeb\KeToan). Dùng skill
  NÀY mỗi khi user muốn: mở / đào / nghiên cứu MISA AMIS (hay gọi tắt "MISA"),
  "bóc tách nghiệp vụ", "clone 1:1 MISA", chụp ảnh đánh giá tính năng MISA cho
  đầy đủ, đối chiếu backend KeToan xem đã có gì / thiếu gì, viết BRD/spec cho một
  phân hệ (Quỹ/Tiền mặt, Ngân hàng, Mua hàng, Bán hàng, Kho, TSCĐ, CCDC, Tiền
  lương, Thuế, Giá thành, Tổng hợp/GL/Sổ cái, Ngân sách, Hợp đồng, Báo cáo, COA,
  Danh mục...), hay phân tích cơ chế link field + liên kết chéo giữa các phân hệ.
  Kích hoạt KỂ CẢ khi user chỉ nói "đào MISA phân hệ X", "MISA có gì mình chưa
  có", "làm spec module X theo MISA", "chụp hết màn hình MISA phần Y". KHÔNG dùng
  để trực tiếp code / triển khai tính năng (đó là skill app-factory) — skill này
  DỪNG ở BRD + gap analysis + album ảnh bằng chứng.
---

# misa-recon — Trinh sát & chưng cất nghiệp vụ MISA AMIS cho KeToan

Nhiệm vụ: mở web **MISA AMIS Kế toán**, đào sâu **đúng 1 phân hệ** cho tới từng
ngóc ngách, **chụp ảnh bằng chứng đầy đủ (không sót)**, đối chiếu với code
**KeToan** (`C:\AppWeb\KeToan`), rồi viết một **BRD 360°** đủ để một dev (hoặc
skill `app-factory`) dựng lại tính năng đó 1:1 mà không phải mở lại MISA.

Sản phẩm cuối = **1 file BRD** trong `docs/design/` + **1 album screenshot** +
**bảng gap analysis** bám đúng schema/route/màn hiện có của KeToan.

> **Tại sao phải kỹ tới mức này.** BRD là hợp đồng giữa "quan sát MISA" và "code
> KeToan". Nếu recon bỏ sót một link-field, một bút toán, hay một luồng chứng từ
> → BRD thiếu → dev dựng ra tính năng cụt mà **không ai biết nó cụt ở đâu** cho
> tới khi kế toán thật dùng và phát hiện. Vì vậy giá trị của skill nằm ở **tính
> đầy đủ có bằng chứng**: mỗi khẳng định trong BRD phải tựa vào một ảnh chụp. Đây
> là kỷ luật checklist có ảnh, không phải thủ tục giấy tờ.

## Điều kiện cần (kiểm trước khi chạy)

- **Chrome extension `claude-in-chrome` đã kết nối** và **user đã đăng nhập MISA
  AMIS** trong một tab. Skill làm việc trong phiên đăng nhập sẵn của user — KHÔNG
  tự đăng nhập, KHÔNG đoán URL. Nếu chưa có tab AMIS mở/đăng nhập, dừng lại và nhờ
  user mở + báo khi sẵn sàng.
- Dùng **claude-in-chrome** (điều hướng + click + screenshot được), KHÔNG dùng
  `computer-use` cho trình duyệt (browser bị khoá ở tier "read", không click được).
  Cách lái xem `references/chrome-driving.md`.
- Làm việc trực tiếp trên cây code `C:\AppWeb\KeToan` để đọc hiện trạng & ghi BRD.

## Quy trình 5 pha

### Pha 0 — Chốt phạm vi & mở ngữ cảnh
1. **Chốt đúng 1 phân hệ.** Nếu user chưa nói rõ, hỏi 1 câu. Các phân hệ MISA AMIS
   Kế toán thường gặp: Tổng quan/Dashboard · **Quỹ (tiền mặt)** · **Ngân hàng** ·
   **Mua hàng** · **Bán hàng** · **Kho** · **CCDC** · **TSCĐ** · **Tiền lương** ·
   **Thuế** · **Giá thành** · **Tổng hợp (GL/Sổ cái)** · **Ngân sách** · **Hợp
   đồng** · **Báo cáo** · **Danh mục** (KH/NCC/VTHH/COA/nhân viên...) · **Thiết lập**.
   Một phân hệ = một lần chạy. Nếu user đòi nhiều phân hệ, làm lần lượt.
2. **Xác nhận điều kiện cần** ở trên (tab AMIS + extension).
3. **Tạo thư mục output** cho phân hệ:
   `C:\AppWeb\KeToan\docs\design\misa-recon\<module-slug>\screenshots\`
   (ví dụ `<module-slug>` = `ban-hang`, `mua-hang`, `quy`, `kho`...).
4. **Chọn số thứ tự doc.** Liệt kê `docs/design/*.md`, lấy số NN lớn nhất, dùng
   **NN+1** cho file BRD mới: `docs/design/<NN+1>_<module-slug>_misa_360.md`
   (hiện có tới 47 → mặc định bắt đầu từ 48).

### Pha 1 — Trinh sát 360° (chụp ảnh + bóc tách)
Đây là phần "đào mọi ngóc ngách". Nguyên tắc và checklist đầy đủ ở
**`references/exploration-checklist.md`** — đọc file đó trước khi bắt đầu chụp.

Tóm tắt luồng:
1. **Dựng bản đồ phân hệ trước.** Mở phân hệ trên MISA, chụp trang chủ/workspace
   của nó, liệt kê **mọi tab / menu con / màn hình** thuộc phân hệ. Đây là mục lục
   để không sót màn nào.
2. **⭐ QUÉT SẠCH NÚT BẤM ở mỗi màn — không sót nút nào.** Đây là kỷ luật cốt lõi:
   mỗi tính năng MISA nấp sau một nút. Với mỗi màn: (a) dùng `read_page`/`get_page_text`
   liệt kê **100% control** (button, caret ▾, link, icon-only refresh/gear/print/"?",
   tab, toggle, checkbox, menu "Khác/…", menu hành động trên dòng, context-menu); (b)
   **bấm thử TỪNG nút** để xem nó mở ra tính năng gì rồi **chụp**; (c) ghi vào **Bảng
   kiểm kê nút bấm**. An toàn: nút 🟢 mở/hiển thị → bấm hết; nút 🟡 Cất/Ghi sổ/Duyệt/
   Gửi/Khóa và 🔴 Xóa → chỉ mở tới **dialog xác nhận** để đọc+chụp rồi **Hủy**, KHÔNG
   xác nhận trên dữ liệu thật của user. Chi tiết đầy đủ ở `references/exploration-checklist.md`
   ("Quy tắc Vàng — Quét sạch nút bấm").
3. **Đi từng màn hình, soi qua 10 lớp** (xem checklist): (1) nghiệp vụ & quy trình
   · (2) danh sách màn hình/tab · (3) từng field · (4) **link fields** · (5) bút
   toán/hạch toán · (6) luồng chứng từ liên kết (lập từ / lập kèm) · (7) báo cáo ·
   (8) thiết lập/tùy chọn · (9) phân quyền · (10) ràng buộc nghiệp vụ.
4. **Kỷ luật chụp ("không sót"):** với mỗi màn phải có ảnh của — list view · form
   thêm/sửa **mở thật** · **từng dropdown/link-field mở ra** để thấy options + nút
   "＋ tạo nhanh" · **từng nút/menu bấm ra gì** · **hover dòng** để lộ menu hành động ·
   popup/wizard nhiều bước · báo cáo liên quan · màn thiết lập/tùy chọn của phân hệ.
5. **Ghi song song lúc chụp.** Vừa chụp vừa bóc field + nút vào bảng nháp (field: tên
   · kiểu · bắt buộc? · mặc định · link danh mục · auto-tính; nút: nhãn · bấm ra gì ·
   tính năng). Đặt tên ảnh có thứ tự: `NN_<screen>_<detail>.png`.
6. **Không được để trống — phải ghi lý do.** Khu vực/nút không quan sát/bấm được (cần
   data mẫu, thiếu quyền, cần bật tính năng, nút disabled) → ghi rõ *"chưa quan sát
   được / chưa bấm được: <lý do>"* + (với nút disabled) **điều kiện để nó bật**. KHÔNG
   bỏ trắng lặng lẽ — trắng = dev tưởng không có.

### Pha 2 — Đối chiếu hiện trạng KeToan
Mục tiêu: biết chính xác KeToan **đã có gì** cho phân hệ này để gap analysis bám
code thật, không nói chung chung. Cách map MISA → KeToan (schema, link-field, API,
màn, pipeline migration) ở **`references/ketoan-conventions.md`**.

- **Schema/DB:** đọc `migrations/customer/*.sql` — tìm bảng + cột liên quan phân hệ
  (grep theo từ khoá nghiệp vụ). Ghi cột đã có vs field MISA cần.
- **API:** đọc `src/worker/routes/<x>.ts` tương ứng (vd `invoices.ts`, `inventory.ts`,
  `vouchers.ts`, `parties.ts`, `lookups.ts`).
- **FE:** đọc `src/frontend/screens/<X>Page.tsx` + `src/frontend/components/forms/*`.
- Lập **bảng đối chiếu** cho từng field / link-field / bút toán / luồng chứng từ:
  cột `MISA có` → `KeToan hiện có` → `Delta (thiếu / khác / cần bổ sung)`.

### Pha 3 — Viết BRD 360°
Viết `docs/design/<NN+1>_<module-slug>_misa_360.md` theo
**`references/brd-template.md`** — bám đúng phong cách các doc 42–47 (nguồn thiết
kế, map MISA→React/shadcn, 6 trạng thái, design tokens MISA, delta so hiện trạng,
kế hoạch migration non-destructive).

BRD **bắt buộc đủ** các mục (thiếu mục nào = recon chưa xong):
1. Tổng quan nghiệp vụ (mục đích, actor, phạm vi core vs [design-ref phase sau])
2. Sơ đồ quy trình end-to-end + trạng thái/workflow
3. Danh mục màn hình (bảng, mỗi màn link tới ảnh)
3b. **Bảng kiểm kê nút bấm & tính năng** — mọi control đã bấm: nhãn/icon · vị trí ·
    loại · bấm ra gì · tính năng · KeToan đã có? (đây là bằng chứng "không sót nút nào")
4. **Bảng field-by-field** mỗi màn (field · kiểu · bắt buộc · mặc định · validation · auto-tính)
5. **Bảng cơ chế link field** — cột: Field ↔ Danh mục MISA ↔ Bảng D1 KeToan ↔
   Endpoint lookup ↔ Cho tạo nhanh? ↔ Auto-fill gì. (Đây là mục user nhấn mạnh.)
6. **Bút toán / hạch toán** — mỗi nghiệp vụ sinh định khoản Nợ/Có nào, TK mặc định,
   sổ sách ảnh hưởng.
7. **Luồng chứng từ liên kết** — chứng từ nguồn → đích ("lập từ / lập kèm").
8. **Liên kết chéo** — phân hệ này phụ thuộc / cấp dữ liệu cho phân hệ nào khác của
   KeToan (danh mục dùng chung, TK, ảnh hưởng GL/báo cáo/công nợ/kho).
9. **Gap analysis** — bảng `Đã có / Thiếu / Cần bổ sung`: migration (ADD COLUMN
   nullable + bảng con), route mới/sửa, màn FE mới/sửa. Đánh dấu phần **đụng GL /
   engine** cần review đối kháng.
10. **Kế hoạch migration non-destructive** (thứ tự, tên file migration đề xuất).
11. **Album screenshot** (đường dẫn tương đối tới thư mục ảnh, đánh số khớp các mục).

### Pha 4 — Bàn giao
Tóm tắt ngắn cho user (tiếng Việt, súc tích): phân hệ · số màn đã chụp · số field
bóc tách · số link-field · số gap chính · đường dẫn file BRD. Đề xuất ưu tiên
triển khai. Ghi rõ: bước dựng code là việc của skill **`app-factory`**, không phải
skill này.

## Ranh giới
- Skill này **chỉ nghiên cứu + viết spec**. Không sửa schema, không viết route, không
  đụng code chạy. (Chuyển sang `app-factory` để triển khai.)
- Mỗi lần **1 phân hệ**. Đào rộng-nông nhiều phân hệ một lượt là phản mục tiêu.
- **Không bịa.** Field/bút toán/luồng nào chưa tận mắt thấy trên MISA thì đánh dấu
  "chưa quan sát được", không suy diễn thành sự thật.

## File tham chiếu
- `references/exploration-checklist.md` — checklist 10 lớp đầy đủ + kỷ luật chụp ảnh (đọc trước Pha 1).
- `references/ketoan-conventions.md` — cách MISA → KeToan: schema D1, cơ chế link field, factory API, pipeline migration, đánh số doc (đọc trước Pha 2 & 3).
- `references/brd-template.md` — khung BRD 360° đầy đủ để copy (đọc trước Pha 3).
- `references/chrome-driving.md` — mẹo lái claude-in-chrome để điều hướng + chụp MISA (đọc trước Pha 1).
