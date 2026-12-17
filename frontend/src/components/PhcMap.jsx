import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

const STATUS_COLOR = {
  Optimal: '#10b981',
  Watch: '#f59e0b',
  Critical: '#ef4444',
};

export default function PhcMap({ phcs = [], routes = [], height = '340px', onSelectPhc }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [18.56, 73.86],
      zoom: 11,
      scrollWheelZoom: false,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
    }).addTo(map);

    mapRef.current = map;
    layerGroupRef.current = L.layerGroup().addTo(map);

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    const bounds = [];

    // Draw redistribution arcs if provided
    routes.forEach((route) => {
      if (
        route.fromLat == null ||
        route.fromLng == null ||
        route.toLat == null ||
        route.toLng == null
      ) {
        return;
      }
      const polyline = L.polyline(
        [
          [route.fromLat, route.fromLng],
          [route.toLat, route.toLng],
        ],
        {
          color: route.priority === 'Urgent' ? '#e11d48' : '#0d9488',
          weight: 2.5,
          dashArray: '6, 6',
          opacity: 0.85,
        }
      );
      polyline.bindTooltip(
        `${route.fromPhcName} → ${route.toPhcName}: ${route.suggestedQuantity} ${route.unit} ${route.medicineName}`,
        { sticky: true }
      );
      polyline.addTo(group);
    });

    // Draw PHC markers
    phcs.forEach((phc) => {
      if (phc.latitude == null || phc.longitude == null) return;
      bounds.push([phc.latitude, phc.longitude]);
      const color = STATUS_COLOR[phc.stockStatus] || '#0d9488';

      const marker = L.circleMarker([phc.latitude, phc.longitude], {
        radius: 9,
        fillColor: color,
        color: '#ffffff',
        weight: 2.5,
        opacity: 1,
        fillOpacity: 0.92,
      });

      marker.bindPopup(`
        <div style="min-width:190px;font-family:Inter,sans-serif;">
          <div style="font-weight:700;font-size:13px;color:#0f172a;">${phc.name}</div>
          <div style="font-size:11px;color:#64748b;margin-bottom:6px;">${phc.id} • ${phc.district}</div>
          <div style="font-size:12px;color:#334155;">Usable Stock: <strong>${(phc.usableUnits ?? 0).toLocaleString()}</strong></div>
          <div style="font-size:12px;color:#334155;">Near Expiry: <strong>${(phc.nearExpiryUnits ?? 0).toLocaleString()}</strong></div>
          <div style="font-size:12px;margin-top:4px;">Status: <strong style="color:${color};">${phc.stockStatus}</strong></div>
        </div>
      `);

      if (onSelectPhc) {
        marker.on('click', () => onSelectPhc(phc.id));
      }

      marker.addTo(group);
    });

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [30, 30], maxZoom: 12 });
    }
  }, [phcs, routes, onSelectPhc]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-100 dark:border-slate-700 dark:bg-slate-800"
    />
  );
}
