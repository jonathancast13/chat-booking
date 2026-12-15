"use client";

import { useEffect, useRef, useState } from "react";
import { signIn } from "@/lib/auth";

/** Formulario de acceso de la dueña (Amazon Cognito, flujo SRP). */
export function LoginForm({ onSuccess }: { onSuccess: (idToken: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const errorRef = useRef<HTMLParagraphElement>(null);

  // Al fallar el envío, el foco pasa al mensaje de error (regla de formularios).
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const idToken = await signIn(email.trim(), password);
      onSuccess(idToken);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "No se pudo iniciar sesión. Inténtalo de nuevo.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={submit}
      className="mx-auto mt-10 w-full max-w-sm space-y-5 rounded-2xl border border-gold/25 bg-ink-raise p-6"
    >
      <div>
        <h1 className="font-display text-3xl text-paper">Panel privado</h1>
        <p className="mt-2 text-sm text-paper/60">
          Acceso exclusivo de la dueña.
        </p>
      </div>

      <label className="block text-sm">
        <span className="text-[0.8rem] text-paper/60">
          Correo
        </span>
        <input
          type="email"
          required
          name="email"
          autoComplete="username"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="mt-2 min-h-[44px] w-full rounded-xl border border-gold/30 bg-ink px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/40"
        />
      </label>

      <label className="block text-sm">
        <span className="text-[0.8rem] text-paper/60">
          Contraseña
        </span>
        <input
          type="password"
          required
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="mt-2 min-h-[44px] w-full rounded-xl border border-gold/30 bg-ink px-3.5 py-2.5 text-sm text-paper placeholder:text-paper/40"
        />
      </label>

      {error && (
        <p
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-sm text-red-100"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={busy}
        className="min-h-[48px] w-full touch-manipulation rounded-full bg-gold px-4 text-sm font-medium text-ink transition-colors hover:bg-gold-light disabled:cursor-not-allowed disabled:opacity-50"
      >
        {busy ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
