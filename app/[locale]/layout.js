import { notFound } from "next/navigation";
import { SUPPORTED_LANGUAGES } from "../lib/i18n/locale";
import { SITE_URL, buildLocalizedMetadata } from "../lib/siteConfig";
import { BASE_METADATA } from "../lib/baseMetadata";
import SiteDocument from "../components/site/SiteDocument";

export { viewport } from "../lib/baseMetadata";

// This is the root layout for all public pages (there is no app/layout.js), so
// the <html lang> comes straight from the URL without reading request headers
// or cookies. That keeps these pages statically rendered and CDN-cacheable;
// cached data is refreshed on demand via /api/admin/revalidate whenever the
// admin saves something, so there is no timed rebuild at all: hourly rebuilds
// of ~950 pages used 4x the Vercel plan's ISR writes (2026-11), and even daily
// ones still went over the quota (254K/200K, 2026-12). Every page needs to be
// rebuilt only after a save (revalidate API) or a new deployment.
export const revalidate = false;
import { SOCIAL_PROFILES, EMAIL } from "../lib/shared";
import { COMPANY_PROFILE } from "../lib/companyProfile";

// Plain-string titles (not { default, template }): title is a top-level
// metadata key, so a { default, template } object here would fully replace
// the root layout's title object per Next's shallow-merge rules, and
// buildLocalizedMetadata reuses the same string for openGraph.title/
// twitter.title, which only accept strings — not the {default,template}
// shape.
const HOME_COPY = {
  ka: {
    title: "GeorgiaTrips — პრემიუმ ტურები და ტრანსფერები საქართველოში",
    description:
      "ერთდღიანი ტურები, ინდივიდუალური მოგზაურობა და აეროპორტის ტრანსფერები მთელ საქართველოში — ბათუმში დაფუძნებული ადგილობრივი გუნდისგან. რეალური თარიღები, მკაფიო ფასები, გადახდა ტურის დღეს და WhatsApp მხარდაჭერა 24/7.",
  },
  en: {
    title: "GeorgiaTrips — Premium Tours, Excursions & Private Transfers in Georgia",
    description:
      "Day tours, private trips and airport transfers across Georgia with a local team based in Batumi. Real dates, clear prices, pay on the day and WhatsApp support 24/7.",
  },
  ru: {
    title: "GeorgiaTrips — Премиум экскурсии, туры и трансферы по Грузии",
    description:
      "Однодневные туры, индивидуальные поездки и трансферы из аэропорта по всей Грузии от местной команды из Батуми. Реальные даты, понятные цены, оплата в день тура и поддержка в WhatsApp 24/7.",
  },
  tr: {
    title: "GeorgiaTrips — Gürcistan'da Premium Turlar, Geziler ve Özel Transferler",
    description:
      "Batum merkezli yerel ekibimizle Gürcistan genelinde günübirlik turlar, özel seyahatler ve havalimanı transferleri. Gerçek tarihler, net fiyatlar, tur günü ödeme ve 7/24 WhatsApp desteği.",
  },
  ar: {
    title: "GeorgiaTrips — جولات سياحية فاخرة وتوصيل خاص وسائق في جورجيا",
    description:
      "جولات يومية ورحلات خاصة وتوصيل من المطار في جميع أنحاء جورجيا مع فريق محلي مقره باتومي. مواعيد حقيقية وأسعار واضحة والدفع يوم الجولة ودعم عبر واتساب على مدار الساعة.",
  },
};

export const dynamicParams = false;

export function generateStaticParams() {
  return SUPPORTED_LANGUAGES.map((locale) => ({ locale }));
}

export async function generateMetadata({ params }) {
  const { locale } = await params;
  const copy = HOME_COPY[locale] || HOME_COPY.ka;

  return {
    ...BASE_METADATA,
    ...buildLocalizedMetadata({
      path: "/",
      lang: locale,
      title: copy.title,
      description: copy.description,
      image: "/hero.webp",
    }),
  };
}

// Site-wide entities only. FAQPage markup lives on the homepage, next to the
// visible FAQ it describes (Google requires FAQ markup to match on-page Q&A).
function buildStructuredData(lang = "ka") {
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": ["TravelAgency", "Organization"],
        "@id": `${SITE_URL}/#organization`,
        name: "GeorgiaTrips",
        legalName: COMPANY_PROFILE.legalName || "GeorgiaTrips",
        ...(COMPANY_PROFILE.foundedYear ? { foundingDate: String(COMPANY_PROFILE.foundedYear) } : {}),
        ...(COMPANY_PROFILE.registrationId ? { taxID: COMPANY_PROFILE.registrationId } : {}),
        // Both spellings are used in the wild (the site's own hero reads
        // "Georgia Trips"), so Google can resolve either to this entity.
        alternateName: ["Georgia Trips", "georgiatrips.ge"],
        url: SITE_URL,
        logo: `${SITE_URL}/logo.png`,
        image: `${SITE_URL}/hero.webp`,
        description: "Batumi-based tour and transfer company: group and private day tours across Adjara and West Georgia, multi-day trips around Georgia, and private transfers from Batumi, Kutaisi and Tbilisi airports. Free booking request, payment on the day.",
        telephone: "+995504220020",
        email: EMAIL,
        priceRange: "$$",
        currenciesAccepted: "GEL, USD, EUR",
        // Bookings are requests paid on the day; there is no online payment.
        paymentAccepted: "Cash",
        // NOTE: a fabricated aggregateRating (4.9 / 128 reviews) previously lived
        // here with no real Review data behind it — a structured-data spam risk
        // per Google's guidelines. Removed. Re-add only once wired to genuine,
        // on-page-visible review data (e.g. via /api/google-reviews).
        areaServed: [
          { "@type": "Country", name: "Georgia" },
          { "@type": "AdministrativeArea", name: "Adjara" },
          { "@type": "City", name: "Batumi" },
          { "@type": "City", name: "Tbilisi" },
          { "@type": "City", name: "Kutaisi" },
        ],
        address: {
          "@type": "PostalAddress",
          // Matches the Google Business Profile listing exactly (27 Kutaisi St,
          // Batumi 6010) so both describe the same entity.
          streetAddress: "27 Kutaisi Street",
          addressLocality: "Batumi",
          addressRegion: "Adjara",
          postalCode: "6010",
          addressCountry: "GE",
        },
        hasMap: COMPANY_PROFILE.googleMapsUrl,
        sameAs: SOCIAL_PROFILES,
        // The languages the site and the team actually operate in.
        knowsLanguage: ["en", "ka", "ru", "tr", "ar"],
        contactPoint: {
          "@type": "ContactPoint",
          contactType: "customer service",
          telephone: "+995504220020",
          email: EMAIL,
          availableLanguage: ["English", "Georgian", "Russian", "Turkish", "Arabic"],
          areaServed: "GE",
        },
        openingHoursSpecification: {
          "@type": "OpeningHoursSpecification",
          dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"],
          opens: "00:00",
          closes: "23:59",
        },
      },
      {
        "@type": "WebSite",
        "@id": `${SITE_URL}/#website`,
        url: SITE_URL,
        name: "GeorgiaTrips",
        alternateName: "Georgia Trips",
        publisher: {
          "@id": `${SITE_URL}/#organization`,
        },
        creator: {
          "@type": "Person",
          "@id": "https://www.instagram.com/lominadzee10/#person",
          name: "Manuchar Lominadze",
          url: "https://www.instagram.com/lominadzee10/",
          sameAs: ["https://www.instagram.com/lominadzee10/"],
          jobTitle: "Lead Full-Stack Web Developer & UI/UX Designer",
        },
        inLanguage: SUPPORTED_LANGUAGES,
      },
      {
        "@type": "Person",
        "@id": "https://www.instagram.com/lominadzee10/#person",
        name: "Manuchar Lominadze",
        url: "https://www.instagram.com/lominadzee10/",
        sameAs: ["https://www.instagram.com/lominadzee10/"],
        jobTitle: "Lead Full-Stack Web Developer & UI/UX Designer",
        knowsAbout: ["Full-Stack Web Development", "Next.js", "React", "UI/UX Engineering", "Search Engine Optimization (SEO)"],
      },
    ],
  };
}

export default async function LocaleLayout({ children, params }) {
  const { locale } = await params;

  if (!SUPPORTED_LANGUAGES.includes(locale)) {
    notFound();
  }

  const jsonLd = buildStructuredData(locale);

  return (
    <SiteDocument lang={locale}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      {children}
    </SiteDocument>
  );
}
