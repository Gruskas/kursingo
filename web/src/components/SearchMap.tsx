'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { IconMapPin, IconStar, IconX } from '@/components/design-system/icons';
import {
  deliveryModeLabelPl,
  formatPriceMinor,
  initialOf,
  priceUnitSuffixPl,
} from '@/lib/format';
import type { ActivitySummary } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';
import { useTheme } from '@/providers/ThemeProvider';

const POLAND_CENTER: [number, number] = [52.0693, 19.4803];
const DEFAULT_ZOOM = 6;

interface PlottedActivity {
  activity: ActivitySummary;
  lat: number;
  lon: number;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function SearchMap({
  activities,
  hoveredId,
  onHoverId,
  onSearchArea,
  className = 'h-[560px]',
}: {
  activities: ActivitySummary[];
  hoveredId?: string | null;
  onHoverId?: (id: string | null) => void;
  onSearchArea?: (lat: number, lon: number, radiusKm: number) => void;
  className?: string;
}) {
  const { locale, tr } = useLocale();
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markersLayerRef = useRef<L.LayerGroup | null>(null);
  const markerMapRef = useRef<Map<string, L.Marker>>(new Map());
  const programmaticMoveRef = useRef(false);

  const [selectedActivityId, setSelectedActivityId] = useState<string | null>(null);
  const [areaMoved, setAreaMoved] = useState(false);

  // Separate mappable activities from pure-online/unpinned ones, and gently spread identical points.
  const { plotted, unpinnedCount } = useMemo(() => {
    const counts = new Map<string, number>();
    const list: PlottedActivity[] = [];
    let unpinned = 0;

    for (const act of activities) {
      if (
        act.latitude == null ||
        act.longitude == null ||
        !Number.isFinite(act.latitude) ||
        !Number.isFinite(act.longitude)
      ) {
        unpinned += 1;
        continue;
      }
      const key = `${act.latitude.toFixed(4)}:${act.longitude.toFixed(4)}`;
      const idx = counts.get(key) ?? 0;
      counts.set(key, idx + 1);

      // Gentle spiral offset only when two markers share the exact same coordinates.
      let lat = act.latitude;
      let lon = act.longitude;
      if (idx > 0) {
        const angle = idx * 2.39996; // golden angle
        const radius = 0.0022 * Math.sqrt(idx);
        lat += radius * Math.cos(angle);
        lon += (radius * Math.sin(angle)) / Math.max(0.2, Math.cos((lat * Math.PI) / 180));
      }
      list.push({ activity: act, lat, lon });
    }
    return { plotted: list, unpinnedCount: unpinned };
  }, [activities]);

  const selectedActivity = useMemo(
    () => activities.find((a) => a.id === selectedActivityId) ?? null,
    [activities, selectedActivityId],
  );

  // Initialize Leaflet map once.
  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const map = L.map(el, {
      center: POLAND_CENTER,
      zoom: DEFAULT_ZOOM,
      zoomControl: true,
      scrollWheelZoom: true,
    });
    mapRef.current = map;
    markersLayerRef.current = L.layerGroup().addTo(map);

    map.on('moveend', () => {
      if (programmaticMoveRef.current) {
        programmaticMoveRef.current = false;
        return;
      }
      setAreaMoved(true);
    });

    map.on('click', () => {
      setSelectedActivityId(null);
    });

    const observer = new ResizeObserver(() => {
      map.invalidateSize();
    });
    observer.observe(el);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markersLayerRef.current = null;
    };
  }, []);

  // Swap map tiles cleanly for light vs dark mode.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    const tileUrl = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';

    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);
  }, [isDark]);

  // Render price pill markers & fit map bounds to results.
  useEffect(() => {
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const mapById = new Map<string, L.Marker>();

    for (const item of plotted) {
      const priceText =
        item.activity.price_minor === 0
          ? tr('Gratis', 'Free')
          : formatPriceMinor(item.activity.price_minor, item.activity.currency, locale);

      const icon = L.divIcon({
        className: 'kursingo-map-pin-wrapper',
        html: `<div class="kursingo-map-pin" data-id="${escapeHtml(item.activity.id)}">${escapeHtml(priceText)}</div>`,
        iconSize: [0, 0],
      });

      const marker = L.marker([item.lat, item.lon], { icon });
      marker.on('click', (ev) => {
        L.DomEvent.stopPropagation(ev);
        setSelectedActivityId(item.activity.id);
      });
      marker.on('mouseover', () => onHoverId?.(item.activity.id));
      marker.on('mouseout', () => onHoverId?.(null));
      marker.addTo(layer);
      mapById.set(item.activity.id, marker);
    }

    markerMapRef.current = mapById;
    setAreaMoved(false);

    if (plotted.length === 1) {
      programmaticMoveRef.current = true;
      map.setView([plotted[0].lat, plotted[0].lon], 13, { animate: false });
    } else if (plotted.length > 1) {
      const bounds = L.latLngBounds(plotted.map((p) => [p.lat, p.lon] as [number, number]));
      programmaticMoveRef.current = true;
      map.fitBounds(bounds, { padding: [48, 48], maxZoom: 13, animate: false });
    } else {
      programmaticMoveRef.current = true;
      map.setView(POLAND_CENTER, DEFAULT_ZOOM, { animate: false });
    }
  }, [plotted, locale, tr, onHoverId]);

  // Sync active/hovered styling onto markers without rebuilding all markers.
  useEffect(() => {
    for (const [id, marker] of markerMapRef.current.entries()) {
      const el = marker.getElement()?.querySelector('.kursingo-map-pin');
      if (!el) continue;
      const isHighlighted = id === hoveredId || id === selectedActivityId;
      el.classList.toggle('is-active', isHighlighted);
      marker.setZIndexOffset(isHighlighted ? 900 : 0);
    }
  }, [hoveredId, selectedActivityId]);

  const handleSearchThisArea = () => {
    const map = mapRef.current;
    if (!map || !onSearchArea) return;
    const center = map.getCenter();
    const bounds = map.getBounds();
    const northEast = bounds.getNorthEast();
    const radius = Math.max(
      2,
      Math.min(200, Math.round(haversineKm(center.lat, center.lng, northEast.lat, northEast.lng))),
    );
    setAreaMoved(false);
    onSearchArea(
      Number(center.lat.toFixed(4)),
      Number(center.lng.toFixed(4)),
      radius,
    );
  };

  return (
    <div
      className={`relative w-full overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-xs ${className}`}
    >
      <style>{`
        .kursingo-map-pin-wrapper {
          background: transparent;
          border: none;
        }
        .kursingo-map-pin {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          transform: translate(-50%, -50%);
          white-space: nowrap;
          padding: 4px 10px;
          border-radius: 9999px;
          font-size: 12px;
          font-weight: 700;
          background: var(--color-surface, #ffffff);
          color: var(--color-ink, #0f172a);
          border: 1.5px solid rgba(15, 23, 42, 0.16);
          box-shadow: 0 4px 12px rgba(15, 23, 42, 0.18);
          transition: transform 140ms ease, background-color 140ms ease, color 140ms ease;
          cursor: pointer;
        }
        .dark .kursingo-map-pin {
          background: #1e293b;
          color: #f8fafc;
          border-color: rgba(255, 255, 255, 0.22);
        }
        .kursingo-map-pin:hover,
        .kursingo-map-pin.is-active {
          background: #6366f1;
          color: #ffffff;
          border-color: #4f46e5;
          transform: translate(-50%, -50%) scale(1.1);
        }
      `}</style>

      <div ref={containerRef} className="h-full w-full z-0" />

      {areaMoved && onSearchArea ? (
        <div className="pointer-events-none absolute inset-x-0 top-3 z-[450] flex justify-center">
          <button
            type="button"
            onClick={handleSearchThisArea}
            className="pointer-events-auto inline-flex items-center gap-1.5 rounded-full border border-brand-500/30 bg-surface px-4 py-2 text-xs font-semibold text-ink shadow-lg transition-transform hover:scale-[1.02] hover:border-brand-500 cursor-pointer"
          >
            <IconMapPin className="h-3.5 w-3.5 text-brand-600" />
            {tr('Szukaj w tym obszarze', 'Search this area')}
          </button>
        </div>
      ) : null}

      {unpinnedCount > 0 ? (
        <div className="pointer-events-none absolute right-3 top-3 z-[450] rounded-full border border-line bg-surface/95 px-3 py-1 text-[11px] font-medium text-ink-secondary shadow-sm backdrop-blur-sm">
          {tr(
            `+ ${unpinnedCount} online / bez pinezki`,
            `+ ${unpinnedCount} online / unpinned`,
          )}
        </div>
      ) : null}

      {selectedActivity ? (
        <div className="absolute inset-x-3 bottom-3 z-[500] mx-auto max-w-md rounded-2xl border border-line bg-surface/95 p-3 shadow-xl backdrop-blur-md">
          <div className="flex items-start gap-3">
            <Link
              href={`/zajecia/${selectedActivity.slug}`}
              className="relative block h-20 w-24 shrink-0 overflow-hidden rounded-xl bg-brand-100"
            >
              {selectedActivity.cover_image_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={selectedActivity.cover_image_url}
                  alt={selectedActivity.title}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full w-full items-center justify-center font-display text-lg font-bold text-brand-700">
                  {initialOf(selectedActivity.title)}
                </div>
              )}
            </Link>

            <div className="min-w-0 flex-1">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge tone="brand" className="text-[10px]">
                      {selectedActivity.category_name}
                    </Badge>
                    <span className="text-[11px] text-ink-muted">
                      {deliveryModeLabelPl(selectedActivity.delivery_mode, locale)}
                    </span>
                    {selectedActivity.average_rating != null &&
                    (selectedActivity.reviews_count ?? 0) > 0 ? (
                      <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-ink">
                        <IconStar className="h-3 w-3 text-amber-500" />
                        {selectedActivity.average_rating.toFixed(1)}
                      </span>
                    ) : null}
                  </div>
                  <Link
                    href={`/zajecia/${selectedActivity.slug}`}
                    className="mt-1 block truncate font-display text-sm font-bold text-ink hover:text-brand-600"
                  >
                    {selectedActivity.title}
                  </Link>
                  <p className="truncate text-xs text-ink-secondary">
                    {[selectedActivity.city, selectedActivity.address_line]
                      .filter(Boolean)
                      .join(' · ') || selectedActivity.organizer_name}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedActivityId(null)}
                  aria-label={tr('Zamknij podgląd', 'Close preview')}
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                >
                  <IconX className="h-3.5 w-3.5" />
                </button>
              </div>

              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="font-display text-sm font-bold tabular-nums text-ink">
                  {selectedActivity.price_minor === 0
                    ? tr('Bezpłatne', 'Free')
                    : `${formatPriceMinor(selectedActivity.price_minor, selectedActivity.currency, locale)} ${priceUnitSuffixPl(selectedActivity.price_unit, locale)}`}
                </p>
                <Link
                  href={`/zajecia/${selectedActivity.slug}`}
                  className={composeButtonClasses('primary', 'sm', false, 'h-7 px-3 text-xs')}
                >
                  {tr('Zobacz', 'View')}
                </Link>
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
