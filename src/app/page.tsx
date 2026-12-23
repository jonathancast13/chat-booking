import Image from "next/image";
import Link from "next/link";
import { NailArc } from "@/components/brand/NailArc";
import { Sparkle } from "@/components/brand/Sparkle";
import { Wordmark } from "@/components/brand/Wordmark";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Clock,
  Heart,
  MapPin,
  MessageCircle,
  Phone,
  ShieldCheck,
} from "@/components/icons";
import { SiteHeader } from "@/components/landing/SiteHeader";
import { getCatalogImage } from "@/shared/config/catalog";
import {
  APPOINTMENT_MARGIN_MINUTES,
  CANCEL_MIN_LEAD_HOURS,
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
  // Une días consecutivos con el mismo horario (lun a vie 10:00–19:00).
  const rows: Array<{ day: string; hours: string }> = [];
  for (const day of DAY_ORDER) {
    const h = OPENING_HOURS[day];
    const hours = h ? `${h.open}–${h.close}` : "Cerrado";
    const last = rows[rows.length - 1];
    if (last && last.hours === hours) {
      const firstDay = last.day.split(" a ")[0];
      last.day = `${firstDay} a ${DAY_LABELS[day].toLowerCase()}`;
    } else {
      rows.push({ day: DAY_LABELS[day], hours });
    }
  }
  return rows;
}

/** Dirección en dos líneas (calle y ciudad) desde `SALON_ADDRESS`. */
function addressLines(): { street: string; city: string } {
  const [street = SALON_ADDRESS, city = ""] = SALON_ADDRESS.split(", ");
  return { street, city };
}

/**
 * Landing pública: hero, catálogo de servicios, experiencia, banner de
 * reserva y visita. Todo el contenido visible sale de `src/shared/config`
 * (config ficticia de piloto, marcada en código) y del catálogo de fotos
 * reales en `public/images/catalog/`. Los CTA llevan al chat de reservas.
 */
export default function HomePage() {
  const baseServices = SERVICES.filter((s) => s.kind === "base");
  const addon = SERVICES.find((s) => s.kind === "addon");
  const hero = getCatalogImage("manicura-basica");
  const care = getCatalogImage("retirada-esmalte-semipermanente");
  const address = addressLines();
  const city = address.city || "Madrid";

  return (
    <>
      <SiteHeader />

      <main id="contenido">
        {/* El flag IS_FICTITIOUS_DEV_CONFIG sigue en `true` en
            src/shared/config/salon.ts (la config es ficticia); solo se
            decidió no anunciarlo en pantalla en la landing pública. */}

        {/* ---------------------------------------------------------------- hero */}
        <section className="hero">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="short-line" aria-hidden="true" /> Belleza en cada
              detalle
            </span>
            <h1>
              Atención que
              <br />
              se siente.
              <br />
              <em>
                Detalles que
                <br />
                se notan.
              </em>
            </h1>
            <p>
              Mucho más que una manicura. Un momento para ti, donde el cuidado
              y la belleza se encuentran.
            </p>
            <Link href="/chat" className="btn btn-gold">
              Reservar mi momento <ArrowUpRight size={18} />
            </Link>
            <div className="hero-note">
              <span className="small-star" aria-hidden="true">
                ✧
              </span>
              Tus manos, nuestra inspiración.
            </div>
          </div>

          <div className="hero-photo">
            <Image
              src={hero.src}
              alt={hero.alt}
              fill
              loading="eager"
              fetchPriority="high"
              sizes="(max-width: 640px) 92vw, (max-width: 900px) 88vw, 46vw"
              className="object-cover"
            />
            <div className="photo-caption">
              <span>EL ARTE DE CUIDARTE</span>
              <Sparkle size={20} />
            </div>
            <div className="image-index">01 — DESTELLOS</div>
          </div>

          <p className="hero-vertical" aria-hidden="true">
            Un espacio para ti. Un estilo muy tuyo.
          </p>
        </section>

        {/* ---------------------------------------------------------- valores */}
        <div className="values-strip">
          <span>
            <ShieldCheck /> Cuidado profesional
          </span>
          <span>
            <Heart /> Atención personalizada
          </span>
          <span>
            <Sparkle size={19} /> Detalles que enamoran
          </span>
          <span>
            <Clock /> Tu tiempo importa
          </span>
        </div>

        {/* --------------------------------------------------------- servicios */}
        <section
          id="servicios"
          aria-labelledby="servicios-titulo"
          className="services-section section-wrap"
        >
          <div className="section-heading">
            <div>
              <span className="eyebrow">Nuestros servicios</span>
              <h2 id="servicios-titulo">
                Pequeños rituales.
                <br />
                <em>Grandes destellos.</em>
              </h2>
            </div>
            <p>
              Encuentra el cuidado que tus manos merecen.
              <br />
              Nosotras nos encargamos de cada detalle.
            </p>
          </div>

          <div className="service-catalog">
            {baseServices.map((service, index) => (
              <Link
                key={service.id}
                href="/chat"
                className="service-row"
                aria-label={`${service.name}, ${service.durationMinutes} minutos — reservar en el chat`}
              >
                <span className="service-number">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div>
                  <h3>{service.name}</h3>
                  <p>{service.description}</p>
                </div>
                <span className="service-duration">
                  <Clock size={13} /> {service.durationMinutes} min
                </span>
                <ArrowUpRight size={22} strokeWidth={1.2} className="service-arrow" />
              </Link>
            ))}
          </div>

          {addon && (
            <div className="art-note">
              <Sparkle size={18} />
              <p>
                Un toque muy tuyo. <strong>Añade {addon.name.toLowerCase()}</strong> a
                tu servicio.
              </p>
              <span>+{addon.durationMinutes} min</span>
            </div>
          )}
        </section>

        {/* -------------------------------------------------------- experiencia */}
        <section
          id="experiencia"
          aria-labelledby="experiencia-titulo"
          className="experience-section section-wrap"
        >
          <div className="experience-image">
            <Image
              src={care.src}
              alt={care.alt}
              fill
              loading="lazy"
              sizes="(max-width: 640px) 92vw, (max-width: 900px) 44vw, 40vw"
              className="object-cover"
            />
            <span className="image-label">Hecho con calma. Hecho con cariño.</span>
          </div>

          <div className="experience-copy">
            <span className="eyebrow">La experiencia Destellos</span>
            <h2 id="experiencia-titulo">
              No solo cuidamos
              <br />
              tus uñas.
              <br />
              <em>Cuidamos de ti.</em>
            </h2>
            <p>
              Creemos en la belleza que empieza por sentirse bien. Por eso, cada
              visita es una pausa: un espacio tranquilo, manos expertas y toda
              nuestra atención.
            </p>
            <ul>
              <li>
                <Check /> Escuchamos tu estilo y lo hacemos nuestro.
              </li>
              <li>
                <Check /> Técnica profesional y cuidado en cada paso.
              </li>
              <li>
                <Check /> Sin prisas. Con el tiempo que mereces.
              </li>
            </ul>
            <Link href="/chat" className="text-link">
              Descubre tu próximo momento <ArrowUpRight size={18} />
            </Link>
          </div>
        </section>

        {/* ------------------------------------------------------------- banner */}
        <section className="reservation-banner">
          <NailArc className="banner-watermark" />
          <span className="eyebrow">Tu próxima pausa empieza aquí</span>
          <h2>
            Haz espacio para <em>ti.</em>
          </h2>
          <p>Elige tu servicio. Encuentra tu horario. Déjate cuidar.</p>
          <Link href="/chat" className="btn btn-gold">
            Reservar cita con Naila <ArrowRight size={17} />
          </Link>
          <small>
            <MessageCircle size={13} /> Reserva aquí mismo, con nuestro asistente.
          </small>
        </section>

        {/* -------------------------------------------------------------- visita */}
        <section id="visitanos" className="visit-section section-wrap">
          <div>
            <span className="eyebrow">Te esperamos</span>
            <h2>
              Tu rincón de belleza,
              <br />
              <em>en {city}.</em>
            </h2>
          </div>

          <div className="visit-detail">
            <MapPin size={20} />
            <h3>Encuéntranos</h3>
            <p>
              {address.street}
              <br />
              {address.city}
            </p>
            <a href={`tel:${SALON_PHONE.replace(/\s/g, "")}`}>
              <Phone size={14} /> {SALON_PHONE}
            </a>
          </div>

          <div className="visit-detail">
            <Clock size={20} />
            <h3>Con tiempo para ti</h3>
            {formatHours().map((row) => (
              <p key={row.day}>
                {row.day} <span>{row.hours}</span>
              </p>
            ))}
            <small>
              {APPOINTMENT_MARGIN_MINUTES} minutos de cuidado entre citas.
            </small>
          </div>
        </section>
      </main>

      {/* ------------------------------------------------------------------ pie */}
      <footer className="site-footer">
        <div className="footer-top">
          <Link href="/" aria-label="Destellos Nails — inicio">
            <Wordmark />
          </Link>
          <p>La belleza está en los detalles.</p>
          <Link href="/panel" className="footer-link">
            Acceso privado <ArrowUpRight size={14} />
          </Link>
        </div>
        <div className="footer-bottom">
          <span>
            © 2026{" "}
            <span translate="no">{SALON_NAME}</span> · Todos los detalles
            importan.
          </span>
          <span>Reservas con Naila, tu asistente.</span>
        </div>
        <p className="policy-note">
          Cambios y cancelaciones con {CANCEL_MIN_LEAD_HOURS} horas de
          antelación. Fuera de ese plazo, requieren revisión de la dueña.
        </p>
      </footer>

      <Link href="/chat" className="chat-launcher">
        <Sparkle size={20} />
        <span>¿Tu próxima cita?</span>
        <span className="launcher-dot" aria-hidden="true" />
      </Link>
    </>
  );
}
