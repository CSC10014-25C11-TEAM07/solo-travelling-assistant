/**
 * Self-contained interactive Leaflet Map HTML for React Native WebView & Expo Web.
 * Commercial Google Maps-style UX:
 * - Clean OpenStreetMap & Esri Satellite tile layers (no API key required)
 * - Dynamic destination centering (works worldwide)
 * - Numbered stop pins (1, 2, 3...) for trip itineraries and category pins for Explore
 * - Crisp Travel Cobalt route polyline + Coral alternate/preview polyline
 * - Tapping any marker notifies the React Native host to display a native Bottom Preview Card
 */

export type MapRenderMarker = {
  id: string;
  name: string;
  lat: number;
  lng: number;
  category: string;
  order?: number;
  status?: string;
  subtitle?: string;
};

export type LeafletMapInput = {
  markers: MapRenderMarker[];
  center?: { lat: number; lng: number } | null;
  routeCoords?: [number, number][];
  alternateCoords?: [number, number][] | null;
  riderPosition?: { lat: number; lng: number } | null;
  highlightPosition?: { lat: number; lng: number; name: string } | null;
  focusRider?: boolean;
  darkMode?: boolean;
  selectedId?: string | null;
  pickingPoint?: boolean;
  showMarkerPopups?: boolean;
};

export function buildLeafletHtml(input: LeafletMapInput): string {
  const isDark = Boolean(input.darkMode);
  const safeData = JSON.stringify(input).replace(/</g, '\\u003c');
  const mapBg = isDark ? '#0B1220' : '#EEF2F7';
  const popupBg = isDark ? '#131D31' : '#FFFFFF';
  const popupBorder = isDark ? '#253552' : '#E2E8F0';
  const popupTitle = isDark ? '#F1F5F9' : '#0F172A';
  const popupSub = isDark ? '#94A3B8' : '#64748B';
  const ctrlBg = isDark ? 'rgba(19, 29, 49, 0.94)' : 'rgba(255, 255, 255, 0.95)';
  const ctrlText = isDark ? '#F1F5F9' : '#0F172A';
  const routeColor = isDark ? '#3B9EFF' : '#006CE4';
  const altColor = '#E5484D';
  const pinRing = isDark ? '#131D31' : '#FFFFFF';
  const defaultLat = input.center?.lat ?? 11.9424;
  const defaultLng = input.center?.lng ?? 108.4375;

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
      padding: 8px 12px; border-radius: 999px;
      background: ${ctrlBg}; color: ${ctrlText};
      border: 1px solid ${popupBorder};
      font-size: 11.5px; font-weight: 700; cursor: pointer;
      box-shadow: 0 4px 12px rgba(15,23,42,0.18);
    }
    .map-fab:active { transform: scale(0.96); }
    .map-fab svg { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .pin {
      width: 32px; height: 32px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      color: #fff; font-weight: 800; font-size: 13px;
      border: 2.5px solid ${pinRing};
      box-shadow: 0 3px 10px rgba(15,23,42,0.28);
      transition: transform 0.15s ease;
    }
    .pin.selected {
      transform: scale(1.22);
      box-shadow: 0 0 0 4px rgba(0,108,228,0.28), 0 6px 16px rgba(15,23,42,0.35);
    }
    .pin svg { width: 15px; height: 15px; stroke: #fff; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .user-wrap { position: relative; width: 36px; height: 36px; }
    .user-pulse {
      position: absolute; inset: 0; border-radius: 50%;
      background: rgba(0, 108, 228, 0.34);
      animation: pulse 1.8s infinite;
    }
    .user-core {
      position: absolute; inset: 9px; border-radius: 50%;
      background: #006CE4; border: 3px solid #FFFFFF;
      box-shadow: 0 2px 10px rgba(0,108,228,0.55);
    }
    @keyframes pulse {
      0% { transform: scale(0.8); opacity: 0.9; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .leaflet-popup-content-wrapper {
      border-radius: 14px;
      background: ${popupBg};
      border: 1px solid ${popupBorder};
      box-shadow: 0 8px 24px rgba(15,23,42,0.18);
    }
    .leaflet-popup-tip { background: ${popupBg}; }
    .popup-title { font-weight: 700; color: ${popupTitle}; font-size: 13px; margin-bottom: 2px; }
    .popup-sub { color: ${popupSub}; font-size: 11px; line-height: 1.4; }
    .leaflet-control-zoom a, .leaflet-control-layers {
      background: ${ctrlBg} !important;
      color: ${ctrlText} !important;
      border-color: ${popupBorder} !important;
    }
    .leaflet-control-layers { border-radius: 10px !important; }
    .leaflet-control-attribution {
      background: ${ctrlBg} !important;
      color: ${popupSub} !important;
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const DATA = ${safeData};
    const ICONS = {
      STAY: '<svg viewBox="0 0 24 24"><path d="M3 10.5L12 3l9 7.5"/><path d="M5 9.5V20h14V9.5"/></svg>',
      CAFE: '<svg viewBox="0 0 24 24"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>',
      COFFEE: '<svg viewBox="0 0 24 24"><path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4Z"/></svg>',
      FOOD: '<svg viewBox="0 0 24 24"><path d="M3 12h18"/><path d="M5 12a7 7 0 0 0 14 0"/><path d="M8 20h8"/></svg>',
      SIGHTSEEING: '<svg viewBox="0 0 24 24"><path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10Z"/><circle cx="12" cy="11" r="2.2"/></svg>',
      ACTIVITY: '<svg viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>',
      REST_STOP: '<svg viewBox="0 0 24 24"><path d="M4 17l6-10 4 6 2-3 4 7H4z"/></svg>',
      EN_ROUTE_REST: '<svg viewBox="0 0 24 24"><path d="M4 17l6-10 4 6 2-3 4 7H4z"/></svg>',
      EV_CHARGING: '<svg viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
      FUEL: '<svg viewBox="0 0 24 24"><path d="M4 20V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v15"/><path d="M15 10h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0V9l-3-3"/><path d="M7 7h5v4H7z"/></svg>',
      REPAIR: '<svg viewBox="0 0 24 24"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.3 2.3-2.5-2.5 1.8-2.8z"/></svg>',
      MEDICAL: '<svg viewBox="0 0 24 24"><path d="M12 4v16M4 12h16"/></svg>',
      UTILITY: '<svg viewBox="0 0 24 24"><path d="M12 2v20M2 12h20"/></svg>',
      VISITED: '<svg viewBox="0 0 24 24"><polyline points="20 6 9 17 4 12"/></svg>',
    };
    const CAT_COLOR = {
      STAY: '#6D28D9',
      CAFE: '#9A3412',
      COFFEE: '#9A3412',
      FOOD: '#C2410C',
      SIGHTSEEING: '#006CE4',
      ACTIVITY: '#0284C7',
      TRANSPORT: '#475569',
      REST_STOP: '#0284C7',
      EN_ROUTE_REST: '#0284C7',
      EV_CHARGING: '#059669',
      FUEL: '#D97706',
      REPAIR: '#475569',
      MEDICAL: '#DC2626',
      RENTAL: '#0369A1',
      UTILITY: '#DC2626',
    };

    const map = L.map('map', {
      zoomControl: true,
      attributionControl: true,
      dragging: true,
      touchZoom: true,
      scrollWheelZoom: true,
      doubleClickZoom: true,
      tap: false
    }).setView([${defaultLat}, ${defaultLng}], 13);

    function sendMapMessage(data) {
      const msg = JSON.stringify(data);
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(msg);
      else if (window.parent) window.parent.postMessage(msg, '*');
    }
    function notifyInteract(active) {
      sendMapMessage({ type: 'MAP_INTERACT', active: !!active });
    }
    if (DATA.pickingPoint) {
      map.on('click', e => sendMapMessage({ type: 'SELECT_POINT', lat: e.latlng.lat, lng: e.latlng.lng }));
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
    const satLayer = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: '© Esri'
    });
    osmLayer.addTo(map);
    L.control.layers({ 'Đường phố (OSM)': osmLayer, 'Vệ tinh': satLayer }, null, { position: 'bottomleft' }).addTo(map);

    const bounds = [];

    if (DATA.routeCoords && DATA.routeCoords.length >= 2) {
      L.polyline(DATA.routeCoords, { color: '${routeColor}', weight: 4.5, opacity: 0.92, lineJoin: 'round' }).addTo(map);
      DATA.routeCoords.forEach(pt => bounds.push(pt));
    }

    if (DATA.alternateCoords && DATA.alternateCoords.length >= 2) {
      L.polyline(DATA.alternateCoords, { color: '${altColor}', weight: 4.5, opacity: 0.95, dashArray: '9, 7' }).addTo(map);
      DATA.alternateCoords.forEach(pt => bounds.push(pt));
    }

    (DATA.markers || []).forEach(m => {
      const isVisited = m.status === 'VISITED' || m.status === 'DONE';
      const isSelected = DATA.selectedId && DATA.selectedId === m.id;
      const bg = isVisited ? '#0F9D58' : (CAT_COLOR[m.category] || '#006CE4');
      const inner = (typeof m.order === 'number' && m.order > 0)
        ? String(m.order)
        : (isVisited ? ICONS.VISITED : (ICONS[m.category] || ICONS.SIGHTSEEING));
      const icon = L.divIcon({
        className: '',
        html: '<div class="pin' + (isSelected ? ' selected' : '') + '" style="background:' + bg + '">' + inner + '</div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      const marker = L.marker([m.lat, m.lng], { icon, zIndexOffset: isSelected ? 800 : (m.order ? 400 - m.order : 100) }).addTo(map);
      if (DATA.showMarkerPopups !== false) {
        const popup = document.createElement('div');
        const title = document.createElement('div');
        title.className = 'popup-title';
        title.textContent = m.name;
        popup.appendChild(title);
        if (m.subtitle) {
          const subtitle = document.createElement('div');
          subtitle.className = 'popup-sub';
          subtitle.textContent = m.subtitle;
          popup.appendChild(subtitle);
        }
        marker.bindPopup(popup);
      }
      marker.on('click', () => {
        sendMapMessage({ type: 'SELECT_MARKER', id: m.id, name: m.name });
      });
      bounds.push([m.lat, m.lng]);
    });

    if (DATA.highlightPosition) {
      const hp = DATA.highlightPosition;
      const hIcon = L.divIcon({
        className: '',
        html: '<div class="pin selected" style="background:${altColor}">★</div>',
        iconSize: [34, 34],
        iconAnchor: [17, 17],
      });
      const hPopup = document.createElement('div');
      const hTitle = document.createElement('div');
      hTitle.className = 'popup-title';
      hTitle.textContent = hp.name || 'Vị trí đã chọn';
      hPopup.appendChild(hTitle);
      L.marker([hp.lat, hp.lng], { icon: hIcon, zIndexOffset: 900 }).addTo(map)
        .bindPopup(hPopup).openPopup();
      bounds.push([hp.lat, hp.lng]);
    }

    if (DATA.riderPosition) {
      const rp = DATA.riderPosition;
      const uIcon = L.divIcon({
        className: '',
        html: '<div class="user-wrap"><div class="user-pulse"></div><div class="user-core"></div></div>',
        iconSize: [36, 36],
        iconAnchor: [18, 18],
      });
      L.marker([rp.lat, rp.lng], { icon: uIcon, zIndexOffset: 1000 }).addTo(map)
        .bindPopup('<div class="popup-title">Vị trí của bạn</div>');
      bounds.push([rp.lat, rp.lng]);
    }

    const fabStack = document.createElement('div');
    fabStack.className = 'map-fab-stack';
    if (DATA.riderPosition) {
      const btnMe = document.createElement('button');
      btnMe.type = 'button';
      btnMe.className = 'map-fab';
      btnMe.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg><span>Vị trí tôi</span>';
      btnMe.addEventListener('click', (e) => {
        e.stopPropagation();
        map.flyTo([DATA.riderPosition.lat, DATA.riderPosition.lng], 15, { duration: 0.45 });
      });
      fabStack.appendChild(btnMe);
    }
    if (bounds.length >= 2) {
      const btnFit = document.createElement('button');
      btnFit.type = 'button';
      btnFit.className = 'map-fab';
      btnFit.innerHTML = '<svg viewBox="0 0 24 24"><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></svg><span>Thu gọn</span>';
      btnFit.addEventListener('click', (e) => {
        e.stopPropagation();
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
      });
      fabStack.appendChild(btnFit);
    }
    if (fabStack.childElementCount > 0) document.body.appendChild(fabStack);

    if (DATA.focusRider && DATA.riderPosition) {
      map.setView([DATA.riderPosition.lat, DATA.riderPosition.lng], 14);
    } else if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  </script>
</body>
</html>`;
}
