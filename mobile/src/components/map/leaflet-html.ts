/**
 * Generates self-contained interactive Leaflet + OpenStreetMap / CartoDB HTML
 * for both React Native WebView (Android/iOS) and iframe (Expo Web).
 * Automatically adapts map tiles, route strokes, popups, and controls to Light & Dark mode.
 * Zero API key / zero billing required!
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
  const mapBg = isDark ? '#0B1211' : '#ECEFE9';
  const popupBg = isDark ? '#162421' : '#FFFFFF';
  const popupBorder = isDark ? '#2B423D' : '#D7E0DA';
  const popupTitle = isDark ? '#EEF5F3' : '#11221F';
  const popupSub = isDark ? '#9EB5AF' : '#4E6560';
  const ctrlBg = isDark ? '#131E1C' : '#FFFFFF';
  const ctrlText = isDark ? '#EEF5F3' : '#11221F';
  const routeColor = isDark ? '#34C4A5' : '#0E4F43';
  const altColor = isDark ? '#F07D4B' : '#C24A1D';
  const pinRing = isDark ? '#131E1C' : '#FFFFFF';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #map { width: 100%; height: 100%; background: ${mapBg}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    .pin {
      width: 32px; height: 32px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      color: #fff; font-weight: 700;
      border: 2.5px solid ${pinRing}; box-shadow: 0 3px 10px rgba(0,0,0,0.34);
    }
    .pin svg { width: 15px; height: 15px; stroke: #fff; fill: none; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; }
    .rider-wrap { position: relative; width: 40px; height: 40px; }
    .rider-pulse {
      position: absolute; inset: 0; border-radius: 50%;
      background: rgba(240, 125, 75, 0.38);
      animation: pulse 1.8s infinite;
    }
    .rider-core {
      position: absolute; inset: 5px; border-radius: 50%;
      background: ${altColor}; border: 3px solid ${pinRing};
      display: flex; align-items: center; justify-content: center;
      box-shadow: 0 3px 12px rgba(240,125,75,0.55);
    }
    .rider-core svg { width: 14px; height: 14px; stroke: #fff; fill: #fff; }
    @keyframes pulse {
      0% { transform: scale(0.85); opacity: 0.9; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .leaflet-popup-content-wrapper {
      border-radius: 14px;
      background: ${popupBg};
      border: 1px solid ${popupBorder};
      box-shadow: 0 10px 26px rgba(0,0,0,0.28);
    }
    .leaflet-popup-tip { background: ${popupBg}; }
    .leaflet-popup-close-button { color: ${popupSub} !important; }
    .popup-title { font-weight: 700; color: ${popupTitle}; font-size: 13px; margin-bottom: 3px; }
    .popup-sub { color: ${popupSub}; font-size: 11px; line-height: 1.45; }
    .leaflet-control-zoom a, .leaflet-control-layers {
      background: ${ctrlBg} !important;
      color: ${ctrlText} !important;
      border-color: ${popupBorder} !important;
    }
    .leaflet-control-layers-expanded { color: ${ctrlText} !important; }
    .leaflet-control-attribution {
      background: ${isDark ? 'rgba(11,18,17,0.78)' : 'rgba(255,255,255,0.82)'} !important;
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
      STAY: { color: '#7A42A3', icon: ICONS.STAY },
      COFFEE: { color: '#995722', icon: ICONS.COFFEE },
      FOOD: { color: '#C7442B', icon: ICONS.FOOD },
      SIGHTSEEING: { color: '#0E4F43', icon: ICONS.SIGHTSEEING },
      EN_ROUTE_REST: { color: '#1A6496', icon: ICONS.EN_ROUTE_REST },
      UTILITY: { color: '#B06A08', icon: ICONS.UTILITY },
      ORIGIN: { color: '#0E4F43', icon: ICONS.ORIGIN },
      DESTINATION: { color: '#0E4F43', icon: ICONS.DESTINATION },
    };

    const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([11.9408, 108.4451], 13);
    const darkCarto = L.tileLayer('https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '© OpenStreetMap · © CARTO'
    });
    const lightCarto = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      maxZoom: 19,
      subdomains: 'abcd',
      attribution: '© OpenStreetMap · © CARTO'
    });
    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    });
    const arcgisSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: '© Esri Satellite'
    });

    (IS_DARK ? darkCarto : lightCarto).addTo(map);
    L.control.layers(
      {
        'Bản đồ Tối': darkCarto,
        'Bản đồ Sáng': lightCarto,
        'Đường phố (OSM)': osmLayer,
        'Vệ tinh': arcgisSatellite
      },
      null,
      { position: 'bottomleft' }
    ).addTo(map);

    const bounds = [];

    if (DATA.routeCoords && DATA.routeCoords.length >= 2) {
      L.polyline(DATA.routeCoords, { color: '${routeColor}', weight: 5, opacity: 0.9, lineJoin: 'round' }).addTo(map);
      DATA.routeCoords.forEach(pt => bounds.push(pt));
    }

    if (DATA.alternateCoords && DATA.alternateCoords.length >= 2) {
      L.polyline(DATA.alternateCoords, { color: '${altColor}', weight: 5, opacity: 0.94, dashArray: '10, 8' }).addTo(map);
      DATA.alternateCoords.forEach(pt => bounds.push(pt));
    }

    (DATA.markers || []).forEach(m => {
      const style = CAT_STYLE[m.category] || { color: '#0E4F43', icon: ICONS.DESTINATION };
      const bg = m.status === 'DONE' ? '#167D4E' : style.color;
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

    if (DATA.riderPosition) {
      const rp = DATA.riderPosition;
      const rIcon = L.divIcon({
        className: '',
        html: '<div class="rider-wrap"><div class="rider-pulse"></div><div class="rider-core">' + ICONS.RIDER + '</div></div>',
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });
      L.marker([rp.lat, rp.lng], { icon: rIcon, zIndexOffset: 1000 }).addTo(map)
        .bindPopup('<div class="popup-title">Vị trí hiện tại của bạn</div>');
      bounds.push([rp.lat, rp.lng]);
    }

    if (DATA.focusRider && DATA.riderPosition) {
      map.setView([DATA.riderPosition.lat, DATA.riderPosition.lng], 12);
    } else if (bounds.length >= 2) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 14 });
    } else if (bounds.length === 1) {
      map.setView(bounds[0], 14);
    }
  </script>
</body>
</html>`;
}
