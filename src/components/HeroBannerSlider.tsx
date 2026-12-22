'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Image from 'next/image';
import { ChevronLeft, ChevronRight, Globe, Sparkles } from 'lucide-react';
import { buildCloudinaryBannerUrl, isSafeBannerButtonLink } from '../lib/bannerLogic';
import type { HomepageBanner, Lang, ShopSettings } from '../types/store';

interface HeroBannerSliderProps {
  banners: HomepageBanner[];
  settings: ShopSettings;
  lang: Lang;
  heroCopy: {
    eyebrow: string;
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
  };
  onToggleLang: () => void;
  onOpenAdvisor: () => void;
  onNavigateLink: (href: string) => void;
}

function isExternalHttpsHref(href: string): boolean {
  return /^https:\/\//i.test(href.trim());
}

export const HeroBannerSlider: React.FC<HeroBannerSliderProps> = ({
  banners,
  settings,
  lang,
  heroCopy,
  onToggleLang,
  onOpenAdvisor,
  onNavigateLink,
}) => {
  const activeBanners = useMemo(
    () =>
      [...(banners || [])]
        .filter((b) => b.isActive && Boolean(b.imageUrl?.trim()))
        .sort((a, b) => a.order - b.order)
        .slice(0, 5),
    [banners]
  );

  const [activeIndex, setActiveIndex] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [touchPaused, setTouchPaused] = useState(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false);
  const touchStartXRef = useRef<number | null>(null);
  const touchResumeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    setActiveIndex((prev) => (activeBanners.length === 0 ? 0 : prev % activeBanners.length));
  }, [activeBanners.length]);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setPrefersReducedMotion(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  useEffect(() => {
    return () => {
      if (touchResumeTimerRef.current !== null) {
        window.clearTimeout(touchResumeTimerRef.current);
      }
    };
  }, []);

  const isPaused = hoverPaused || touchPaused || prefersReducedMotion;

  useEffect(() => {
    if (activeBanners.length <= 1 || isPaused) return;
    const timer = window.setInterval(() => {
      setActiveIndex((prev) => (prev + 1) % activeBanners.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, [activeBanners.length, isPaused]);

  function handleLinkClick(e: React.MouseEvent, href?: string) {
    if (!href || !href.trim()) return;
    const trimmed = href.trim();
    if (!isSafeBannerButtonLink(trimmed)) {
      e.preventDefault();
      return;
    }
    if (!isExternalHttpsHref(trimmed)) {
      e.preventDefault();
      onNavigateLink(trimmed);
    }
  }

  function handlePrev() {
    if (activeBanners.length <= 1) return;
    setActiveIndex((prev) => (prev - 1 + activeBanners.length) % activeBanners.length);
  }

  function handleNext() {
    if (activeBanners.length <= 1) return;
    setActiveIndex((prev) => (prev + 1) % activeBanners.length);
  }

  function handleTouchStart(e: React.TouchEvent) {
    if (touchResumeTimerRef.current !== null) {
      window.clearTimeout(touchResumeTimerRef.current);
      touchResumeTimerRef.current = null;
    }
    setTouchPaused(true);
    touchStartXRef.current = e.touches[0]?.clientX ?? null;
  }

  function handleTouchEnd(e: React.TouchEvent) {
    const startX = touchStartXRef.current;
    const endX = e.changedTouches[0]?.clientX ?? null;
    touchStartXRef.current = null;
    if (startX !== null && endX !== null && activeBanners.length > 1) {
      const delta = endX - startX;
      if (Math.abs(delta) >= 40) {
        setActiveIndex((prev) =>
          delta < 0
            ? (prev + 1) % activeBanners.length
            : (prev - 1 + activeBanners.length) % activeBanners.length
        );
      }
    }
    touchResumeTimerRef.current = window.setTimeout(() => {
      setTouchPaused(false);
    }, 6000);
  }

  const showroomLine = `Showroom: ${settings.address}${settings.city ? `, ${settings.city}` : ''}`;
  const current = activeBanners.length > 0 ? activeBanners[activeIndex] || activeBanners[0] : null;
  const safeButtonHref =
    current?.buttonLink?.trim() && isSafeBannerButtonLink(current.buttonLink)
      ? current.buttonLink.trim()
      : current?.imageLink?.trim() && isSafeBannerButtonLink(current.imageLink)
      ? current.imageLink.trim()
      : '';
  const desktopFocus = current?.focalPointDesktop || 'center';
  const mobileFocus = current?.focalPointMobile || 'center';

  return (
    <div className="hero-card">
      <div className="hero-content">
        <div>
          <div className="hero-topbar">
            <p className="eyebrow">{heroCopy.eyebrow}</p>
            <button
              type="button"
              onClick={onToggleLang}
              className="btn btn-outline btn-sm"
            >
              <Globe size={16} className="icon-primary" />
              <span>{lang === 'en' ? 'اردو میں دیکھیں' : 'Switch to English'}</span>
            </button>
          </div>

          <h1 className="hero-title">{heroCopy.title}</h1>
          <p className="hero-subtitle">{heroCopy.subtitle}</p>
        </div>

        <div className="hero-actions">
          <a href="#catalog-section" className="btn btn-primary">
            {heroCopy.ctaPrimary}
          </a>
          <button
            type="button"
            onClick={onOpenAdvisor}
            className="btn btn-outline-dark"
          >
            <Sparkles size={16} className="icon-accent" />
            <span>{heroCopy.ctaSecondary}</span>
          </button>
        </div>
      </div>

      {!current ? (
        <div className="hero-media hero-media--gradient" aria-label={`${settings.shopName} showroom details`}>
          <div className="hero-gradient-visual">
            <span className="hero-gradient-kicker">{settings.shopName}</span>
            <p className="hero-gradient-tagline">{settings.tagline}</p>
          </div>
          <div className="hero-caption">
            <p className="hero-caption-note">Verified Shop Accounts · JazzCash · Easypaisa · Bank IBFT</p>
            <p className="hero-caption-addr">{showroomLine}</p>
          </div>
        </div>
      ) : (
        <div
          className="hero-media hero-media--banner"
          role="region"
          aria-roledescription={activeBanners.length > 1 ? 'carousel' : undefined}
          aria-label={`${settings.shopName} showroom banner`}
          onMouseEnter={() => setHoverPaused(true)}
          onMouseLeave={() => setHoverPaused(false)}
          onTouchStart={handleTouchStart}
          onTouchEnd={handleTouchEnd}
          onTouchCancel={() => setTouchPaused(false)}
        >
          <Image
            key={current.id}
            src={buildCloudinaryBannerUrl(current.imageUrl)}
            alt={current.altText || current.headline || `${settings.shopName} showroom`}
            width={1200}
            height={750}
            sizes="(max-width: 1023px) 100vw, 50vw"
            priority={activeIndex === 0}
            className={`hero-banner-img banner-pos-mobile--${mobileFocus} banner-pos-desktop--${desktopFocus}`}
          />

          {activeBanners.length > 1 && (
            <>
              <button
                type="button"
                className="hero-slider-arrow hero-slider-arrow--prev"
                onClick={handlePrev}
                aria-label="Previous banner"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                className="hero-slider-arrow hero-slider-arrow--next"
                onClick={handleNext}
                aria-label="Next banner"
              >
                <ChevronRight size={18} />
              </button>
            </>
          )}

          <div className={`hero-banner-overlay ${activeBanners.length > 1 ? 'hero-banner-overlay--has-dots' : ''}`}>
            <div className="hero-banner-copy">
              {current.headline?.trim() && <p className="hero-banner-title">{current.headline}</p>}
              {current.subtitle?.trim() && <p className="hero-banner-subtitle">{current.subtitle}</p>}
              {current.buttonText?.trim() && safeButtonHref && (
                <div className="hero-banner-cta">
                  <a
                    href={safeButtonHref}
                    target={isExternalHttpsHref(safeButtonHref) ? '_blank' : undefined}
                    rel={isExternalHttpsHref(safeButtonHref) ? 'noopener noreferrer' : undefined}
                    onClick={(e) => handleLinkClick(e, safeButtonHref)}
                    className="btn btn-primary btn-sm"
                  >
                    {current.buttonText}
                  </a>
                </div>
              )}
              <p className="hero-caption-addr">{showroomLine}</p>
            </div>
          </div>

          {activeBanners.length > 1 && (
            <div className="hero-slider-dots" role="tablist" aria-label="Select banner slide">
              {activeBanners.map((b, idx) => (
                <button
                  key={b.id}
                  type="button"
                  role="tab"
                  aria-selected={idx === activeIndex}
                  aria-label={`Slide ${idx + 1}: ${b.headline || b.altText || 'Banner'}`}
                  onClick={() => setActiveIndex(idx)}
                  className={`hero-slider-dot ${idx === activeIndex ? 'hero-slider-dot--active' : ''}`}
                >
                  <span className="hero-slider-dot-pip" />
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
