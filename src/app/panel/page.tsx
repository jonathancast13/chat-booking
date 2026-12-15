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
    <main
      id="contenido"
      className="mx-auto flex min-h-screen w-full max-w-3xl flex-col px-4 py-6"
    >
      <header className="mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-gold/20 pb-4">
        <Link
          href="/"
          className="touch-manipulation text-sm text-paper/60 transition-colors hover:text-paper"
        >
          ← Volver al inicio
        </Link>
        <span className="font-serif text-sm italic text-gold-light">
          Panel privado
        </span>
      </header>

      {state.phase === "checking" && (
        <>
          <h1 className="sr-only">Panel privado</h1>
          <p
            role="status"
            className="mt-16 text-center font-mono text-sm text-paper/50"
          >
            Comprobando sesión…
          </p>
        </>
      )}

      {state.phase === "unconfigured" && (
        <section className="mt-10 rounded-2xl border border-amber-400/40 bg-amber-500/10 p-6 text-sm text-amber-100">
          <h1 className="font-display text-3xl text-paper">
            Configuración pendiente
          </h1>
          <p className="mt-3 leading-relaxed">
            Faltan las variables públicas de Cognito en el entorno. Copia
            <code className="mx-1 rounded bg-white/10 px-1 font-mono text-[0.85em]">.env.example</code> a
            <code className="mx-1 rounded bg-white/10 px-1 font-mono text-[0.85em]">.env.local</code> y
            rellena <code className="mx-1 rounded bg-white/10 px-1 font-mono text-[0.85em]">NEXT_PUBLIC_COGNITO_USER_POOL_ID</code>{" "}
            y <code className="mx-1 rounded bg-white/10 px-1 font-mono text-[0.85em]">NEXT_PUBLIC_COGNITO_CLIENT_ID</code> (ver{" "}
            <code className="mx-1 rounded bg-white/10 px-1 font-mono text-[0.85em]">docs/deploy.md</code>).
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
