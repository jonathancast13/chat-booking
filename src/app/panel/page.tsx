"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Agenda } from "@/components/panel/Agenda";
import { LoginForm } from "@/components/panel/LoginForm";
import { getCurrentIdToken, isAuthConfigured, signOut } from "@/lib/auth";

type State =
  | { phase: "checking" }
  | { phase: "login" }
  | { phase: "ready"; idToken: string }
  | { phase: "unconfigured" };

/**
 * Panel privado de la dueña: gate de autenticación con Amazon Cognito.
 * Tras iniciar sesión, muestra la agenda compartida con el chat. Toda
 * autorización real ocurre en el servidor (JWT de Cognito en API Gateway).
 */
export default function PanelPage() {
  const [state, setState] = useState<State>(() =>
    // Valores públicos del entorno: sin render impuro ni setState en efecto.
    isAuthConfigured() ? { phase: "checking" } : { phase: "unconfigured" },
  );

  useEffect(() => {
    if (state.phase !== "checking") return;
    let cancelled = false;
    void getCurrentIdToken().then((token) => {
      if (cancelled) return;
      setState(token ? { phase: "ready", idToken: token } : { phase: "login" });
    });
    return () => {
      cancelled = true;
    };
  }, [state.phase]);

  function handleSignOut() {
    signOut();
    setState({ phase: "login" });
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col px-4 py-6">
      <header className="mb-4 flex items-center justify-between">
        <Link href="/" className="text-sm text-neutral-500 hover:text-neutral-900">
          ← Volver al inicio
        </Link>
        <span className="text-sm text-neutral-400">Panel privado</span>
      </header>

      {state.phase === "checking" && (
        <p className="mt-10 text-center text-sm text-neutral-400">
          Comprobando sesión…
        </p>
      )}

      {state.phase === "unconfigured" && (
        <section className="mt-10 rounded-xl border border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          <h1 className="font-semibold">Configuración pendiente</h1>
          <p className="mt-2">
            Faltan las variables públicas de Cognito en el entorno. Copia
            <code className="mx-1 rounded bg-amber-100 px-1">.env.example</code> a
            <code className="mx-1 rounded bg-amber-100 px-1">.env.local</code> y
            rellena <code className="mx-1 rounded bg-amber-100 px-1">NEXT_PUBLIC_COGNITO_USER_POOL_ID</code>{" "}
            y <code className="mx-1 rounded bg-amber-100 px-1">NEXT_PUBLIC_COGNITO_CLIENT_ID</code> (ver{" "}
            <code className="mx-1 rounded bg-amber-100 px-1">docs/deploy.md</code>).
          </p>
        </section>
      )}

      {state.phase === "login" && <LoginForm onSuccess={(idToken) => setState({ phase: "ready", idToken })} />}

      {state.phase === "ready" && (
        <Agenda idToken={state.idToken} onSignOut={handleSignOut} />
      )}
    </main>
  );
}
