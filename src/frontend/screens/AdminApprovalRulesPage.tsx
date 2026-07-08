import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { ShieldCheck, Plus, Pencil, Trash2, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/apiClient";
import { useCompanyStore } from "@/stores/company";
import { formatMoney, formatMoneyInput, parseMoney } from "@/shared/format";
import { PageHeader } from "@/components/kit/PageHeader";
import { StateBlock } from "@/components/kit/StateBlock";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Skeleton } from "@/components/ui/skeleton";

/* ===========================================================================
 * Quản trị — Hạn mức duyệt chứng từ (doc 45 §7A.5, endpoints 45-48).
 * Cấu hình bậc thang duyệt theo (loại chứng từ, khoảng số tiền) → vai trò duyệt.
 * Ghi: tenant_admin. Route /quan-tri.
 * ========================================================================= */

type Rule = {
  id: string;
  voucher_type: string;
  level: number;
  min_amount: number;
  max_amount: number | null;
  required_role: string;
  sort_order: number;
};

const VOUCHER_TYPES = [
  { v: "PV", label: "Phiếu chi (PV)" },
  { v: "RV", label: "Phiếu thu (RV)" },
  { v: "JV", label: "Chứng từ NVK (JV)" },
  { v: "SI", label: "Hóa đơn bán (SI)" },
  { v: "PI", label: "Hóa đơn mua (PI)" },
];
const ROLES = [
  { v: "general_accountant", label: "Kế toán viên" },
  { v: "chief_accountant", label: "Kế toán trưởng" },
  { v: "tenant_admin", label: "Quản trị" },
];
const roleLabel = (r: string) => ROLES.find((x) => x.v === r)?.label ?? r;
const typeLabel = (t: string) => VOUCHER_TYPES.find((x) => x.v === t)?.label ?? t;

type FormState = {
  voucher_type: string;
  level: string;
  min_amount: number;
  max_amount: number | null;
  required_role: string;
  sort_order: string;
};
const emptyForm: FormState = {
  voucher_type: "PV", level: "1", min_amount: 0, max_amount: null,
  required_role: "chief_accountant", sort_order: "1",
};

export default function AdminApprovalRulesPage() {
  const qc = useQueryClient();
  const currentId = useCompanyStore((s) => s.currentId);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Rule | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [delTarget, setDelTarget] = useState<Rule | null>(null);

  const rulesQuery = useQuery({
    queryKey: ["approval-rules", currentId],
    enabled: !!currentId,
    queryFn: () => api.get<{ items: Rule[] }>("/approval-rules"),
  });
  const rules = rulesQuery.data?.items ?? [];

  function openCreate() {
    setEditing(null);
    setForm(emptyForm);
    setDialogOpen(true);
  }
  function openEdit(r: Rule) {
    setEditing(r);
    setForm({
      voucher_type: r.voucher_type, level: String(r.level), min_amount: r.min_amount,
      max_amount: r.max_amount, required_role: r.required_role, sort_order: String(r.sort_order),
    });
    setDialogOpen(true);
  }

  async function save() {
    setSaving(true);
    try {
      const payload = {
        voucher_type: form.voucher_type,
        level: Number(form.level) || 1,
        min_amount: form.min_amount,
        max_amount: form.max_amount,
        required_role: form.required_role,
        sort_order: Number(form.sort_order) || 0,
      };
      if (editing) await api.patch(`/approval-rules/${editing.id}`, payload);
      else await api.post("/approval-rules", payload);
      toast.success(editing ? "Đã cập nhật quy tắc duyệt." : "Đã thêm quy tắc duyệt.");
      setDialogOpen(false);
      void qc.invalidateQueries({ queryKey: ["approval-rules", currentId] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không lưu được quy tắc.");
    } finally {
      setSaving(false);
    }
  }

  async function doDelete() {
    if (!delTarget) return;
    try {
      await api.del(`/approval-rules/${delTarget.id}`);
      toast.success("Đã xóa quy tắc duyệt.");
      void qc.invalidateQueries({ queryKey: ["approval-rules", currentId] });
    } catch (e) {
      toast.error(e instanceof ApiError ? e.message : "Không xóa được quy tắc.");
    } finally {
      setDelTarget(null);
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quản trị — Hạn mức duyệt"
        subtitle="Bậc thang duyệt chứng từ theo loại & khoảng số tiền (doc 45 §7A.5)"
        icon={<ShieldCheck />}
        actions={<Button onClick={openCreate}><Plus className="size-4" /> Thêm quy tắc</Button>}
      />

      {rulesQuery.isError ? (
        <StateBlock state="error" errorMessage="Không tải được quy tắc duyệt." onRetry={() => void rulesQuery.refetch()} />
      ) : rulesQuery.isLoading ? (
        <div className="space-y-2">{Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-11 w-full" />)}</div>
      ) : rules.length === 0 ? (
        <StateBlock
          state="empty-new"
          emptyTitle="Chưa có quy tắc duyệt"
          emptyDescription="Thêm bậc thang duyệt để chứng từ vượt hạn mức phải được duyệt trước khi ghi sổ."
          createLabel="Thêm quy tắc"
          createIcon={<Plus />}
          onCreate={openCreate}
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <Table>
            <TableHeader>
              <TableRow className="bg-muted/40">
                <TableHead>Loại chứng từ</TableHead>
                <TableHead className="text-center">Cấp</TableHead>
                <TableHead className="text-right">Từ (≥)</TableHead>
                <TableHead className="text-right">Đến (≤)</TableHead>
                <TableHead>Vai trò duyệt</TableHead>
                <TableHead className="text-center">Thứ tự</TableHead>
                <TableHead className="w-24 text-right">Thao tác</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rules.map((r) => (
                <TableRow key={r.id}>
                  <TableCell className="font-medium">{typeLabel(r.voucher_type)}</TableCell>
                  <TableCell className="text-center tabular-nums">{r.level}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(r.min_amount)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">
                    {r.max_amount === null ? "Không giới hạn" : formatMoney(r.max_amount)}
                  </TableCell>
                  <TableCell><Badge variant="secondary">{roleLabel(r.required_role)}</Badge></TableCell>
                  <TableCell className="text-center tabular-nums">{r.sort_order}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="icon" variant="ghost" className="size-8" onClick={() => openEdit(r)}>
                        <Pencil className="size-4" />
                      </Button>
                      <Button size="icon" variant="ghost" className="size-8 text-danger" onClick={() => setDelTarget(r)}>
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {/* Dialog thêm/sửa */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Sửa quy tắc duyệt" : "Thêm quy tắc duyệt"}</DialogTitle>
          </DialogHeader>
          <div className="grid gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Loại chứng từ</Label>
                <Select value={form.voucher_type} onValueChange={(v) => setForm((f) => ({ ...f, voucher_type: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{VOUCHER_TYPES.map((t) => <SelectItem key={t.v} value={t.v}>{t.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cấp duyệt</Label>
                <Input type="number" min={1} value={form.level} onChange={(e) => setForm((f) => ({ ...f, level: e.target.value }))} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Từ số tiền (≥)</Label>
                <Input inputMode="numeric" className="text-right tabular-nums"
                  value={formatMoneyInput(form.min_amount)}
                  onChange={(e) => setForm((f) => ({ ...f, min_amount: parseMoney(e.target.value) }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Đến số tiền (≤)</Label>
                <Input inputMode="numeric" className="text-right tabular-nums"
                  placeholder="Không giới hạn"
                  value={form.max_amount === null ? "" : formatMoneyInput(form.max_amount)}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    setForm((f) => ({ ...f, max_amount: raw === "" ? null : parseMoney(raw) }));
                  }} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Vai trò duyệt</Label>
                <Select value={form.required_role} onValueChange={(v) => setForm((f) => ({ ...f, required_role: v }))}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{ROLES.map((r) => <SelectItem key={r.v} value={r.v}>{r.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Thứ tự áp dụng</Label>
                <Input type="number" min={0} value={form.sort_order} onChange={(e) => setForm((f) => ({ ...f, sort_order: e.target.value }))} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialogOpen(false)} disabled={saving}>Hủy</Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : null} Lưu
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Xác nhận xóa */}
      <AlertDialog open={!!delTarget} onOpenChange={(v) => !v && setDelTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Xóa quy tắc duyệt?</AlertDialogTitle>
            <AlertDialogDescription>
              Xóa quy tắc {delTarget ? typeLabel(delTarget.voucher_type) : ""} cấp {delTarget?.level}. Không thể hoàn tác.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Hủy</AlertDialogCancel>
            <AlertDialogAction onClick={() => void doDelete()}>Xóa</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
