// =====================================================================
//  UMDRIVENI — Google Maps adapter
//  Loaded only when GOOGLE_MAPS_KEY is set in config.js. It provides the
//  small set of map functions the app uses (the same names as Leaflet),
//  drawn with Google Maps instead, plus Google place search and addresses.
// =====================================================================
(function () {
  const g = google.maps;
  const LL = (p) => (Array.isArray(p) ? { lat: +p[0], lng: +p[1] } : { lat: +p.lat, lng: +p.lng });

  // light, calm map style to match the app
  const STYLE = [
    { elementType: 'geometry', stylers: [{ color: '#f2efe7' }] },
    { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
    { elementType: 'labels.text.fill', stylers: [{ color: '#6b6f6b' }] },
    { elementType: 'labels.text.stroke', stylers: [{ color: '#f7f5ef' }] },
    { featureType: 'poi', stylers: [{ visibility: 'off' }] },
    { featureType: 'poi.medical', stylers: [{ visibility: 'on' }] },
    { featureType: 'poi.school', stylers: [{ visibility: 'on' }] },
    { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#ffffff' }] },
    { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#e6dfcf' }] },
    { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#e4e0d5' }] },
    { featureType: 'water', stylers: [{ color: '#cfe0e3' }] },
    { featureType: 'landscape.natural', stylers: [{ color: '#e6ece0' }] },
    { featureType: 'transit', stylers: [{ visibility: 'off' }] },
  ];

  // HTML markers (keeps the app's own pin and car icons)
  class HtmlMarker extends g.OverlayView {
    constructor(pos, icon) {
      super();
      this.pos = LL(pos);
      this.icon = icon || { className: '', html: '', iconSize: [20, 20] };
      this.el = document.createElement('div');
      this.el.className = this.icon.className || '';
      this.el.innerHTML = this.icon.html || '';
      this.el.style.position = 'absolute';
      this.el.style.width = this.icon.iconSize[0] + 'px';
      this.el.style.height = this.icon.iconSize[1] + 'px';
    }
    onAdd() { this.getPanes().overlayMouseTarget.appendChild(this.el); }
    draw() {
      const p = this.getProjection()?.fromLatLngToDivPixel(new g.LatLng(this.pos));
      if (!p) return;
      this.el.style.left = p.x - this.icon.iconSize[0] / 2 + 'px';
      this.el.style.top = p.y - this.icon.iconSize[1] / 2 + 'px';
    }
    onRemove() { this.el.remove(); }
  }

  function wrapMarker(pos, opts = {}) {
    const m = new HtmlMarker(pos, opts.icon);
    const api = {
      _g: m,
      addTo(t) { (t._attach ? t._attach(api) : m.setMap(t._map)); return api; },
      setLatLng(p) { m.pos = LL(p); m.draw(); return api; },
      bindTooltip(text) { m.el.title = text; return api; },
      on(evt, fn) { if (evt === 'click') m.el.addEventListener('click', (e) => { e.stopPropagation(); fn(); }); return api; },
      remove() { m.setMap(null); return api; },
      _setMap(map) { m.setMap(map); },
    };
    return api;
  }

  function wrapShape(shape, boundsFn) {
    const api = {
      _g: shape,
      addTo(t) { (t._attach ? t._attach(api) : shape.setMap(t._map)); return api; },
      getBounds: boundsFn,
      remove() { shape.setMap(null); return api; },
      _setMap(map) { shape.setMap(map); },
    };
    return api;
  }

  const Lg = {
    map(el, opts = {}) {
      const gm = new g.Map(el, {
        center: { lat: -30.5243, lng: 27.3669 }, zoom: 14, styles: STYLE,
        disableDefaultUI: true, zoomControl: opts.zoomControl !== false, clickableIcons: false,
        gestureHandling: 'greedy', keyboardShortcuts: false,
      });
      const api = {
        _map: gm,
        setView(p, z) { gm.setCenter(LL(p)); if (z) gm.setZoom(z); return api; },
        invalidateSize() { g.event.trigger(gm, 'resize'); return api; },
        remove() { g.event.clearInstanceListeners(gm); el.innerHTML = ''; },
        on(evt, fn) {
          if (evt === 'click') gm.addListener('click', (e) => fn({ latlng: { lat: e.latLng.lat(), lng: e.latLng.lng() } }));
          if (evt === 'zoomend') gm.addListener('zoom_changed', () => fn());
          return api;
        },
        getZoom() { return gm.getZoom(); },
        fitBounds(b, o = {}) {
          const tl = o.paddingTopLeft || o.padding || [40, 40], br = o.paddingBottomRight || o.padding || [40, 40];
          gm.fitBounds(b, { top: tl[1], left: tl[0], bottom: br[1], right: br[0] });
          return api;
        },
      };
      return api;
    },
    tileLayer() { return { addTo() { return this; } }; },
    control: { zoom() { return { addTo() { return this; } }; } },
    divIcon(o) { return o; },
    marker: wrapMarker,
    circle(center, o = {}) {
      const c = new g.Circle({ center: LL(center), radius: o.radius, strokeColor: o.color, strokeWeight: o.weight || 1.5, strokeOpacity: 0.7,
        fillColor: o.fillColor || o.color, fillOpacity: o.fillOpacity ?? 0.03, clickable: false });
      return wrapShape(c, () => c.getBounds());
    },
    polyline(pts, o = {}) {
      const path = pts.map(LL);
      const pl = new g.Polyline({ path, strokeColor: o.color, strokeWeight: o.weight || 5, strokeOpacity: o.opacity ?? 0.95, clickable: false });
      return wrapShape(pl, () => { const b = new g.LatLngBounds(); path.forEach((p) => b.extend(p)); return b; });
    },
    layerGroup() {
      const items = new Set(); let map = null;
      const api = {
        addTo(t) { map = t._map; items.forEach((i) => i._setMap(map)); return api; },
        _attach(i) { items.add(i); if (map) i._setMap(map); },
        clearLayers() { items.forEach((i) => i._setMap(null)); items.clear(); return api; },
      };
      return api;
    },
  };
  window.L = Lg;

  // ---------- Google place search and street addresses
  let token = null;
  window.UMD_GOOGLE = {
    async search(q, s) {
      const { AutocompleteSuggestion, AutocompleteSessionToken } = await g.importLibrary('places');
      token = token || new AutocompleteSessionToken();
      const d = 0.15;
      const { suggestions } = await AutocompleteSuggestion.fetchAutocompleteSuggestions({
        input: q, sessionToken: token, region: 'za',
        locationRestriction: { south: s.center_lat - d, west: s.center_lng - d, north: s.center_lat + d, east: s.center_lng + d },
      });
      return (suggestions || []).filter((x) => x.placePrediction).slice(0, 6).map((x) => ({
        name: x.placePrediction.text.toString(),
        resolve: async () => {
          const place = x.placePrediction.toPlace();
          await place.fetchFields({ fields: ['location', 'displayName'] });
          token = null; // a pick ends the search session
          return { lat: place.location.lat(), lng: place.location.lng(), name: place.displayName || x.placePrediction.text.toString() };
        },
      }));
    },
    async address(p) {
      const { results } = await new g.Geocoder().geocode({ location: LL(p) });
      const r = results?.[0];
      if (!r) return null;
      const part = (t) => r.address_components.find((c) => c.types.includes(t))?.long_name;
      return [part('route') || part('premise') || part('point_of_interest') || part('sublocality'), part('locality') || part('sublocality') || 'Sterkspruit'].filter(Boolean).join(', ');
    },
  };
})();
