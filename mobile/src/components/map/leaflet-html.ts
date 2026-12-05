/**
 * Generates self-contained interactive Leaflet HTML for React Native WebView & Expo Web.
 * Clean tile layers ONLY (no API key / no billing / no CartoDB watermarks):
 *   1. Đường phố (OSM) — OpenStreetMap Standard (default)
 *   2. Vệ tinh — Esri World Imagery
 * Popups, controls, and route lines still adapt seamlessly to Sylvan Light & Dark modes.
 */

export type MapRenderMarker = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
  status?: string;
  subtitle?: string;
};

export type LeafletMapInput = {
  markers: MapRenderMarker[];
  routeCoords?: [number, number][];
  alternateCoords?: [number, number][] | null;
  riderPosition?: { lat: number; lng: number } | null;
  highlightPosition?: { lat: number; lng: number; name: string } | null;
  focusRider?: boolean;
  darkMode?: boolean;
};

export function buildLeafletHtml(input: LeafletMapInput): string {
  const isDark = Boolean(input.darkMode);
  const safeData = JSON.stringify(input).replace(/</g, '\\u003c');
  const mapBg = isDark ? '#071313' : '#E6F1EF';
  const popupBg = isDark ? 'rgba(16, 36, 35, 0.94)' : 'rgba(244, 252, 250, 0.96)';
  const popupBorder = isDark ? '#244543' : '#C2DDD8';
  const popupTitle = isDark ? '#EDF8F6' : '#082422';
  const popupSub = isDark ? '#89B2AC' : '#345854';
  const ctrlBg = isDark ? 'rgba(16, 36, 35, 0.90)' : 'rgba(244, 252, 250, 0.92)';
  const ctrlText = isDark ? '#EDF8F6' : '#082422';
  const routeColor = isDark ? '#44D4B6' : '#0A4D46';
  const altColor = isDark ? '#F28C52' : '#B84B1C';
  const pinRing = isDark ? '#102423' : '#F4FCFA';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #map {
      width: 100%; height: 100%; overflow: hidden;
      background: ${mapBg};
      touch-action: none;
      -webkit-user-select: none; user-select: none;
      font-family: 'Be Vietnam Pro', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
    }
    .map-fab-stack {
      position: fixed; right: 10px; bottom: 26px; z-index: 1000;
      display: flex; flex-direction: column; gap: 6px;
    }
    .map-fab {
      display: inline-flex; align-items: center; gap: 5px;
      padding: 8px 11px; border-radius: 999px;
      background: ${ctrlBg}; color: ${ctrlText};
      border: 1px solid ${popupBorder};
      font-size: 11.5px; font-weight: 700; cursor: pointer;
      backdrop-filter: blur(10px); -webkit-backdrop-filter: blur(10px);
      box-shadow: 0 4px 14px rgba(5,25,24,0.22);
    }
    .map-fab:active { transform: scale(0.96); }
    .map-fab svg { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .map-fab-rider { color: ${altColor}; border-color: ${altColor}; }
    .pin {
      width: 32px; height: 32px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      color: #fff; font-weight: 700;
      border: 2.5px solid ${pinRing}; box-shadow: 0 4px 12px rgba(5,25,24,0.34);
    }
    .pin svg { width: 15px; height: 15px; stroke: #fff; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .rider-wrap { position: relative; width: 40px; height: 40px; }
    .rider-pulse {
      position: absolute; inset: 0; border-radius: 50%;
      background: rgba(242, 140, 82, 0.42);
      animation: pulse 1.8s infinite;
    }
    .rider-core {
      position: absolute; inset: 5px; border-radius: 50%;
      background: ${altColor}; border: 3px solid ${pinRing};
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 4px 14px rgba(184,75,28,0.55);
    }
    .rider-core svg { width: 14px; height: 14px; stroke: #fff; fill: #fff; }
    @keyframes pulse {
      0% { transform: scale(0.85); opacity: 0.9; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .leaflet-popup-content-wrapper {
      border-radius: 16px;
      background: ${popupBg};
      backdrop-filter: blur(12px);
      -webkit-backdrop-filter: blur(12px);
      border: 1px solid ${popupBorder};
      box-shadow: 0 10px 26px rgba(5,25,24,0.28);
    }
    .leaflet-popup-tip { background: ${popupBg}; }
    .leaflet-popup-close-button { color: ${popupSub} !important; }
    .popup-title { font-weight: 700; color: ${popupTitle}; font-size: 13px; margin-bottom: 3px; }
    .popup-sub { color: ${popupSub}; font-size: 11px; line-height: 1.45; }
    .leaflet-control-zoom a, .leaflet-control-layers {
      background: ${ctrlBg} !important;
      color: ${ctrlText} !important;
      border-color: ${popupBorder} !important;
      backdrop-filter: blur(10px);
      -webkit-backdrop-filter: blur(10px);
    }
    .leaflet-control-layers { border-radius: 12px !important; }
    .leaflet-control-layers-expanded { color: ${ctrlText} !important; padding: 6px 10px !important; }
    .leaflet-control-attribution {
      background: ${isDark ? 'rgba(7,19,19,0.78)' : 'rgba(244,252,250,0.84)'} !important;
      color: ${popupSub} !important;
    }
    .leaflet-control-attribution a { color: ${routeColor} !important; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const DATA = ${safeData};
    const IS_DARK = ${isDark ? 'true' : 'false'};
    const ICONS = {
      STAY: '<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
      COFFEE: '<svg viewBox="0 0 24 24"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>',
      FOOD: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/><path d="M5 12a7 7 0 0 0 14 0"/><path d="M8 20h8"/></svg>',
      SIGHTSEEING: '<svg viewBox="0 0 24 24"><path d="M12 2L6 12h4l-3 8h10l-3-8h4Z"/></svg>',
      EN_ROUTE_REST: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/></svg>',
      UTILITY: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.1-3.1a5 5 0 0 1-6.9 6.9l-6.6 6.6a2 2 0 1 1-2.8-2.8l6.6-6.6a5 5 0 0 1 6.9-6.9Z"/></svg>',
      ORIGIN: '<svg viewBox="0 0 24 24"><path d="M4 21V4l14 5-14 5"/></svg>',
      DESTINATION: '<svg viewBox="0 0 24 24"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z"/><circle cx="12" cy="11" r="2"/></svg>',
      DONE: '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
      BOLT: '<svg viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
      RIDER: '<svg viewBox="0 0 24 24"><polygon points="12 3 19 20 12 16 5 20 12 3"/></svg>',
    };
    const CAT_STYLE = {
      STAY: { color: '#5F3585', icon: ICONS.STAY },
      COFFEE: { color: '#7E4518', icon: ICONS.COFFEE },
      FOOD: { color: '#B03923', icon: ICONS.FOOD },
      SIGHTSEEING: { color: '#0A4D46', icon: ICONS.SIGHTSEEING },
      EN_ROUTE_REST: { color: '#155E7A', icon: ICONS.EN_ROUTE_REST },
      UTILITY: { color: '#8E5206', icon: ICONS.UTILITY },
      ORIGIN: { color: '#0A4D46', icon: ICONS.ORIGIN },
      DESTINATION: { color: '#0A4D46', icon: ICONS.DESTINATION },
    };

    const map = L.map('map', {
      zoomControl: true,
      attributionControl: true,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      bounceAtZoomLimits: false,
      tap: false
    }).setView([11.9408, 108.4451], 13);

    function notifyInteract(active) {
      const msg = JSON.stringify({ type: 'MAP_INTERACT', active: !!active });
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
      else if (window.parent) window.parent.postMessage(msg, '*');
    }
    const mapEl = document.getElementById('map');
    if (mapEl) {
      mapEl.addEventListener('touchstart', () => notifyInteract(true), { passive: true });
      mapEl.addEventListener('touchend', () => notifyInteract(false), { passive: true });
      mapEl.addEventListener('touchcancel', () => notifyInteract(false), { passive: true });
    }
    map.on('dragstart zoomstart', () => notifyInteract(true));
    map.on('dragend zoomend', () => notifyInteract(false));
    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    });
    const arcgisSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: '© Esri Satellite'
    });

    osmLayer.addTo(map);
    L.control.layers(
      {
        'Đường phố (OSM)': osmLayer,
        'Vệ tinh': arcgisSatellite
      },
      null,
      { position: 'bottomleft' }
    ).addTo(map);

    const bounds = [];

    if (DATA.routeCoords && DATA.routeCoords.length >= 2) {
      L.polyline(DATA.routeCoords, { color: '${routeColor}', weight: 5, opacity: 0.92, lineJoin: 'round' }).addTo(map);
      DATA.routeCoords.forEach(pt => bounds.push(pt));
    }

    if (DATA.alternateCoords && DATA.alternateCoords.length >= 2) {
      L.polyline(DATA.alternateCoords, { color: '${altColor}', weight: 5, opacity: 0.95, dashArray: '10, 8' }).addTo(map);
      DATA.alternateCoords.forEach(pt => bounds.push(pt));
    }

    (DATA.markers || []).forEach(m => {
      const style = CAT_STYLE[m.category] || { color: '#0A4D46', icon: ICONS.DESTINATION };
      const bg = m.status === 'DONE' ? '#116841' : style.color;
      const glyph = m.status === 'DONE' ? ICONS.DONE : style.icon;
      const icon = L.divIcon({
        className: '',
        html: '<div class="pin" style="background:' + bg + '">' + glyph + '</div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const marker = L.marker([m.lat, m.lng], { icon }).addTo(map);
      marker.bindPopup(
        '<div class="popup-title">' + m.name + '</div>' +
        (m.subtitle ? '<div class="popup-sub">' + m.subtitle + '</div>' : '')
      );
      marker.on('click', () => {
        const msg = JSON.stringify({ type: 'SELECT_MARKER', id: m.id, name: m.name });
        if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
        else if (window.parent) window.parent.postMessage(msg, '*');
      });
      bounds.push([m.lat, m.lng]);
    });

    if (DATA.highlightPosition) {
      const hp = DATA.highlightPosition;
      const hIcon = L.divIcon({
        className: '',
        html: '<div class="pin" style="background:${altColor};transform:scale(1.18)">' + ICONS.BOLT + '</div>',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      L.marker([hp.lat, hp.lng], { icon: hIcon }).addTo(map)
        .bindPopup('<div class="popup-title">Đề xuất ADAPT: ' + hp.name + '</div>').openPopup();
      bounds.push([hp.lat, hp.lng]);
    }

    let riderMarker = null;
    if (DATA.riderPosition) {
      const rp = DATA.riderPosition;
      const rIcon = L.divIcon({
        className: '',
        html: '<div class="rider-wrap"><div class="rider-pulse"></div><div class="rider-core">' + ICONS.RIDER + '</div></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });
      riderMarker = L.marker([rp.lat, rp.lng], { icon: rIcon, zIndexOffset: 1000 }).addTo(map)
        .bindPopup('<div class="popup-title">Vị trí hiện tại của bạn</div>');
      bounds.push([rp.lat, rp.lng]);
    }

    const fabStack = document.createElement('div');
    fabStack.className = 'map-fab-stack';
    if (DATA.riderPosition) {
      const btnRider = document.createElement('button');
      btnRider.type = 'button';
      btnRider.className = 'map-fab map-fab-rider';
      btnRider.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg><span>Vị trí tôi</span>';
      btnRider.addEventListener('click', (e) => {
        e.stopPropagation();
        map.flyTo([DATA.riderPosition.lat, DATA.riderPosition.lng], 15, { duration: 0.55 });
        if (riderMarker) riderMarker.openPopup();
      });
      fabStack.appendChild(btnRider);
    }
    if (bounds.length >= 2) {
      const btnFit = document.createElement('button');
      btnFit.type = 'button';
      btnFit.className = 'map-fab';
      btnFit.innerHTML = '<svg viewBox="0 0 24 24"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg><span>Toàn tuyến</span>';
      btnFit.addEventListener('click', (e) => {
        e.stopPropagation();
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
      });
      fabStack.appendChild(btnFit);
    }
    if (fabStack.childElementCount > 0) {
      document.body.appendChild(fabStack);
    }

    if (DATA.focusRider && DATA.riderPosition) {
      map.setView([DATA.riderPosition.lat, DATA.riderPosition.lng], 14);
      if (riderMarker) riderMarker.openPopup();
    } else if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  </script>
</body>
</html>`;
}
