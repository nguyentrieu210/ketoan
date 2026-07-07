/**
 * Tiền tệ: KeToan lưu tiền là INTEGER (đồng VND). Không dùng float.
 * - pad4: định dạng số thứ tự chứng từ 4 chữ số (NNNN).
 * - amountInWordsVN: đọc số nguyên đồng thành chữ tiếng Việt (sinh lúc POST).
 */

/** Số thứ tự → chuỗi 4 chữ số (vd 1 → "0001", 12345 → "12345"). */
export function pad4(n: number): string {
  return String(n).padStart(4, "0");
}

const ONES = ["không", "một", "hai", "ba", "bốn", "năm", "sáu", "bảy", "tám", "chín"];
const SCALES = ["", "nghìn", "triệu", "tỷ", "nghìn tỷ", "triệu tỷ", "tỷ tỷ"];

/** Đọc 1 nhóm 3 chữ số (0..999). `full`=true buộc đọc hàng trăm kể cả 0 ("không trăm"). */
function readThree(n: number, full: boolean): string {
  const tram = Math.floor(n / 100);
  const chuc = Math.floor((n % 100) / 10);
  const donvi = n % 10;
  const parts: string[] = [];

  if (tram > 0 || full) parts.push(ONES[tram], "trăm");

  if (chuc === 0) {
    if (donvi > 0 && (tram > 0 || full)) parts.push("lẻ");
    if (donvi > 0) parts.push(ONES[donvi]);
  } else if (chuc === 1) {
    parts.push("mười");
    if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(ONES[donvi]);
  } else {
    parts.push(ONES[chuc], "mươi");
    if (donvi === 1) parts.push("mốt");
    else if (donvi === 5) parts.push("lăm");
    else if (donvi > 0) parts.push(ONES[donvi]);
  }
  return parts.join(" ");
}

/**
 * Đọc số nguyên đồng thành chữ tiếng Việt, viết hoa chữ đầu, kết "đồng".
 * Vd 10000000 → "Mười triệu đồng"; 0 → "Không đồng".
 */
export function amountInWordsVN(amount: number): string {
  if (!Number.isFinite(amount)) return "";
  let n = Math.trunc(Math.abs(amount));
  if (n === 0) return "Không đồng";

  const groups: number[] = [];
  while (n > 0) {
    groups.push(n % 1000);
    n = Math.floor(n / 1000);
  }

  const highest = groups.length - 1;
  const parts: string[] = [];
  for (let i = highest; i >= 0; i--) {
    const g = groups[i];
    if (g === 0) continue;
    // Nhóm cao nhất không buộc "không trăm"; các nhóm thấp hơn thì có.
    parts.push(readThree(g, i !== highest));
    if (SCALES[i]) parts.push(SCALES[i]);
  }

  let s = parts.join(" ").replace(/\s+/g, " ").trim();
  s = s.charAt(0).toUpperCase() + s.slice(1);
  return `${amount < 0 ? "Âm " : ""}${s} đồng`;
}
