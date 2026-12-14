import Link from "next/link";
import Image from "next/image";
import { getCatalogImage } from "@/shared/config/catalog";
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
      last.day = `${last.day} a ${DAY_LABELS[day]}`;
    } else {
      rows.push({ day: DAY_LABELS[day], hours });
    }
  }
  return rows;
}

export default function HomePage() {
  const baseServices = SERVICES.filter((s) => s.kind === "base");
  const addons = SERVICES.filter((s) => s.kind === "addon");

  return (
    <main className="flex-1">
      {IS_FICTITIOUS_DEV_CONFIG && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-center text-xs px-4 py-2">
          Configuración ficticia de desarrollo local — datos de ejemplo, no son
          reales.
        </div>
      )}

      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-6">
        <span className="text-lg font-semibold tracking-tight">{SALON_NAME}</span>
        <nav className="flex items-center gap-4 text-sm">
          <Link href="/chat" className="rounded-full bg-neutral-900 px-4 py-2 text-white">
            Reservar cita
          </Link>
          <Link href="/panel" className="text-neutral-600 hover:text-neutral-900">
            Panel privado
          </Link>
        </nav>
      </header>

      <section className="mx-auto max-w-5xl px-4 py-12 text-center">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">
          Tus uñas, a tu hora
        </h1>
        <p className="mx-auto mt-4 max-w-2xl text-neutral-600">
          Habla con nuestro asistente en cualquier momento para resolver dudas o
          solicitar tu cita. Disponible 24/7: te confirmamos solo cuando la cita
          queda guardada.
        </p>
        <div className="mt-8 flex justify-center gap-4">
          <Link
            href="/chat"
            className="rounded-full bg-neutral-900 px-6 py-3 text-white hover:bg-neutral-700"
          >
            Abrir chat de reservas
          </Link>
          <a
            href={`tel:${SALON_PHONE.replace(/\s/g, "")}`}
            className="rounded-full border border-neutral-300 px-6 py-3 hover:bg-neutral-100"
          >
            Llamar al salón
          </a>
        </div>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10">
        <h2 className="text-xl font-semibold">Servicios</h2>
        <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {baseServices.map((s) => {
            const image = getCatalogImage(s.id);
            return (
              <li
                key={s.id}
                className="overflow-hidden rounded-lg border border-neutral-200 bg-white"
              >
                <div className="relative aspect-[4/3] w-full bg-neutral-100">
                  <Image
                    src={image.src}
                    alt={image.alt}
                    fill
                    sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw"
                    className="object-cover"
                  />
                </div>
                <div className="flex items-center justify-between px-4 py-3">
                  <span>{s.name}</span>
                  <span className="text-sm text-neutral-500">{s.durationMinutes} min</span>
                </div>
              </li>
            );
          })}
        </ul>
        {addons.length > 0 && (
          <p className="mt-3 text-sm text-neutral-500">
            Complemento:{" "}
            {addons.map((a) => `${a.name} (+${a.durationMinutes} min)`).join(", ")}.
          </p>
        )}
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10">
        <h2 className="text-xl font-semibold">Horario</h2>
        <table className="mt-4 w-full max-w-md text-sm">
          <tbody>
            {formatHours().map((row) => (
              <tr key={row.day} className="border-b border-neutral-200">
                <td className="py-2">{row.day}</td>
                <td className="py-2 text-right text-neutral-600">{row.hours}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 max-w-2xl text-sm text-neutral-600">
          Entre citas dejamos {APPOINTMENT_MARGIN_MINUTES} minutos de margen. Cambios y cancelaciones:
          solicítalos con al menos {CANCEL_MIN_LEAD_HOURS} horas de antelación;
          después quedan sujetas a la dueña.
        </p>
      </section>

      <section className="mx-auto max-w-5xl px-4 py-10">
        <h2 className="text-xl font-semibold">Contacto</h2>
        <p className="mt-3 text-sm text-neutral-600">
          {SALON_ADDRESS} · {SALON_PHONE}
        </p>
      </section>

      <footer className="border-t border-neutral-200 py-6 text-center text-xs text-neutral-400">
        {SALON_NAME} — MVP de prueba. Datos de configuración ficticios.
      </footer>
    </main>
  );
}
