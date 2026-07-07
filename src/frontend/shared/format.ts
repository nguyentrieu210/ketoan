/** Nhãn tiếng Việt cho loại tài khoản / root type (doc 44 §C.3). */
export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  asset: "Tài sản",
  liability: "Nợ phải trả",
  equity: "Vốn chủ sở hữu",
  income: "Doanh thu",
  expense: "Chi phí",
};

export const ROOT_TYPE_LABELS: Record<string, string> = {
  Asset: "Tài sản",
  Liability: "Nợ phải trả",
  Equity: "Vốn chủ sở hữu",
  Income: "Doanh thu",
  Expense: "Chi phí",
};

export function accountTypeLabel(accountType: string | null, rootType: string | null): string {
  if (accountType && ACCOUNT_TYPE_LABELS[accountType]) return ACCOUNT_TYPE_LABELS[accountType];
  if (rootType && ROOT_TYPE_LABELS[rootType]) return ROOT_TYPE_LABELS[rootType];
  return "—";
}

/** Tông màu badge theo root type (dùng lớp text/nền). */
export function rootTypeTone(rootType: string | null): string {
  switch (rootType) {
    case "Asset": return "border-transparent bg-primary/10 text-primary";
    case "Liability": return "border-transparent bg-warning/15 text-warning";
    case "Equity": return "border-transparent bg-locked/15 text-locked";
    case "Income": return "border-transparent bg-success/12 text-success";
    case "Expense": return "border-transparent bg-danger/12 text-danger";
    default: return "border-transparent bg-muted text-muted-foreground";
  }
}
