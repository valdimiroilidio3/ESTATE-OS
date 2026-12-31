"use client";

import Link from "next/link";
import { useState } from "react";

type Mode = "login" | "signup";

export function AuthForm({ mode, demoEntry = false }: { mode: Mode; demoEntry?: boolean }) {
  const [pending, setPending] = useState(false);
  const [demoPending, setDemoPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [values, setValues] = useState({
    fullName: "",
    orgName: "",
    email: "",
    password: "",
    acceptTerms: false,
  });

  const set = (key: keyof typeof values, value: string | boolean) =>
    setValues((prev) => ({ ...prev, [key]: value }));

  async function onDemoEntry() {
    setError(null);
    setDemoPending(true);
    try {
      const res = await fetch("/api/auth/demo-entry", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: "{}",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.error ?? "A entrada de demonstração não está disponível.");
        return;
      }
      window.location.assign(data.redirect ?? "/app");
      return;
    } catch {
      setError("Erro de rede. Verifique a ligação e tente novamente.");
    } finally {
      setDemoPending(false);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});
    setPending(true);
    try {
      const endpoint = mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const body =
        mode === "login"
          ? { email: values.email, password: values.password }
          : {
              fullName: values.fullName,
              orgName: values.orgName,
              email: values.email,
              password: values.password,
              acceptTerms: values.acceptTerms,
            };
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        if (data.details?.fieldErrors) setFieldErrors(data.details.fieldErrors);
        if (data.details?.formErrors?.length) setError(data.details.formErrors[0]);
        else setError(data.error ?? "Não foi possível continuar.");
        return;
      }
      // Full navigation, not a soft router transition: the cookie was just set
      // by this response, and a hard load guarantees the browser sends it on
      // the /app request instead of serving a cached pre-login route.
      window.location.assign(data.redirect ?? "/app");
      return;
    } catch {
      setError("Erro de rede. Verifique a ligação e tente novamente.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="mt-8 space-y-5">
      {mode === "login" && demoEntry ? (
        <div>
          <button
            type="button"
            onClick={onDemoEntry}
            disabled={demoPending}
            className="btn btn-md btn-outline w-full"
          >
            {demoPending ? "A entrar…" : "Entrar com um clique — demonstração"}
          </button>
          <p className="mt-2 text-center text-[11px] leading-relaxed text-graphite-dim">
            Organização de demonstração pré-carregada, para explorar o produto sem criar conta nem
            palavra-passe. Só existe nesta pré-visualização.
          </p>
          <div className="mt-5 flex items-center gap-3 text-[10px] uppercase tracking-[0.18em] text-graphite-dim">
            <span className="h-px flex-1 bg-obsidian/10" />
            ou com a sua conta
            <span className="h-px flex-1 bg-obsidian/10" />
          </div>
        </div>
      ) : null}
      {mode === "signup" ? (
        <>
          <div>
            <label className="field-label" htmlFor="fullName">Nome completo</label>
            <input
              id="fullName"
              className="input"
              value={values.fullName}
              onChange={(e) => set("fullName", e.target.value)}
              autoComplete="name"
              required
            />
            {fieldErrors.fullName ? <p className="field-hint text-red-800">{fieldErrors.fullName}</p> : null}
          </div>
          <div>
            <label className="field-label" htmlFor="orgName">Nome da organização</label>
            <input
              id="orgName"
              className="input"
              value={values.orgName}
              onChange={(e) => set("orgName", e.target.value)}
              autoComplete="organization"
              required
            />
            {fieldErrors.orgName ? <p className="field-hint text-red-800">{fieldErrors.orgName}</p> : null}
          </div>
        </>
      ) : null}

      <div>
        <label className="field-label" htmlFor="email">Email</label>
        <input
          id="email"
          type="email"
          className="input"
          value={values.email}
          onChange={(e) => set("email", e.target.value)}
          autoComplete="email"
          required
        />
        {fieldErrors.email ? <p className="field-hint text-red-800">{fieldErrors.email}</p> : null}
      </div>

      <div>
        <div className="flex items-baseline justify-between">
          <label className="field-label" htmlFor="password">Palavra-passe</label>
          {mode === "login" ? (
            <span className="text-[10.5px] text-graphite-dim">Mínimo 10 caracteres</span>
          ) : null}
        </div>
        <input
          id="password"
          type="password"
          className="input"
          value={values.password}
          onChange={(e) => set("password", e.target.value)}
          autoComplete={mode === "login" ? "current-password" : "new-password"}
          minLength={10}
          required
        />
        {fieldErrors.password ? <p className="field-hint text-red-800">{fieldErrors.password}</p> : null}
      </div>

      {mode === "signup" ? (
        <label className="flex cursor-pointer items-start gap-3 text-[11.5px] leading-relaxed text-graphite">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 accent-obsidian"
            checked={values.acceptTerms}
            onChange={(e) => set("acceptTerms", e.target.checked)}
            required
          />
          <span>
            Aceito os{" "}
            <Link href="/legal/termos" className="underline decoration-obsidian/30 underline-offset-2">termos</Link> e a{" "}
            <Link href="/legal/privacidade" className="underline decoration-obsidian/30 underline-offset-2">
              política de privacidade
            </Link>
            . Os dados que introduzir são tratados para gestão da conta e dos imóveis da organização.
          </span>
        </label>
      ) : null}

      {error ? (
        <p role="alert" className="border-l-2 border-red-800 bg-red-900/[0.04] px-3 py-2 text-[12px] text-red-900">
          {error}
        </p>
      ) : null}

      <button type="submit" className="btn btn-md btn-primary w-full" disabled={pending}>
        {pending ? "A processar…" : mode === "login" ? "Entrar no workspace" : "Criar organização"}
      </button>

      {mode === "login" ? (
        <>
          <p className="text-center text-[11.5px] text-graphite-dim">
            Ainda não tem conta?{" "}
            <Link href="/signup" className="text-obsidian underline decoration-obsidian/30 underline-offset-2">
              Criar organização
            </Link>
          </p>
          <p className="text-center text-[10.5px] leading-relaxed text-graphite-dim/80">
            O acesso é individual. Se perdeu a palavra-passe, o administrador da sua organização pode emitir um novo
            acesso.
          </p>
        </>
      ) : (
        <p className="text-center text-[11.5px] text-graphite-dim">
          Já tem conta?{" "}
          <Link href="/login" className="text-obsidian underline decoration-obsidian/30 underline-offset-2">
            Entrar
          </Link>
        </p>
      )}
    </form>
  );
}
