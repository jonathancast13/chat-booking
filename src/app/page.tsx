import Link from "next/link";
import Image from "next/image";
import { Sparkle } from "@/components/brand/Sparkle";
import { Wordmark } from "@/components/brand/Wordmark";
import { CATALOG_FALLBACK, getCatalogImage } from "@/shared/config/catalog";
import {
  APPOINTMENT_MARGIN_MINUTES,
  CANCEL_MIN_LEAD_HOURS,
  IS_FICTITIOUS_DEV_CONFIG,
  OPENING_HOURS,
  SALON_ADDRESS,
  SALON_NAME,
  SALON_PHONE,
  SERVICES,
  type Weekday,
} from "@/shared/config/salon";

const DAY_LABELS: Record<Weekday, string> = {
  mon: "Lunes",
  tue: "Martes",
  wed: "Miércoles",
  thu: "Jueves",
  fri: "Viernes",
  sat: "Sábado",
  sun: "Domingo",
};

const DAY_ORDER: Weekday[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

function formatHours(): Array<{ day: string; hours: string }> {
  // Une días consecutivos con el mismo horario (lun–vie 10:00–19:00).
  const rows: Array<{ day: string; hours: string }> = [];
  for (const day of DAY_ORDER) {
    const h = OPENING_HOURS[day];
    const hours = h ? `${h.open}–${h.close}` : "Cerrado";
    const last = rows[rows.length - 1];
    if (last && last.hours === hours) {
      // Tramo continuo: "Lunes a Viernes" (primer y último día del tramo).
      const firstDay = last.day.split(" a ")[0];
      last.day = `${firstDay} a ${DAY_LABELS[day]}`;
    } else {
      rows.push({ day: DAY_LABELS[day], hours });
    }
  }
  return rows;
}

/** Título de sección: display + hairline. */
function SectionHeading({
  id,
  children,
}: {
  id: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline gap-4">
      <h2
        id={id}
        className="scroll-mt-8 font-display text-3xl text-paper sm:text-4xl"
      >
        {children}
      </h2>
      <span aria-hidden="true" className="h-px flex-1 bg-gold/25" />
    </div>
  );
}

export default function HomePage() {
  const baseServices = SERVICES.filter((s) => s.kind === "base");
  const addons = SERVICES.filter((s) => s.kind === "addon");

  return (
    <main id="contenido" className="flex-1">
      {IS_FICTITIOUS_DEV_CONFIG && (
        <div
          role="status"
          className="border-b border-gold/25 bg-gold/10 px-4 py-2 text-center font-mono text-[0.7rem] tracking-wide text-gold-light"
        >
          Configuración ficticia de desarrollo local — datos de ejemplo, no son
          reales.
        </div>
      )}

      <header className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 pt-7 pb-5">
        <Link
          href="/"
          aria-label="Destellos Nails — inicio"
          className="rounded-sm transition-opacity hover:opacity-80"
        >
          <Wordmark />
        </Link>
        <nav aria-label="Principal" className="text-sm">
          <Link
            href="/panel"
            className="hidden touch-manipulation rounded-full border border-gold/40 px-4 py-2.5 text-paper/80 transition-colors hover:border-gold hover:text-paper sm:inline-flex"
          >
            Panel privado
          </Link>
        </nav>
      </header>

      {/* ---------------------------------------------------------------- hero */}
      <section className="relative mx-auto grid max-w-5xl items-center gap-12 px-5 pt-4 pb-20 sm:pt-8 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14">
        <div className="relative text-center lg:text-left">
          <p className="font-serif text-xl italic text-gold-light sm:text-2xl">
            Manicura · Semipermanente · Nail art
          </p>
          <h1 className="mt-4 font-display text-[3.4rem] leading-[1.02] text-paper sm:text-7xl">
            Tus uñas, a tu hora
          </h1>
          <p className="mx-auto mt-5 max-w-xl text-pretty leading-relaxed text-paper/70 lg:mx-0">
            Habla con nuestro asistente en cualquier momento para resolver dudas
            o solicitar tu cita. Disponible 24/7: te confirmamos solo cuando la
            cita queda guardada.
          </p>
          <div className="mt-9 flex flex-col items-center gap-3 sm:flex-row sm:justify-center lg:justify-start">
            <Link
              href="/chat"
              className="min-h-[48px] w-full touch-manipulation rounded-full bg-gold px-7 py-3.5 font-medium text-ink transition-colors hover:bg-gold-light sm:w-auto"
            >
              Abrir chat de reservas
            </Link>
            <a
              href={`tel:${SALON_PHONE.replace(/\s/g, "")}`}
              className="min-h-[48px] w-full touch-manipulation rounded-full border border-paper/30 px-7 py-3.5 text-paper transition-colors hover:border-gold hover:text-gold-light sm:w-auto"
            >
              Llamar al salón
            </a>
          </div>
        </div>

        {/* Foto del hero con la forma de arco de uña de la marca. */}
        <div className="relative mx-auto w-full max-w-[340px] lg:max-w-none">
          <div className="relative aspect-[4/5] overflow-hidden rounded-t-full border border-gold/40">
            <Image
              src={CATALOG_FALLBACK.src}
              alt={CATALOG_FALLBACK.alt}
              fill
              priority
              sizes="(max-width: 1024px) 90vw, 40vw"
              className="object-cover"
            />
          </div>
          <Sparkle
            size={22}
            className="absolute -top-2 -right-3 text-gold"
          />
          <Sparkle
            size={14}
            className="absolute -bottom-1 -left-4 text-gold-light"
          />
        </div>
      </section>

      {/* ------------------------------------------------------------ servicios */}
      <section
        aria-labelledby="servicios-titulo"
        className="mx-auto max-w-5xl px-5 py-12"
      >
        <SectionHeading id="servicios-titulo">Servicios</SectionHeading>
        <ul className="mt-7 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {baseServices.map((s) => {
            const image = getCatalogImage(s.id);
            return (
              <li
                key={s.id}
                className="overflow-hidden rounded-t-full border border-gold/25 bg-ink-raise transition-colors hover:border-gold/60"
              >
                <div className="relative aspect-[4/5] w-full bg-paper/5">
                  <Image
                    src={image.src}
                    alt={image.alt}
                    fill
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                    loading="lazy"
                    className="object-cover"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-5 py-4">
                  <span className="font-serif text-lg text-paper">{s.name}</span>
                  <span className="shrink-0 font-mono text-xs whitespace-nowrap tabular-nums text-gold">
                    {s.durationMinutes} min
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {addons.length > 0 && (
          <p className="mt-4 font-mono text-xs text-paper/50">
            Complemento:{" "}
            {addons.map((a) => `${a.name} (+${a.durationMinutes} min)`).join(", ")}.
          </p>
        )}
      </section>

      {/* -------------------------------------------------------------- horario */}
      <section
        aria-labelledby="horario-titulo"
        className="mx-auto max-w-5xl px-5 py-12"
      >
        <SectionHeading id="horario-titulo">Horario</SectionHeading>
        <div className="mt-7 grid gap-8 sm:grid-cols-2">
          <table className="w-full text-sm">
            <caption className="sr-only">Horario de apertura del salón</caption>
            <thead>
              <tr className="border-b border-gold/30 text-left font-mono text-[0.7rem] tracking-[0.2em] text-gold uppercase">
                <th scope="col" className="pb-2 font-normal">
                  Día
                </th>
                <th scope="col" className="pb-2 text-right font-normal">
                  Horario
                </th>
              </tr>
            </thead>
            <tbody>
              {formatHours().map((row) => (
                <tr key={row.day} className="border-b border-white/10">
                  <td className="py-2.5 text-paper/80">{row.day}</td>
                  <td className="py-2.5 text-right whitespace-nowrap font-mono tabular-nums text-paper/60">
                    {row.hours}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="max-w-xl text-sm leading-relaxed text-paper/60">
            Entre citas dejamos {APPOINTMENT_MARGIN_MINUTES} minutos de margen.
            Cambios y cancelaciones: solicítalos con al menos{" "}
            {CANCEL_MIN_LEAD_HOURS} horas de antelación; después quedan sujetas a
            la dueña.
          </p>
        </div>
      </section>

      {/* ------------------------------------------------------------- contacto */}
      <section
        aria-labelledby="contacto-titulo"
        className="mx-auto max-w-5xl px-5 py-12"
      >
        <SectionHeading id="contacto-titulo">Contacto</SectionHeading>
        <p className="mt-6 font-serif text-2xl text-paper">{SALON_ADDRESS}</p>
        <a
          href={`tel:${SALON_PHONE.replace(/\s/g, "")}`}
          className="mt-2 inline-block font-mono text-sm text-gold transition-colors hover:text-gold-light"
        >
          {SALON_PHONE}
        </a>
      </section>

      {/* --------------------------------------------------------------- footer */}
      <footer className="border-t border-gold/20">
        <div className="mx-auto flex max-w-5xl flex-col items-center gap-4 px-5 py-9 text-center">
          <Sparkle size={16} className="text-gold" />
          <p className="font-mono text-[0.7rem] tracking-[0.2em] text-paper/50 uppercase">
            <span translate="no">{SALON_NAME}</span> — MVP de prueba. Datos de
            configuración ficticios.
          </p>
          <nav aria-label="Pie de página" className="text-xs text-paper/60">
            <Link href="/panel" className="transition-colors hover:text-gold-light">
              Panel privado
            </Link>
          </nav>
        </div>
      </footer>
    </main>
  );
}
