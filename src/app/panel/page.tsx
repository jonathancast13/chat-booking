"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { ArrowLeft, ArrowUpRight, CalendarDays, LogOut } from "@/components/icons";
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

  if (state.phase === "checking") {
    return (
      <main id="contenido" className="access-gate">
        <h1 className="sr-only">Panel privado</h1>
        <p role="status">Comprobando sesión…</p>
      </main>
    );
  }

  if (state.phase === "unconfigured") {
    return (
      <main id="contenido" className="access-gate">
        <CalendarDays size={32} strokeWidth={1.2} />
        <h1>Configuración pendiente</h1>
        <p>
          Faltan las variables públicas de Cognito en el entorno. Copia{" "}
          <code className="rounded bg-secondary px-1 font-mono text-[0.9em]">
            .env.example
          </code>{" "}
          a{" "}
          <code className="rounded bg-secondary px-1 font-mono text-[0.9em]">
            .env.local
          </code>{" "}
          y rellena{" "}
          <code className="rounded bg-secondary px-1 font-mono text-[0.9em]">
            NEXT_PUBLIC_COGNITO_USER_POOL_ID
          </code>{" "}
          y{" "}
          <code className="rounded bg-secondary px-1 font-mono text-[0.9em]">
            NEXT_PUBLIC_COGNITO_CLIENT_ID
          </code>{" "}
          (ver{" "}
          <code className="rounded bg-secondary px-1 font-mono text-[0.9em]">
            docs/deploy.md
          </code>
          ).
        </p>
        <Link href="/" className="text-link">
          Volver al estudio <ArrowUpRight size={16} />
        </Link>
      </main>
    );
  }

  if (state.phase === "login") {
    return (
      <main id="contenido" className="access-page">
        <div className="access-intro">
          <Link href="/" aria-label="Destellos Nails — inicio">
            <Wordmark />
          </Link>
          <span className="eyebrow">Tu estudio, en orden</span>
          <h1>
            Más tiempo para
            <br />
            <em>hacer brillar.</em>
          </h1>
          <p>
            Tu agenda, tus clientas y cada pequeño detalle.
            <br />
            Todo en un mismo lugar.
          </p>
          <span className="access-credit">DESTELLOS NAILS · IMPULSADO POR NAILA</span>
        </div>

        <div className="access-form-wrap">
          <Link href="/" className="back-link">
            <ArrowLeft size={16} /> Volver al estudio
          </Link>
          <LoginForm
            onSuccess={(idToken) => setState({ phase: "ready", idToken })}
          />
        </div>
      </main>
    );
  }

  return (
    <div id="contenido" className="dashboard">
      <aside className="dashboard-sidebar">
        <Link href="/" aria-label="Destellos Nails — inicio">
          <Wordmark small />
        </Link>
        <span className="eyebrow">Mi estudio</span>
        <p className="sidebar-active">
          <CalendarDays /> Agenda y reservas
        </p>
        <div className="sidebar-bottom">
          <span className="owner-avatar" aria-hidden="true">
            D
          </span>
          <div>
            Dueña del estudio
            <small translate="no">
              Destellos Nails
            </small>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            aria-label="Cerrar sesión"
            className="ml-auto flex min-h-[44px] min-w-[44px] items-center justify-center text-dark-muted transition-colors hover:text-on-dark"
          >
            <LogOut size={17} />
          </button>
        </div>
      </aside>

      <div className="dashboard-main">
        <header className="dashboard-top">
          <span>DESTELLOS NAILS / MI AGENDA</span>
          <Link href="/" className="inline-flex min-h-[44px] items-center gap-2 hover:text-gold-dark">
            Ver el estudio <ArrowUpRight size={15} />
          </Link>
        </header>

        <Agenda idToken={state.idToken} />
      </div>
    </div>
  );
}
