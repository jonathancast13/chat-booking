"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowRight, Lock } from "@/components/icons";
import { signIn } from "@/lib/auth";

/**
 * Formulario de acceso de la dueña (Amazon Cognito, flujo SRP).
 * Capa visual del diseño «Más tiempo para hacer brillar»; la autenticación
 * real la valida el servidor (JWT en API Gateway).
 */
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
    <form onSubmit={submit} className="access-form">
      <Lock size={26} strokeWidth={1.2} />
      <h2>Bienvenida a tu estudio</h2>
      <p>Acceso de la dueña</p>

      <label className="block">
        <span className="field-label">Correo electrónico</span>
        <input
          type="email"
          required
          name="email"
          autoComplete="username"
          spellCheck={false}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          className="field"
        />
      </label>

      <label className="block">
        <span className="field-label">Contraseña</span>
        <input
          type="password"
          required
          name="password"
          autoComplete="current-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className="field"
        />
      </label>

      {error && (
        <p
          ref={errorRef}
          tabIndex={-1}
          role="alert"
          className="notice notice-error"
        >
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className="btn btn-gold">
        {busy ? "Entrando…" : "Entrar"} <ArrowRight size={16} />
      </button>
    </form>
  );
}
