import { validatePublicPriceRelease } from './public-price-schema.mjs';
import { WHATSAPP_CONTACTS } from './public-portal-config.mjs';
import { calculateQuote, createWhatsAppQuoteUrl } from './public-price-calculator.mjs';
import { db, doc, getDoc, getDocs, collection, query, orderBy } from '../firebase-config.js';

const $ = (selector) => document.querySelector(selector);
const priceFields = {
  light8t20ft: 'خفيف 8 طن / 20 قدم',
  container40ft: 'حاوية 40 قدم',
  two20ft: '2 حاوية 20 قدم'
};
const state = { destinations: [], selectedDestination: null, map: null, egyptBounds: null, markerEntries: [], markerLayer: null, markerById: new Map() };
const money = new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 });
const containerLabels = priceFields;

$('#primaryWhatsAppLink').href = `https://wa.me/${WHATSAPP_CONTACTS.primary.number}`;
$('#primaryWhatsAppNumber').textContent = WHATSAPP_CONTACTS.primary.display;
$('#backupWhatsAppLink').href = `https://wa.me/${WHATSAPP_CONTACTS.backup.number}`;
$('#backupWhatsAppNumber').textContent = WHATSAPP_CONTACTS.backup.display;

function revealOnScroll() {
  const items = document.querySelectorAll('.reveal');
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || !('IntersectionObserver' in window)) {
    items.forEach((item) => item.classList.add('is-visible')); return;
  }
  const observer = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (!entry.isIntersecting) return;
      entry.target.classList.add('is-visible'); observer.unobserve(entry.target);
    });
  }, { threshold: 0.12, rootMargin: '0px 0px -36px 0px' });
  items.forEach((item) => observer.observe(item));
}

function bindNavigation() {
  const toggle = $('#menuToggle'); const nav = $('#siteNav');
  toggle.addEventListener('click', () => {
    const open = toggle.getAttribute('aria-expanded') !== 'true';
    toggle.setAttribute('aria-expanded', String(open)); nav.classList.toggle('is-open', open);
  });
  nav.addEventListener('click', (event) => {
    if (event.target.closest('a')) { nav.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
  });
  $('#backToTop').addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
  window.addEventListener('scroll', () => $('#backToTop').classList.toggle('is-visible', window.scrollY > 500), { passive: true });
}

function setPriceState(message, error = false) {
  $('#priceLoadState').textContent = message;
  $('#priceLoadState').classList.toggle('is-error', error);
}

function renderDestinationOptions() {
  const select = $('#destinationSelect'); select.replaceChildren(new Option('اختر الوجهة', ''));
  const suggestions = $('#publishedDestinationOptions');
  if (suggestions) suggestions.replaceChildren();
  for (const destination of state.destinations) select.add(new Option(destination.name, destination.destinationId));
  if (suggestions) {
    for (const destination of state.destinations) suggestions.append(new Option(destination.name, destination.name));
  }
  select.disabled = state.destinations.length === 0;
  if (!state.destinations.length) {
    select.replaceChildren(new Option('لا توجد وجهات منشورة حاليًا', ''));
    $('#calculatorHint').textContent = 'سيظهر السعر عند نشر وجهات معتمدة.';
  } else $('#calculatorHint').textContent = 'اختر الوجهة ونوع الحاوية لحساب السعر التقديري.';
  updateEstimate();
}

function updateEstimate() {
  const destination = state.destinations.find((item) => item.destinationId === $('#destinationSelect').value) || null;
  const field = $('#containerSelect').value;
  const quantity = Math.max(1, Math.min(99, Math.trunc(Number($('#quantityInput').value) || 1)));
  $('#quantityInput').value = String(quantity);
  state.selectedDestination = destination;
  const quote = calculateQuote(destination, field, quantity);
  const total = quote?.total ?? null;
  $('#totalPrice').textContent = total === null ? '—' : money.format(total);
  $('#resultDetails').textContent = destination ? `${destination.name} · ${priceFields[field]} · العدد ${new Intl.NumberFormat('ar-EG').format(quantity)}` : 'اختر وجهة ونوع الحاوية';
  const whatsappEnabled = Boolean(destination && total !== null);
  $('#whatsAppButton').disabled = !whatsappEnabled;
  $('#whatsAppButton').setAttribute('aria-disabled', String(!whatsappEnabled));
  $('#whatsAppStatus').textContent = whatsappEnabled
    ? `ستُفتح رسالة جاهزة إلى ${WHATSAPP_CONTACTS.primary.display}. لن تُرسل تلقائيًا.`
    : 'اختر وجهة منشورة لحساب السعر وتجهيز الرسالة.';
  showDestinationOnMap(destination);
}

function sendWhatsAppRequest() {
  const destination = state.selectedDestination;
  if (!destination) return;
  const field = $('#containerSelect').value;
  const quantity = Number($('#quantityInput').value);
  const quote = calculateQuote(destination, field, quantity);
  if (!quote) return;
  const url = createWhatsAppQuoteUrl({
    number: WHATSAPP_CONTACTS.primary.number, destinationName: destination.name,
    containerLabel: containerLabels[field], quantity: quote.quantity, total: quote.total
  });
  window.open(url, '_blank', 'noopener,noreferrer');
}

function selectDestination(destination, { scrollToCalculator = false } = {}) {
  $('#destinationSelect').value = destination.destinationId;
  updateEstimate();
  if (scrollToCalculator) $('#calculator').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

function showDestinationOnMap(destination) {
  if (!destination) {
    $('#mapSelectionStatus').textContent = 'اختر وجهة من الحاسبة أو علامة على الخريطة.';
    return;
  }
  const marker = state.markerById.get(destination.destinationId);
  if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lng)) {
    $('#mapSelectionStatus').textContent = `${destination.name}: لا توجد إحداثيات معتمدة لعرضها على الخريطة.`;
    return;
  }
  if (!state.map || !marker) {
    $('#mapSelectionStatus').textContent = `جارٍ إعداد موقع ${destination.name} على الخريطة.`;
    return;
  }
  $('#mapSelectionStatus').textContent = `موقع ${destination.name} ظاهر على الخريطة.`;
  state.map.setView([destination.lat, destination.lng], Math.max(state.map.getZoom(), 13));
  marker.openPopup();
}

function normalizeDestinationName(value) {
  return String(value || '').normalize('NFKD').replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').trim().toLocaleLowerCase('ar');
}

function searchPublishedDestination() {
  const query = normalizeDestinationName($('#mapDestinationSearch').value);
  if (!query) return;
  const destination = state.destinations.find((item) => normalizeDestinationName(item.name) === query)
    || state.destinations.find((item) => normalizeDestinationName(item.name).includes(query));
  if (!destination) {
    $('#mapSelectionStatus').textContent = 'لم نعثر على وجهة منشورة بهذا الاسم.';
    return;
  }
  if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lng)) {
    $('#mapSelectionStatus').textContent = `${destination.name}: لا توجد إحداثيات معتمدة لعرضها على الخريطة.`;
    selectDestination(destination);
    return;
  }
  selectDestination(destination);
}

function destinationPopup(destination) {
  const content = document.createElement('div'); content.className = 'map-popup';
  const image = document.createElement('img');
  image.className = 'map-popup-image';
  image.src = 'pictures/map%20icon.png';
  image.alt = '';
  image.width = 88;
  image.height = 81;
  const title = document.createElement('strong'); title.textContent = destination.name;
  const prices = document.createElement('div'); prices.className = 'map-popup-prices';
  for (const [field, label] of Object.entries(priceFields)) {
    const row = document.createElement('div');
    const priceLabel = document.createElement('span'); priceLabel.textContent = label;
    const price = document.createElement('b'); price.textContent = money.format(Number(destination[field]));
    row.append(priceLabel, price);
    prices.append(row);
  }
  const action = document.createElement('button'); action.type = 'button'; action.textContent = 'احسب السعر';
  action.addEventListener('click', () => {
    selectDestination(destination, { scrollToCalculator: true });
  });
  content.append(image, title, prices, action); return content;
}

function renderDestinationMarkers() {
  const { map, markerLayer, markerEntries } = state;
  if (!map || !markerLayer) return;
  markerLayer.clearLayers();
  const zoom = map.getZoom();
  if (zoom >= 12) {
    markerEntries.forEach(({ marker }) => markerLayer.addLayer(marker));
    return;
  }

  const remaining = new Set(markerEntries);
  const projected = new Map(markerEntries.map((entry) => [entry, map.project(entry.marker.getLatLng(), zoom)]));
  while (remaining.size) {
    const seed = remaining.values().next().value;
    remaining.delete(seed);
    const origin = projected.get(seed);
    const nearby = [seed];
    for (const entry of [...remaining]) {
      const point = projected.get(entry);
      if (Math.hypot(point.x - origin.x, point.y - origin.y) <= 48) {
        nearby.push(entry);
        remaining.delete(entry);
      }
    }
    if (nearby.length === 1) {
      markerLayer.addLayer(seed.marker);
      continue;
    }
    const groupBounds = L.latLngBounds(nearby.map(({ marker }) => marker.getLatLng()));
    const clusterIcon = L.divIcon({
      className: 'safatrans-marker-cluster',
      html: `<span>${nearby.length}</span>`,
      iconSize: [48, 48],
      iconAnchor: [24, 24]
    });
    const cluster = L.marker(groupBounds.getCenter(), {
      icon: clusterIcon,
      title: `${nearby.length} وجهات قريبة`,
      keyboard: true
    });
    cluster.on('click', () => map.fitBounds(groupBounds, { padding: [42, 42], maxZoom: 12 }));
    markerLayer.addLayer(cluster);
  }
}

async function initializeMap(destinations) {
  const map = L.map('egyptMap', { zoomControl: false, scrollWheelZoom: true, attributionControl: true });
  L.control.zoom({ position: 'bottomleft' }).addTo(map);
  state.map = map;
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
  }).addTo(map);
  const response = await fetch('assets/maps/egypt.geojson');
  if (!response.ok) throw new Error('تعذر تحميل خريطة مصر.');
  const boundary = await response.json();
  state.egyptBounds = L.geoJSON(boundary).getBounds();
  map.fitBounds(state.egyptBounds, { padding: [18, 18] });
  state.markerLayer = L.layerGroup().addTo(map);
  const destinationIcon = L.icon({
    iconUrl: 'pictures/map-icon-marker.png',
    iconSize: [64, 59],
    iconAnchor: [32, 51],
    popupAnchor: [0, -50],
    className: 'safatrans-destination-icon'
  });
  for (const destination of destinations) {
    if (!Number.isFinite(destination.lat) || !Number.isFinite(destination.lng)) continue;
    const marker = L.marker([destination.lat, destination.lng], { icon: destinationIcon, title: destination.name, alt: '' })
      .bindPopup(destinationPopup(destination), { maxWidth: 290, minWidth: 250, className: 'safatrans-map-popup' });
    marker.on('click', () => selectDestination(destination));
    state.markerEntries.push({ destination, marker });
    state.markerById.set(destination.destinationId, marker);
  }
  map.on('zoomend moveend', renderDestinationMarkers);
  renderDestinationMarkers();
  $('#mapEmptyMessage').hidden = state.markerEntries.length > 0;
  showDestinationOnMap(state.selectedDestination);
}

async function loadPublishedPrices() {
  let destinations = [];
  try {
    const controlSnapshot = await getDoc(doc(db, 'clientPriceControl', 'current'));
    if (!controlSnapshot.exists() || !controlSnapshot.data().activeVersionId) {
      state.destinations = []; renderDestinationOptions();
      setPriceState('لا توجد أسعار منشورة حاليًا. تواصل مع المكتب لمعرفة التفاصيل.');
    } else {
      const control = controlSnapshot.data();
      const version = Number(control.version);
      if (!Number.isInteger(version) || version < 1) throw new Error('مؤشر الإصدار المنشور غير صالح.');
      const snapshot = await getDocs(query(
        collection(db, 'publicClientPriceVersions', control.activeVersionId, 'destinations'),
        orderBy('name')
      ));
      destinations = snapshot.docs.map((item) => {
        const source = item.data();
        if (source.destinationId !== item.id) throw new Error('معرّف إحدى الوجهات لا يطابق مسارها.');
        if (Number(source.version) !== version) throw new Error('رقم إصدار إحدى الوجهات لا يطابق الإصدار النشط.');
        const destination = {
          destinationId: item.id,
          name: source.name,
          light8t20ft: source.light8t20ft,
          container40ft: source.container40ft,
          two20ft: source.two20ft,
          currency: source.currency
        };
        if ('lat' in source || 'lng' in source) { destination.lat = source.lat; destination.lng = source.lng; }
        return destination;
      });
      const publishedAt = typeof control.publishedAt === 'string'
        ? control.publishedAt
        : control.publishedAt?.toDate?.().toISOString();
      const release = {
        schemaVersion: 1, version, publishedAt,
        currency: control.currency, destinations
      };
      const errors = validatePublicPriceRelease(release);
      if (errors.length) throw new Error(errors.join(' '));
      state.destinations = destinations;
      renderDestinationOptions();
      setPriceState(`الأسعار المنشورة · الإصدار ${version} · ${new Intl.DateTimeFormat('ar-EG', { dateStyle: 'medium' }).format(new Date(publishedAt))}`);
    }
  } catch (error) {
    console.error('Public prices could not be loaded', error);
    state.destinations = []; renderDestinationOptions();
    setPriceState(`تعذر تحميل الأسعار المنشورة من Firestore: ${error.code || error.message || 'خطأ غير معروف'}. يمكنك التواصل مع المكتب هاتفيًا.`, true);
  }
  try { await initializeMap(destinations); }
  catch (mapError) {
    console.error('Map could not be loaded', mapError);
    $('#mapEmptyMessage').textContent = 'تعذر تحميل الخريطة الآن. يمكنك متابعة اختيار الوجهة وحساب السعر من القائمة.';
    $('#mapEmptyMessage').hidden = false;
    $('#mapSelectionStatus').textContent = 'الخريطة غير متاحة حاليًا.';
  }
}

bindNavigation(); revealOnScroll();
$('#whatsAppButton').addEventListener('click', sendWhatsAppRequest);
for (const id of ['destinationSelect', 'containerSelect', 'quantityInput']) $(`#${id}`).addEventListener('input', updateEstimate);
$('#decreaseQuantity').addEventListener('click', () => { $('#quantityInput').stepDown(); updateEstimate(); });
$('#increaseQuantity').addEventListener('click', () => { $('#quantityInput').stepUp(); updateEstimate(); });
$('#mapSearchButton').addEventListener('click', searchPublishedDestination);
$('#mapDestinationSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); searchPublishedDestination(); }
});
$('#mapResetButton').addEventListener('click', () => {
  if (!state.map) return;
  if (!state.egyptBounds) return;
  state.map.fitBounds(state.egyptBounds, { padding: [18, 18] });
  $('#mapSelectionStatus').textContent = 'عُرض نطاق جمهورية مصر العربية.';
});
loadPublishedPrices();
