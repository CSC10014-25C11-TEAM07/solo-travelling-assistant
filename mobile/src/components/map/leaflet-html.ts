/**
 * Generates self-contained interactive Leaflet + OpenStreetMap HTML
 * for both React Native WebView (Android/iOS) and iframe (Expo Web).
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
};

export function buildLeafletHtml(input: LeafletMapInput): string {
  const safeData = JSON.stringify(input).replace(/</g, '\\u003c');
  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body, #map { width: 100%; height: 100%; background: #E9F0EE; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; }
    .pin {
      width: 30px; height: 30px; border-radius: 50%;
      display: flex; align-items: center; justify-content: center;
      font-size: 14px; color: #fff; font-weight: 700;
      border: 2.5px solid #fff; box-shadow: 0 3px 10px rgba(10,36,33,0.32);
    }
    .rider-wrap { position: relative; width: 38px; height: 38px; }
    .rider-pulse {
      position: absolute; inset: 0; border-radius: 50%;
      background: rgba(224, 109, 59, 0.35);
      animation: pulse 1.8s infinite;
    }
    .rider-core {
      position: absolute; inset: 5px; border-radius: 50%;
      background: #E06D3B; border: 3px solid #fff;
      display: flex; align-items: center; justify-content: center;
      font-size: 14px; box-shadow: 0 3px 10px rgba(224,109,59,0.55);
    }
    @keyframes pulse {
      0% { transform: scale(0.85); opacity: 0.9; }
      70% { transform: scale(1.65); opacity: 0; }
      100% { transform: scale(1.65); opacity: 0; }
    }
    .leaflet-popup-content-wrapper { border-radius: 14px; box-shadow: 0 8px 24px rgba(16,36,33,0.18); }
    .popup-title { font-weight: 700; color: #102421; font-size: 13px; margin-bottom: 3px; }
    .popup-sub { color: #59706B; font-size: 11px; line-height: 1.4; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    const DATA = ${safeData};
    const CAT_STYLE = {
      STAY: { color: '#6D3B8E', icon: '🏡' },
      COFFEE: { color: '#8A4F1D', icon: '☕' },
      FOOD: { color: '#C2462D', icon: '🍲' },
      SIGHTSEEING: { color: '#0F5146', icon: '🌲' },
      EN_ROUTE_REST: { color: '#1B5E8A', icon: '🛣️' },
      UTILITY: { color: '#B9730B', icon: '⛽' },
      ORIGIN: { color: '#0F5146', icon: '🚩' },
      DESTINATION: { color: '#0F5146', icon: '🏁' },
    };

    const map = L.map('map', { zoomControl: true, attributionControl: true }).setView([11.9408, 108.4451], 13);
    const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap'
    });
    const arcgisStreet = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: '© Esri'
    });
    const arcgisSatellite = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 18,
      attribution: '© Esri Satellite'
    });
    osmLayer.addTo(map);
    L.control.layers(
      { 'Đường phố (OSM)': osmLayer, 'Bản đồ Esri': arcgisStreet, 'Vệ tinh': arcgisSatellite },
      null,
      { position: 'bottomleft' }
    ).addTo(map);

    const bounds = [];

    if (DATA.routeCoords && DATA.routeCoords.length >= 2) {
      L.polyline(DATA.routeCoords, { color: '#0F5146', weight: 5, opacity: 0.88, lineJoin: 'round' }).addTo(map);
      DATA.routeCoords.forEach(pt => bounds.push(pt));
    }

    if (DATA.alternateCoords && DATA.alternateCoords.length >= 2) {
      L.polyline(DATA.alternateCoords, { color: '#E06D3B', weight: 5, opacity: 0.92, dashArray: '10, 8' }).addTo(map);
      DATA.alternateCoords.forEach(pt => bounds.push(pt));
    }

    (DATA.markers || []).forEach(m => {
      const style = CAT_STYLE[m.category] || { color: '#0F5146', icon: '📍' };
      const bg = m.status === 'DONE' ? '#16794B' : style.color;
      const glyph = m.status === 'DONE' ? '✓' : style.icon;
      const icon = L.divIcon({
        className: '',
        html: '<div class="pin" style="background:' + bg + '">' + glyph + '</div>',
        iconSize: [30, 30],
        iconAnchor: [15, 15],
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
        html: '<div class="pin" style="background:#E06D3B;transform:scale(1.18)">⚡</div>',
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });
      L.marker([hp.lat, hp.lng], { icon: hIcon }).addTo(map)
        .bindPopup('<div class="popup-title">⚡ Đề xuất ADAPT: ' + hp.name + '</div>').openPopup();
      bounds.push([hp.lat, hp.lng]);
    }

    if (DATA.riderPosition) {
      const rp = DATA.riderPosition;
      const rIcon = L.divIcon({
        className: '',
        html: '<div class="rider-wrap"><div class="rider-pulse"></div><div class="rider-core">🏍️</div></div>',
        iconSize: [38, 38],
        iconAnchor: [19, 19],
      });
      L.marker([rp.lat, rp.lng], { icon: rIcon, zIndexOffset: 1000 }).addTo(map)
        .bindPopup('<div class="popup-title">🏍️ Vị trí hiện tại của bạn</div>');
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
