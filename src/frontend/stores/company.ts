import { create } from "zustand";

/** Company (khớp companies backend). */
export type Company = {
  id: string;
  code: string;
  name: string;
  tax_code: string | null;
  accounting_regime: string;
  base_currency: string;
  status: string;
};

const COMPANY_KEY = "kt_company_id";

type CompanyState = {
  /** Danh sách công ty user được gán (nạp từ GET /api/companies). */
  companies: Company[];
  /** company_id đang làm việc — gắn header X-Company-Id mọi request. */
  currentId: string | null;
  loaded: boolean;
  /** Nạp danh sách; tự chọn công ty hiện hành nếu chưa chọn / lựa chọn cũ không còn hợp lệ. */
  setCompanies: (list: Company[]) => void;
  /** Đổi công ty đang làm việc (lưu localStorage). */
  setCurrent: (id: string) => void;
  reset: () => void;
};

export const useCompanyStore = create<CompanyState>((set, get) => ({
  companies: [],
  currentId: typeof localStorage !== "undefined" ? localStorage.getItem(COMPANY_KEY) : null,
  loaded: false,
  setCompanies: (list) => {
    const prev = get().currentId;
    const stillValid = prev && list.some((c) => c.id === prev);
    const nextId = stillValid ? prev : list[0]?.id ?? null;
    if (nextId && nextId !== prev) {
      try { localStorage.setItem(COMPANY_KEY, nextId); } catch { /* ignore */ }
    }
    set({ companies: list, currentId: nextId, loaded: true });
  },
  setCurrent: (id) => {
    try { localStorage.setItem(COMPANY_KEY, id); } catch { /* ignore */ }
    set({ currentId: id });
  },
  reset: () => {
    try { localStorage.removeItem(COMPANY_KEY); } catch { /* ignore */ }
    set({ companies: [], currentId: null, loaded: false });
  },
}));

/** Công ty hiện hành (object) từ state. */
export function currentCompany(state: CompanyState): Company | null {
  return state.companies.find((c) => c.id === state.currentId) ?? null;
}
