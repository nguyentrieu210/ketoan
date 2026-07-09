# Khung BRD 360° — copy & điền cho từng phân hệ

Ghi ra `docs/design/<NN+1>_<module-slug>_misa_360.md`. Điền hết mọi mục; mục nào
"chưa quan sát được" thì viết rõ lý do thay vì bỏ trống. Giữ phong cách doc 44/47.

---

```markdown
# <NN> — <Tên phân hệ> (MISA AMIS 360° → KeToan)

> **Nguồn nghiệp vụ:** MISA AMIS Kế toán, phân hệ **<Tên>**, chụp ngày <YYYY-MM-DD>
> (ảnh trong `misa-recon/<module-slug>/screenshots/`).
> **Đích thực thi:** KeToan (React/shadcn + Cloudflare Worker/D1) — xem
> [[45_TECHNICAL_DESIGN_ACCOUNTING_CORE]] cho stack, [[44_SCREEN_BLUEPRINT_FROM_MISA]]
> cho quy ước màn.
> **Nguyên tắc:** giữ UX + nghiệp vụ MISA, viết lại 100% React/shadcn trên REST/D1;
> mọi màn đủ **6 trạng thái**; migration **non-destructive**.
> **Phạm vi:** phần **CORE** (làm) vs **[design-ref, phase sau]** (dựng khung, disable trung thực).

## 1. Tổng quan nghiệp vụ
- Mục đích phân hệ, giá trị cho kế toán.
- Actor / vai trò.
- Phạm vi core MVP vs ngoài core.

## 2. Quy trình end-to-end + trạng thái
- Sơ đồ bước (ascii/mermaid hoặc gạch đầu dòng): B1 → B2 → ...
- Vòng đời trạng thái chứng từ chính + nút chuyển trạng thái.

## 3. Danh mục màn hình
| # | Màn hình | Loại (list/form/popup/report/setting) | Ảnh |
|---|---|---|---|
| 1 | ... | ... | `screenshots/NN_...png` |

## 3b. Kiểm kê nút bấm & tính năng  ⭐ (bằng chứng "không sót nút nào")
Liệt kê **mọi** control đã bấm trên từng màn (button, caret ▾, icon-only, tab, menu
"Khác/…", menu hành động trên dòng, context-menu, toggle). Nút disabled ghi điều kiện bật.
| Màn | Nhãn / icon | Vị trí | Loại | Bấm ra gì | Tính năng nó mở | KeToan đã có? | Ảnh |
|---|---|---|---|---|---|---|---|
| Danh sách HĐ | Thêm ▾ | toolbar | split-button | menu: Hóa đơn / Trả lại / ... | tạo các loại chứng từ bán | một phần | `NN_...png` |
| Danh sách HĐ | ⚙ | toolbar | icon | popover ẩn/hiện cột | tùy biến cột | ✓ | ... |
| Form HĐ | Cất ▾ | footer | split (🟡) | dialog xác nhận (đã Hủy) | Cất / Cất&Thêm / Cất&In | ✓ | ... |
| Dòng HĐ | Sửa ▾ | hover row | menu | Sửa/Nhân bản/In/Xóa | hành động trên dòng | một phần | ... |

## 4. Field-by-field (mỗi màn 1 bảng con)
### 4.x <Tên màn/form>
| Field | Kiểu | Bắt buộc | Mặc định | Auto-tính / auto-fill | Ẩn/hiện điều kiện | Ghi chú |
|---|---|---|---|---|---|---|
| ... | text/số/tiền/ngày/dropdown/grid | ✓/– | ... | ... | ... | ... |

> Lưới con (dòng hàng hóa / định khoản / TK ngân hàng...) bóc riêng từng cột.

## 5. Cơ chế LINK FIELD  ⭐
| Field (MISA) | Danh mục MISA | Bảng D1 KeToan | Endpoint lookup | Quick-create? | Auto-fill field nào |
|---|---|---|---|---|---|
| Khách hàng | Danh mục KH | `parties` (party_type=customer) | `GET /parties?q=&type=customer` | ✓ (POST /parties) | Tên, địa chỉ, MST, công nợ, TK 131 |
| TK doanh thu | Hệ thống TK | `accounts` | `GET /accounts?is_group=0` | – | (gợi ý 5111) |
| Kho | Danh mục Kho | `warehouses` | `GET /warehouses?q=` | ✓ | TK kho ngầm định |
| ... | ... | ... | ... | ... | ... |

> Ghi rõ lọc phụ thuộc (vd "hàng hóa lọc theo kho đã chọn"), và TK gợi ý theo tiền tố.

## 6. Bút toán / hạch toán
| Nghiệp vụ / loại chứng từ | Nợ | Có | TK mặc định | Sổ sách ảnh hưởng |
|---|---|---|---|---|
| ... | ... | ... | ... | GL / Quỹ / Kho / Công nợ / Thuế |

- Bút toán phụ (thuế GTGT, chiết khấu, giá vốn tự động...).
- Ràng buộc cân Nợ=Có.

## 7. Luồng chứng từ liên kết
- Lập từ: <chứng từ nguồn> → <chứng từ này>.
- Sinh ra / lập kèm: <chứng từ này> → <chứng từ đích>.
- Đối trừ công nợ / gán hóa đơn / bản đảo.

## 8. Liên kết chéo với phân hệ khác của KeToan
- Danh mục dùng chung (parties, accounts, inventory_items, warehouses...).
- Ảnh hưởng GL / Báo cáo (Sổ cái, Trial Balance, BCTC) / Công nợ / Kho / Thuế.
- Phân hệ này cần dữ liệu từ / cấp dữ liệu cho: ...

## 9. Gap analysis (đối chiếu hiện trạng KeToan)
> Hiện trạng đọc từ `migrations/customer/*.sql`, `src/worker/routes/*`, `src/frontend/screens/*`.

| Hạng mục | MISA có | KeToan hiện có | Delta / Cần bổ sung | Đụng GL/engine? |
|---|---|---|---|---|
| Field <x> | ✓ | thiếu cột | ADD COLUMN `tbl.col` nullable | – |
| Link-field <y> | ✓ | có bảng, chưa wire | thêm FK + endpoint lookup | – |
| Bút toán <z> | ✓ | chưa | posting rule mới | ✓ review đối kháng |
| Màn <m> | ✓ | có list, thiếu form đầy đủ | nâng FormDialog | – |

## 10. Kế hoạch migration (non-destructive)
- Migration đề xuất: `migrations/customer/00NN_<module>_enrich.sql` — ADD COLUMN
  nullable + bảng con (liệt kê cột/bảng).
- Route: sửa/thêm `src/worker/routes/<x>.ts`.
- FE: màn/form `src/frontend/...`.
- Thứ tự & phần cần review đối kháng.
- **Skill này KHÔNG chạy pipeline** — bàn giao cho `app-factory`.

## 11. Album screenshot (bằng chứng)
| Ảnh | Chứng minh điều gì |
|---|---|
| `screenshots/01_....png` | ... |
```

---

## Lưu ý chất lượng khi điền
- **Mỗi khẳng định tựa vào một ảnh** — nếu không có ảnh, đánh dấu "chưa quan sát được".
- Bảng field-by-field và bảng link-field là "xương sống" — làm đầy đủ nhất có thể.
- Gap analysis phải **trỏ đúng tên bảng/cột/route/màn** của KeToan (đọc code thật ở
  Pha 2), không viết "cần thêm bảng khách hàng" khi `parties` đã tồn tại.
- Đánh dấu rạch ròi CORE vs `[design-ref, phase sau]` để không thổi phồng phạm vi.
