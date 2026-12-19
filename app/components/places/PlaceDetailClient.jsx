"use client";

import React, { useMemo, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import Navbar from "../Navbar";
import Footer from "../Footer";
import { formatRegionName } from "../../lib/placesMeta";
import { useLanguage } from "../../lib/i18n/LanguageContext";
import { asLocalizedText } from "../../lib/toursShared";
import { getLocalizedHref } from "../../lib/siteConfig";
import { placePath, tourPath } from "../../lib/slugs";
import "../../[locale]/places/places.css";

function SmallPlaceCard({ place, lang }) {
  return (
    <Link href={getLocalizedHref(placePath(place), lang)} className="place-mini-card" prefetch={false}>
      <div className="place-mini-media">
        <Image src={place.img} alt={asLocalizedText(place.title, lang)} fill sizes="180px" style={{ objectFit: "cover" }} />
      </div>
      <div>
        <span>{formatRegionName(asLocalizedText(place.region, lang), lang)}</span>
        <h3>{asLocalizedText(place.title, lang)}</h3>
      </div>
    </Link>
  );
}

export default function PlaceDetailClient({ initialPlace = null, initialAllPlaces = [], initialTours = [] }) {
  const { t, lang } = useLanguage();
  const [place] = useState(initialPlace);
  const [all] = useState(initialAllPlaces);

  // Tours whose itinerary really stops here: a route from "what is this place"
  // to "how do I get there with you", and a crawl path between the two page types.
  const toursHere = useMemo(
    () =>
      place
        ? (initialTours || [])
            .filter((tour) => (tour.itinerary || []).some((stop) => stop?.placeId === place.id))
            .slice(0, 3)
        : [],
    [initialTours, place]
  );

  const similar = useMemo(() => place ? all.filter((item) => item.id !== place.id && item.region === place.region).slice(0, 3) : [], [all, place]);
  const popular = useMemo(() => place ? all.filter((item) => item.id !== place.id && item.isPopular).slice(0, 3) : [], [all, place]);

  if (!place) {
    return (
      <div className="places-page">
        <Navbar active="places" />
        <main className="place-detail-state">
          <h1>{t("placeDetail.notFoundTitle")}</h1>
          <Link href={getLocalizedHref("/places", lang)}>{t("placeDetail.notFoundBtn")}</Link>
        </main>
        <Footer />
      </div>
    );
  }

  return (
    <div className="places-page">
      <Navbar active="places" />
      <main>
        <section className="place-detail-hero">
          <Image src={place.img} alt={asLocalizedText(place.title, lang)} fill priority sizes="100vw" style={{ objectFit: "cover" }} />
          <div className="place-detail-overlay" />
          <div className="container place-detail-hero-content">
            <Link href={getLocalizedHref("/places", lang)} className="place-back-link">{t("placeDetail.backAll")}</Link>
            <span className="places-kicker">{formatRegionName(asLocalizedText(place.region, lang), lang)}</span>
            <h1>{asLocalizedText(place.title, lang)}</h1>
          </div>
        </section>

        <section className="place-detail-body">
          <div className="container place-detail-layout">
            <article className="place-detail-main">
              <div className="place-detail-copy">
                <span className="places-kicker">{t("placeDetail.aboutTitle")}</span>
                <h2>{t("placeDetail.aboutSubtitle")}</h2>
                <p style={{ whiteSpace: "pre-line", lineHeight: 1.75 }}>
                  {asLocalizedText(place.desc, lang)}
                </p>
              </div>
              {place.gallery?.length > 0 && (
                <div className="place-gallery">
                  {place.gallery.map((image, index) => (
                    <Image
                      key={`${image}-${index}`}
                      src={image}
                      alt={`${asLocalizedText(place.title, lang)} ${index + 1}`}
                      width={900}
                      height={600}
                      sizes={place.gallery.length === 1 ? "(max-width: 1100px) 100vw, 880px" : "(max-width: 640px) 100vw, (max-width: 1100px) 50vw, 440px"}
                    />
                  ))}
                </div>
              )}
            </article>
            <aside className="place-detail-aside">
              <div className="place-fact">
                <span>{t("placeDetail.regionLabel")}</span>
                <strong>{formatRegionName(asLocalizedText(place.region, lang), lang)}</strong>
              </div>
              <div className="place-fact">
                <span>{t("placeDetail.statusLabel")}</span>
                <strong>{place.isPopular ? t("placeDetail.popularPlace") : t("placeDetail.discoverPlace")}</strong>
              </div>
              <Link href={getLocalizedHref("/places", lang)} className="place-aside-action">{t("placeDetail.viewMore")}</Link>
            </aside>
          </div>
        </section>

        {toursHere.length > 0 && (
          <section className="place-related">
            <div className="container">
              <div className="place-related-head">
                <div>
                  <span className="places-kicker">{t("placeDetail.toursHereKicker")}</span>
                  <h2>{t("placeDetail.toursHereTitle")}</h2>
                </div>
                <Link href={getLocalizedHref("/tours", lang)}>{t("placeDetail.viewAll")}</Link>
              </div>
              <div className="place-mini-grid">
                {toursHere.map((tour) => (
                  <Link
                    key={tour.id}
                    href={getLocalizedHref(tourPath(tour), lang)}
                    className="place-mini-card"
                    prefetch={false}
                  >
                    <div className="place-mini-media">
                      <Image
                        src={tour.img || "/hero.webp"}
                        alt={asLocalizedText(tour.title, lang)}
                        fill
                        sizes="180px"
                        style={{ objectFit: "cover" }}
                      />
                    </div>
                    <div>
                      <span>{asLocalizedText(tour.duration, lang)}</span>
                      <h3>{asLocalizedText(tour.title, lang)}</h3>
                    </div>
                  </Link>
                ))}
              </div>
            </div>
          </section>
        )}

        {similar.length > 0 && (
          <section className="place-related">
            <div className="container">
              <div className="place-related-head">
                <div>
                  <span className="places-kicker">{t("placeDetail.sameRegionKicker")}</span>
                  <h2>{t("placeDetail.similarTitle")}</h2>
                </div>
                <Link href={getLocalizedHref(`/places?region=${encodeURIComponent(place.region)}`, lang)}>{t("placeDetail.viewAll")}</Link>
              </div>
              <div className="place-mini-grid">
                {similar.map((item) => <SmallPlaceCard key={item.id} place={item} lang={lang} />)}
              </div>
            </div>
          </section>
        )}

        {popular.length > 0 && (
          <section className="place-related place-related-muted">
            <div className="container">
              <div className="place-related-head">
                <div>
                  <span className="places-kicker">{t("placeDetail.featuredKicker")}</span>
                  <h2>{t("placeDetail.mostPopularTitle")}</h2>
                </div>
              </div>
              <div className="place-mini-grid">
                {popular.map((item) => <SmallPlaceCard key={item.id} place={item} lang={lang} />)}
              </div>
            </div>
          </section>
        )}
      </main>
      <Footer />
    </div>
  );
}
