'use client';

import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

import { useTheme } from '@/providers/ThemeProvider';

const POLAND_CENTER: [number, number] = [52.0693, 19.4803];

export function LocationPinPicker({
  latitude,
  longitude,
  onChange,
}: {
  latitude: number | null;
  longitude: number | null;
  onChange: (lat: number, lon: number) => void;
}) {
  const { isDark } = useTheme();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const markerRef = useRef<L.CircleMarker | null>(null);
  const onChangeRef = useRef(onChange);

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el || mapRef.current) return;

    const hasCoords = latitude !== null && longitude !== null;
    const map = L.map(el, {
      center: hasCoords ? [latitude, longitude] : POLAND_CENTER,
      zoom: hasCoords ? 13 : 6,
      zoomControl: true,
    });
    mapRef.current = map;

    map.on('click', (ev: L.LeafletMouseEvent) => {
      const nextLat = Number(ev.latlng.lat.toFixed(5));
      const nextLon = Number(ev.latlng.lng.toFixed(5));
      onChangeRef.current(nextLat, nextLon);
    });

    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(el);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      markerRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) map.removeLayer(tileLayerRef.current);
    const tileUrl = isDark
      ? 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png'
      : 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png';
    tileLayerRef.current = L.tileLayer(tileUrl, {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      subdomains: 'abcd',
      maxZoom: 19,
    }).addTo(map);
  }, [isDark]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }
    if (latitude !== null && longitude !== null) {
      markerRef.current = L.circleMarker([latitude, longitude], {
        radius: 9,
        color: '#4f46e5',
        fillColor: '#6366f1',
        fillOpacity: 0.9,
        weight: 3,
      }).addTo(map);
      map.setView([latitude, longitude], Math.max(map.getZoom(), 12), {
        animate: true,
      });
    }
  }, [latitude, longitude]);

  return (
    <div
      ref={containerRef}
      className="h-56 w-full overflow-hidden rounded-xl border border-line bg-surface-subtle z-0"
    />
  );
}
