"use client";

import Link from "next/link";
import { useState } from "react";
import { Wordmark } from "@/components/brand/Wordmark";
import { ArrowUpRight, Close, Menu } from "@/components/icons";

/**
 * Cabecera del sitio: marca, navegación por anclas y CTA de reserva.
 * El menú móvil se despliega sobre la página (sin librerías externas).
 */
export function SiteHeader() {
  const [menuOpen, setMenuOpen] = useState(false);

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <header className="site-header">
      <Link href="/" aria-label="Destellos Nails — inicio">
        <Wordmark />
      </Link>

      <nav
        aria-label="Navegación principal"
        className={menuOpen ? "main-nav nav-open" : "main-nav"}
      >
        <a href="#servicios" onClick={closeMenu}>
          Servicios
        </a>
        <a href="#experiencia" onClick={closeMenu}>
          La experiencia
        </a>
        <a href="#visitanos" onClick={closeMenu}>
          Visítanos
        </a>
      </nav>

      <div className="header-actions">
        <Link href="/chat" className="btn btn-outline header-book">
          Reservar cita <ArrowUpRight size={16} />
        </Link>
        <button
          type="button"
          className="menu-button"
          aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <Close /> : <Menu />}
        </button>
      </div>
    </header>
  );
}
