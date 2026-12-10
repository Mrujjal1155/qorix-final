import { useEffect, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { toast } from "sonner";
import { changeAdminPassword, normalizeTwoStepCode } from "@/lib/admin-security";

const message = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

/** Checks the typed current password on a throwaway client so the admin's own session is never replaced. */
async function verifyCurrentPassword(password: string): Promise<boolean> {
  const { data } = await supabase.auth.getUser();
  const email = data.user?.email;
  if (!email) throw new Error("Sign in again to change the password.");
  const live = supabase as unknown as { supabaseUrl: string; supabaseKey: string };
  const probe = createClient(live.supabaseUrl, live.supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false, storageKey: "qorix-admin-password-check" },
  });
  const { error } = await probe.auth.signInWithPassword({ email, password });
  if (error) return false;
  await probe.auth.signOut({ scope: "local" }).catch(() => {});
  return true;
}

function PasswordCard() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await changeAdminPassword(
        { verifyCurrent: verifyCurrentPassword, updatePassword: (password) => supabase.auth.updateUser({ password }) },
        current, next, confirmation,
      );
      setCurrent(""); setNext(""); setConfirmation("");
      toast.success("Password changed");
    } catch (err) {
      toast.error(message(err, "Could not change the password"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Change password</CardTitle>
        <CardDescription>Your current password is required. Other settings are not affected.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={submit} className="grid max-w-md gap-4">
          <div className="space-y-2">
            <Label htmlFor="sec-current">Current password</Label>
            <Input id="sec-current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sec-new">New password</Label>
            <Input id="sec-new" type="password" autoComplete="new-password" minLength={8} value={next} onChange={(e) => setNext(e.target.value)} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="sec-confirm">Repeat new password</Label>
            <Input id="sec-confirm" type="password" autoComplete="new-password" minLength={8} value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required />
          </div>
          <Button type="submit" disabled={busy} className="justify-self-start">{busy ? "Please wait…" : "Change password"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

type Setup = { factorId: string; qr: string; secret: string };

function TwoStepCard() {
  const [factorId, setFactorId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [setup, setSetup] = useState<Setup | null>(null);
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error) { toast.error(error.message); setLoaded(true); return; }
    setFactorId(data.totp.find((f) => f.status === "verified")?.id ?? null);
    setLoaded(true);
  }
  useEffect(() => { void load(); }, []);

  async function run(work: () => Promise<void>, fallback: string) {
    setBusy(true);
    try { await work(); } catch (err) { toast.error(message(err, fallback)); } finally { setBusy(false); }
  }

  const start = () => run(async () => {
    // A setup that was opened but never confirmed would block a new one.
    const { data: existing } = await supabase.auth.mfa.listFactors();
    for (const f of existing?.all ?? []) {
      if (f.factor_type === "totp" && f.status !== "verified") await supabase.auth.mfa.unenroll({ factorId: f.id });
    }
    const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: `Admin ${Date.now()}` });
    if (error) throw new Error(error.message);
    setCode("");
    setSetup({ factorId: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
  }, "Could not start 2-step setup");

  const confirm = () => run(async () => {
    const clean = normalizeTwoStepCode(code);
    if (!setup || !clean) throw new Error("Enter the 6-digit code from your authenticator app.");
    const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: setup.factorId, code: clean });
    if (error) throw new Error(error.message);
    setSetup(null); setCode("");
    await load();
    toast.success("2-step verification is on");
  }, "Could not verify the code");

  const cancel = () => run(async () => {
    if (setup) await supabase.auth.mfa.unenroll({ factorId: setup.factorId });
    setSetup(null); setCode("");
  }, "Could not cancel setup");

  const disable = () => run(async () => {
    const clean = normalizeTwoStepCode(code);
    if (!factorId || !clean) throw new Error("Enter the 6-digit code from your authenticator app.");
    const { error: verifyError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: clean });
    if (verifyError) throw new Error(verifyError.message);
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) throw new Error(error.message);
    setCode("");
    await supabase.auth.refreshSession();
    await load();
    toast.success("2-step verification is off");
  }, "Could not turn off 2-step verification");

  const codeInput = (id: string) => (
    <div className="space-y-2">
      <Label htmlFor={id}>6-digit code</Label>
      <Input id={id} inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="123456" className="max-w-40 tracking-widest" value={code} onChange={(e) => setCode(e.target.value)} />
    </div>
  );

  return (
    <Card>
      <CardHeader>
        <CardTitle>2-step verification</CardTitle>
        <CardDescription>
          {factorId
            ? "On — every admin sign-in asks for a code from your authenticator app."
            : "Off — sign-in needs only your email and password. Turning this on is optional."}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        {!loaded && <p className="text-sm text-muted-foreground">Checking…</p>}

        {loaded && !factorId && !setup && (
          <Button onClick={start} disabled={busy}>{busy ? "Please wait…" : "Turn on 2-step verification"}</Button>
        )}

        {setup && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Scan this QR code with Google Authenticator (or a similar app), then enter the 6-digit code it shows.
            </p>
            <img src={setup.qr} alt="QR code for the authenticator app" width={192} height={192} className="rounded-lg bg-white p-2" />
            <div className="space-y-1">
              <p className="text-xs text-muted-foreground">Cannot scan? Type this key into the app. Keep a copy somewhere safe — it is the only way back in if you lose your phone.</p>
              <code className="block break-all rounded-md border border-border bg-muted px-3 py-2 text-sm">{setup.secret}</code>
            </div>
            {codeInput("sec-enroll-code")}
            <div className="flex flex-wrap gap-2">
              <Button onClick={confirm} disabled={busy}>{busy ? "Please wait…" : "Verify and turn on"}</Button>
              <Button variant="outline" onClick={cancel} disabled={busy}>Cancel</Button>
            </div>
          </div>
        )}

        {loaded && factorId && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">To turn it off, enter the current code from your authenticator app.</p>
            {codeInput("sec-disable-code")}
            <Button variant="destructive" onClick={disable} disabled={busy}>{busy ? "Please wait…" : "Turn off 2-step verification"}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function AdminSecurityCard() {
  return (
    <div className="space-y-6">
      <PasswordCard />
      <TwoStepCard />
    </div>
  );
}
