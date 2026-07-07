import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Eye, EyeOff, Calculator, Loader2 } from "lucide-react";
import { api, ApiError } from "@/lib/apiClient";
import { useAuthStore, type SessionUser, type ResourcePerm } from "@/stores/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const schema = z.object({
  email: z.string().min(1, "Nhập email").email("Email không hợp lệ"),
  password: z.string().min(1, "Nhập mật khẩu"),
});
type FormValues = z.infer<typeof schema>;

type LoginResponse = { token: string; expires_at: string; user: SessionUser; perms: ResourcePerm[] };

export default function LoginPage() {
  const navigate = useNavigate();
  const setSession = useAuthStore((s) => s.setSession);
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { email: "", password: "" },
  });

  async function onSubmit(values: FormValues) {
    setErr(null);
    try {
      const res = await api.post<LoginResponse>("/auth/login", values);
      setSession(res.token, res.user, res.perms ?? []);
      navigate("/tong-quan", { replace: true });
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Đăng nhập thất bại. Vui lòng thử lại.");
    }
  }

  return (
    <div className="relative grid min-h-dvh place-items-center overflow-hidden bg-background px-4">
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-primary/10 via-background to-info/10" />
      <div className="pointer-events-none absolute -top-24 left-1/2 h-72 w-72 -translate-x-1/2 rounded-full bg-primary/15 blur-3xl" />
      <form onSubmit={handleSubmit(onSubmit)} className="relative w-full max-w-[400px] rounded-2xl border border-border bg-surface p-6 shadow-soft sm:p-8">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="mb-3 grid size-12 place-items-center rounded-xl bg-primary text-primary-foreground">
            <Calculator className="size-7" />
          </span>
          <h1 className="text-lg font-semibold">Toka Kế toán</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">Đăng nhập để tiếp tục</p>
        </div>

        {err && <div className="mb-4 rounded-lg border border-danger/30 bg-danger/10 px-3 py-2 text-sm text-danger">{err}</div>}

        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" autoComplete="username" placeholder="owner@ketoan.local" {...register("email")} />
            {errors.email && <p className="text-xs text-danger">{errors.email.message}</p>}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Mật khẩu</Label>
            <div className="relative">
              <Input id="password" type={show ? "text" : "password"} autoComplete="current-password" className="pr-10" {...register("password")} />
              <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? "Ẩn mật khẩu" : "Hiện mật khẩu"}>
                {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {errors.password && <p className="text-xs text-danger">{errors.password.message}</p>}
          </div>
          <Button type="submit" className="w-full" disabled={isSubmitting}>
            {isSubmitting ? <><Loader2 className="size-4 animate-spin" /> Đang đăng nhập…</> : "Đăng nhập"}
          </Button>
        </div>

        <p className="mt-4 text-center text-xs text-muted-foreground">Liên hệ quản trị viên để được cấp tài khoản</p>
      </form>
    </div>
  );
}
