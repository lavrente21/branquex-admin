(() => {
  // src/lib/data/http/client.js
  const __m3 = (() => {

/** Cliente HTTP da API (Render). O URL vem de window.ERAZ_CONFIG.apiUrl (assets/js/config.js). */
class ApiError extends Error {
  constructor(status, code, details) {
    super(code);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const base = () => String(globalThis.ERAZ_CONFIG?.apiUrl ?? "").replace(/\/$/, "");

/** body: objeto (JSON) ou, com binary, um File/Blob/ArrayBuffer enviado tal e qual. */
async function request(method, path, { body, query, headers = {}, binary = false, timeoutMs = 20000 } = {}) {
  const root = base();
  if (!root) throw new ApiError(0, "api_not_configured");
  const url = new URL(root + path);
  for (const [k, v] of Object.entries(query ?? {})) if (v !== undefined && v !== null && v !== "") url.searchParams.set(k, String(v));
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { accept: "application/json", ...(body !== undefined && !binary ? { "content-type": "application/json" } : {}), ...headers },
      body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
      signal: ctl.signal,
      credentials: "omit"
    });
  } catch {
    throw new ApiError(0, "network");
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let json = null;
  if (text) { try { json = JSON.parse(text); } catch { json = null; } }
  if (!res.ok) throw new ApiError(res.status, json?.error ?? `http_${res.status}`, json?.details);
  return json;
}

/** 404 → null (para "não existe"); qualquer outro erro propaga. */
const orNull = (promise) => promise.catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });

/** Cache curta em memória (30 s) para leituras repetidas na mesma página. */
function memo(fn, ttlMs = 30000) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < ttlMs) return hit.p;
    const p = fn(...args);
    cache.set(key, { at: Date.now(), p });
    p.catch(() => cache.delete(key));
    return p;
  };
}

  return { get request() { return request; }, get memo() { return memo; }, get ApiError() { return ApiError; }, get orNull() { return orNull; } };
  })();

  // src/lib/session.js
  const __m2 = (() => {
const { ApiError, request } = __m3;
/**
 * Sessão do painel. Guardada em sessionStorage (termina ao fechar o separador).
 * O token de acesso é curto e renova-se sozinho com o token de renovação.
 */


const KEY = "eraz.admin.session";
let mem = null;
let refreshing = null;
let onExpired = () => {};

const read = () => {
  if (mem) return mem;
  try { mem = JSON.parse(sessionStorage.getItem(KEY) ?? "null"); } catch { mem = null; }
  return mem;
};
const write = (v) => {
  mem = v;
  try { if (v) sessionStorage.setItem(KEY, JSON.stringify(v)); else sessionStorage.removeItem(KEY); } catch { /* sem armazenamento */ }
};

const setOnExpired = (fn) => { onExpired = fn; };
const getUser = () => read()?.user ?? null;
const isSignedIn = () => Boolean(read()?.session?.accessToken);

async function login(email, password) {
  const r = await request("POST", "/auth/login", { body: { email, password } });
  write({ session: r.session, user: r.user });
  return r.user;
}

async function logout() {
  const s = read();
  write(null);
  if (s) await request("POST", "/auth/logout", { headers: { authorization: `Bearer ${s.session.accessToken}` } }).catch(() => {});
}

const expired = () => { write(null); onExpired(); return new ApiError(401, "session_expired"); };

function refresh() {
  if (refreshing) return refreshing;
  const s = read();
  if (!s) return Promise.reject(new ApiError(401, "unauthorized"));
  refreshing = request("POST", "/auth/refresh", { body: { refreshToken: s.session.refreshToken } })
    .then((r) => write({ session: r.session, user: r.user }))
    .finally(() => { refreshing = null; });
  return refreshing;
}

/** Pedido autenticado: renova o token se estiver a expirar e repete uma vez se a API responder 401. */
async function authedRequest(method, path, opts = {}) {
  let s = read();
  if (!s) throw expired();
  if (s.session.expiresAt * 1000 - Date.now() < 60000) {
    try { await refresh(); } catch { throw expired(); }
    s = read();
  }
  const withToken = (tok) => ({ ...opts, headers: { ...opts.headers, authorization: `Bearer ${tok}` } });
  try {
    return await request(method, path, withToken(s.session.accessToken));
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e;
    try { await refresh(); } catch { throw expired(); }
    return request(method, path, withToken(read().session.accessToken));
  }
}

/** Define a palavra-passe com o token do email de convite/recuperação (não cria sessão). */
const setPasswordWithToken = (token, password) =>
  request("POST", "/auth/set-password", { body: { password }, headers: { authorization: `Bearer ${token}` } });

const requestRecovery = (email) => request("POST", "/auth/recover", { body: { email } });

// Token do email de convite/recuperação: em memória (e em sessionStorage, se existir) até a palavra-passe ser definida.
const RKEY = "eraz.admin.recovery";
let recoveryMem = null;
const stashRecoveryToken = (token) => { recoveryMem = token; try { sessionStorage.setItem(RKEY, token); } catch { /* sem armazenamento */ } };
const peekRecoveryToken = () => { if (recoveryMem) return recoveryMem; try { return sessionStorage.getItem(RKEY); } catch { return null; } };
const clearRecoveryToken = () => { recoveryMem = null; try { sessionStorage.removeItem(RKEY); } catch { /* sem armazenamento */ } };

  return { get login() { return login; }, get logout() { return logout; }, get authedRequest() { return authedRequest; }, get setOnExpired() { return setOnExpired; }, get getUser() { return getUser; }, get isSignedIn() { return isSignedIn; }, get setPasswordWithToken() { return setPasswordWithToken; }, get requestRecovery() { return requestRecovery; }, get stashRecoveryToken() { return stashRecoveryToken; }, get peekRecoveryToken() { return peekRecoveryToken; }, get clearRecoveryToken() { return clearRecoveryToken; } };
  })();

  // src/lib/data/http/api.js
  const __m1 = (() => {
const { authedRequest } = __m2;
const { ApiError } = __m3;
/** Camada de dados do painel: tudo autenticado, tudo na API. As permissões reais são aplicadas no servidor. */



const orNull = (p) => p.catch((e) => { if (e instanceof ApiError && e.status === 404) return null; throw e; });
const enc = encodeURIComponent;

/**
 * Todos os pedidos passam por aqui: avisam a interface (evento "eraz:busy") para mostrar "a carregar / a guardar"
 * e, nas gravações, apagam a cache do snapshot.
 */
let snap = null;
const busy = (delta, write) => { try { window.dispatchEvent(new CustomEvent("eraz:busy", { detail: { delta, write } })); } catch { /* sem DOM */ } };
async function call(method, path, opts, silent = false) {
  const write = method !== "GET";
  if (write) snap = null;
  if (!silent) busy(1, write);
  try { return await authedRequest(method, path, opts); }
  finally { if (!silent) busy(-1, write); if (write) snap = null; }
}

/** O snapshot é pesado: pedidos simultâneos (menu + página) partilham o mesmo, e é reutilizado durante 8 s ou até haver uma gravação. */
const getAdminSnapshot = () => {
  if (snap && Date.now() - snap.at < 8000) return snap.p;
  const p = call("GET", "/admin/snapshot");
  const entry = { at: Date.now(), p }; snap = entry;
  p.catch(() => { if (snap === entry) snap = null; });
  return p;
};
const getSettings = () => call("GET", "/admin/settings");
const getPricing = () => call("GET", "/admin/pricing");
const getContent = () => call("GET", "/admin/content");
const saveSettings = (v) => call("PUT", "/admin/settings", { body: v });
const savePricing = (v) => call("PUT", "/admin/pricing", { body: v });
const saveContent = (v) => call("PUT", "/admin/content", { body: v });

const listAllVehicles = () => call("GET", "/admin/vehicles");
const getVehicle = (id) => orNull(call("GET", `/admin/vehicles/${enc(id)}`));
const saveVehicle = (v) => call("POST", "/admin/vehicles", { body: v });
const setVehiclePublished = (id, published) => call("PATCH", `/admin/vehicles/${enc(id)}/published`, { body: { published } });
const setVehicleArchived = (id, archived) => call("PATCH", `/admin/vehicles/${enc(id)}/archived`, { body: { archived } });
const saveDocument = (d) => call("POST", "/admin/vehicle-documents", { body: d });
const deleteDocument = (id) => call("DELETE", `/admin/vehicle-documents/${enc(id)}`);
const addBlock = (b) => call("POST", "/admin/vehicle-blocks", { body: b });
const removeBlock = (id) => call("DELETE", `/admin/vehicle-blocks/${enc(id)}`);

const createBookingManual = (input) => call("POST", "/admin/bookings", { body: input });
const getBooking = (ref) => orNull(call("GET", `/admin/bookings/${enc(ref)}`));
const transitionBooking = (ref, to, opts = {}) =>
  call("POST", `/admin/bookings/${enc(ref)}/transition`, { body: { to, reason: opts.reason, overrideReason: opts.overrideReason } });
const addInternalNote = (ref, text) => call("POST", `/admin/bookings/${enc(ref)}/notes`, { body: { text } });
const markBookingRead = (ref) => call("POST", `/admin/bookings/${enc(ref)}/read`, { body: {} }, true); // em segundo plano: sem «A processar»
const assignDriver = (ref, name) => call("PUT", `/admin/bookings/${enc(ref)}/driver`, { body: { name } });

const saveCustomer = (c) => call("POST", "/admin/customers", { body: c });
const setCustomerArchived = (id, archived) => call("PATCH", `/admin/customers/${enc(id)}/archived`, { body: { archived } });

const registerPayment = (p) => call("POST", "/admin/payments", { body: p });
const editPayment = (id, patch, reason) => call("PATCH", `/admin/payments/${enc(id)}`, { body: { patch, reason } });
const saveInspection = (i) => call("POST", "/admin/inspections", { body: i });

const listUsers = () => call("GET", "/admin/users");
const inviteUser = (u) => call("POST", "/admin/users", { body: u });
const updateUser = (id, patch) => call("PATCH", `/admin/users/${enc(id)}`, { body: patch });

// Ficheiros (validados pelo conteúdo no servidor)
const upload = (path, file, query) => call("POST", path, { body: file, binary: true, headers: { "content-type": file.type }, query });
const uploadVehicleImage = (file) => upload("/admin/uploads/vehicle-image", file);
const uploadContentImage = (file) => upload("/admin/uploads/content-image", file);
const uploadBookingFile = (ref, file) => upload("/admin/uploads/booking-file", file, { ref });
const uploadDocumentFile = (id, file) => upload(`/admin/vehicle-documents/${enc(id)}/file`, file, { name: file.name });
const getFileUrl = async (bucket, path) => (await call("GET", "/admin/files/url", { query: { bucket, path } })).url;

  return { get getAdminSnapshot() { return getAdminSnapshot; }, get getSettings() { return getSettings; }, get getPricing() { return getPricing; }, get getContent() { return getContent; }, get saveSettings() { return saveSettings; }, get savePricing() { return savePricing; }, get saveContent() { return saveContent; }, get listAllVehicles() { return listAllVehicles; }, get getVehicle() { return getVehicle; }, get saveVehicle() { return saveVehicle; }, get setVehiclePublished() { return setVehiclePublished; }, get setVehicleArchived() { return setVehicleArchived; }, get saveDocument() { return saveDocument; }, get deleteDocument() { return deleteDocument; }, get addBlock() { return addBlock; }, get removeBlock() { return removeBlock; }, get createBookingManual() { return createBookingManual; }, get getBooking() { return getBooking; }, get transitionBooking() { return transitionBooking; }, get addInternalNote() { return addInternalNote; }, get markBookingRead() { return markBookingRead; }, get assignDriver() { return assignDriver; }, get saveCustomer() { return saveCustomer; }, get setCustomerArchived() { return setCustomerArchived; }, get registerPayment() { return registerPayment; }, get editPayment() { return editPayment; }, get saveInspection() { return saveInspection; }, get listUsers() { return listUsers; }, get inviteUser() { return inviteUser; }, get updateUser() { return updateUser; }, get uploadVehicleImage() { return uploadVehicleImage; }, get uploadContentImage() { return uploadContentImage; }, get uploadBookingFile() { return uploadBookingFile; }, get uploadDocumentFile() { return uploadDocumentFile; }, get getFileUrl() { return getFileUrl; } };
  })();

  // src/lib/brand.js
  const __m4 = (() => {

/** Identidade ERAZ: a águia (vetor) e o nome. A águia usa `currentColor`: branca sobre fundo escuro, preta sobre claro. */
const EAGLE_PATH = "M3640 6294 c-19 -2 -80 -9 -135 -15 -798 -83 -1606 -423 -2322 -978 -314 -243 -447 -548 -282 -645 33 -19 33 -19 8 -29 -232 -92 -326 -191 -337 -356 -5 -75 -5 -75 -73 -158 -611 -747 -576 -1487 103 -2198 86 -90 86 -90 108 -70 45 40 44 51 -5 102 -95 99 -138 354 -95 561 88 430 618 887 1343 1159 353 132 734 210 1364 278 189 20 205 27 136 60 -61 29 -513 10 -943 -40 -241 -28 -444 -11 -609 51 -163 62 -222 52 -144 -23 75 -73 82 -132 22 -192 -53 -53 -127 -62 -211 -26 -16 6 -18 1 -18 -42 0 -122 -53 -211 -167 -281 -343 -212 -522 -371 -705 -627 -154 -214 -186 -489 -86 -724 28 -66 18 -60 -59 36 -515 640 -494 1267 63 1943 78 94 78 94 75 162 -8 180 160 292 521 349 78 12 78 12 78 60 l0 49 -95 0 c-268 0 -314 74 -170 276 219 307 893 736 1525 972 1015 379 2186 332 3092 -124 83 -42 78 -42 106 6 l22 40 -67 34 c-356 178 -787 308 -1217 367 -144 20 -715 36 -826 23z M4202 5804 c3 -2 104 -24 224 -49 965 -196 1660 -463 2186 -840 136 -97 136 -89 4 52 -406 429 -1009 692 -1816 792 -192 24 -608 55 -598 45z M3160 5616 c-262 -79 -432 -181 -680 -406 -308 -281 -493 -406 -587 -398 -49 4 -54 28 -17 83 41 64 113 110 267 173 45 19 34 36 -20 28 -125 -16 -249 -112 -333 -256 -110 -190 -191 -247 -385 -270 -153 -18 -254 -58 -353 -138 -59 -48 -53 -52 78 -57 178 -6 349 -52 459 -123 83 -54 132 -61 228 -33 96 28 110 27 190 -13 146 -73 223 -86 363 -62 221 38 445 131 758 314 252 147 490 227 743 251 110 11 139 17 139 32 0 26 -56 24 -293 -11 -223 -32 -306 -63 -727 -268 -491 -239 -659 -279 -825 -196 -95 47 -95 47 185 128 94 27 129 71 39 48 -117 -30 -285 42 -376 160 -54 71 -52 80 29 107 56 19 66 26 76 55 23 63 97 67 122 5 17 -41 -4 -79 -55 -96 -22 -7 -46 -15 -52 -18 -22 -7 6 -52 42 -70 19 -8 60 -15 94 -15 201 0 315 208 199 363 -14 18 -28 37 -32 44 -7 13 100 68 204 104 142 50 456 95 910 128 282 21 366 39 333 72 -24 24 -83 26 -205 8 -167 -24 -342 -37 -668 -49 -151 -6 -298 -13 -326 -16 -71 -8 -75 6 -20 71 100 116 231 192 469 271 201 66 224 110 27 50z M4760 5297 c3 -3 73 -31 155 -62 1163 -446 1956 -1064 2257 -1760 56 -129 58 -127 19 21 -241 914 -1044 1533 -2311 1779 -47 9 -94 19 -105 22 -11 3 -18 3 -15 0z M3665 5089 c-49 -5 -216 -28 -370 -51 -241 -36 -302 -41 -438 -41 -156 1 -158 0 -151 -21 3 -11 15 -49 26 -84 29 -90 22 -176 -20 -266 -40 -85 -51 -89 212 88 417 280 574 331 1025 331 254 0 254 0 197 17 -118 36 -285 45 -481 27z M4982 4680 c-241 -43 -494 -121 -841 -259 -327 -130 -538 -191 -711 -206 -99 -9 -140 -22 -140 -45 0 -35 43 -50 142 -50 188 -1 264 -32 255 -107 -6 -53 -13 -52 148 -4 633 190 1623 204 2303 33 62 -15 112 -26 112 -24 0 10 -169 79 -284 117 -454 149 -983 169 -1875 71 -141 -16 -149 -14 -106 20 252 205 873 418 1218 418 156 0 173 5 105 36 -56 25 -185 25 -326 0z M1132 4228 c-31 -31 -5 -54 113 -97 102 -37 169 -72 267 -139 72 -48 84 -49 74 -5 -28 115 -389 306 -454 241z M4535 3949 c-643 -61 -1840 -357 -2390 -591 -184 -78 -525 -262 -525 -283 0 -2 177 68 392 155 706 284 1055 385 1588 459 1039 144 1840 51 2445 -285 683 -379 983 -857 891 -1418 -19 -117 -18 -122 24 -61 181 264 212 649 75 934 -298 619 -937 1008 -1789 1090 -127 13 -579 12 -711 0z M2936 3819 c-812 -175 -1518 -508 -1969 -929 -126 -118 -214 -278 -174 -317 23 -24 66 3 202 123 562 498 1147 819 1915 1050 85 25 172 53 192 61 89 36 -20 44 -166 12z M3865 3515 c-390 -37 -812 -114 -1255 -230 -237 -63 -540 -151 -549 -161 -3 -4 2 -4 12 -1 37 14 512 107 714 141 542 91 888 120 1337 113 759 -12 1094 -131 1607 -574 669 -579 812 -1137 443 -1732 l-27 -45 29 21 c17 12 76 68 132 125 393 397 478 799 266 1248 -274 580 -901 964 -1769 1086 -162 23 -740 28 -940 9z M3017 3150 c-165 -12 -443 -39 -562 -54 -100 -13 -100 -13 115 -15 1420 -9 2112 -277 2582 -1001 390 -601 327 -1422 -137 -1780 -72 -55 -67 -57 36 -14 445 187 719 436 835 759 191 535 -22 1222 -498 1608 -329 266 -721 411 -1308 483 -155 19 -861 28 -1063 14z M2590 2913 c396 -284 555 -642 555 -1248 -1 -691 -193 -999 -624 -999 -129 0 -124 -8 33 -48 359 -91 708 201 786 657 110 646 -108 1228 -579 1543 -85 57 -232 138 -171 95z M3160 2829 c25 -21 103 -79 174 -126 158 -108 214 -156 286 -253 188 -254 330 -749 316 -1100 -26 -656 -258 -1086 -679 -1257 l-82 -33 70 0 c380 0 661 295 850 890 36 115 36 115 36 325 0 767 -250 1198 -902 1554 -100 54 -130 54 -69 0z M3995 2545 c130 -113 165 -148 229 -221 425 -486 549 -1215 294 -1733 -77 -157 -212 -312 -349 -401 -63 -42 -63 -42 -26 -36 205 37 454 217 571 413 363 613 8 1636 -684 1972 -63 31 -64 31 -35 6z";
const SPRITE = `<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false"><symbol id="eraz-eagle" viewBox="0 0 727 636"><g transform="translate(0,636) scale(.1,-.1)"><path fill="currentColor" d="${EAGLE_PATH}"/></g></symbol></svg>`;

/** Escreve a águia uma só vez no <body>; o resto da página reutiliza-a com <use>. */
function installBrandSprite(doc = document) {
  if (!doc.getElementById("eraz-eagle")) doc.body.insertAdjacentHTML("afterbegin", SPRITE);
}
const eagleIcon = () => '<svg class="brand-eagle" viewBox="0 0 727 636" aria-hidden="true" focusable="false"><use href="#eraz-eagle"/></svg>';
/** "ERAZ" com AZ a vermelho e, por baixo, a legenda (por omissão "RENT A CAR"). */
const wordmark = (sub = "RENT A CAR") => `<span class="brand-text"><span class="bt-word">ER<span class="bt-az">AZ</span></span><span class="bt-sub">${sub}</span></span>`;

  return { get installBrandSprite() { return installBrandSprite; }, get EAGLE_PATH() { return EAGLE_PATH; }, get eagleIcon() { return eagleIcon; }, get wordmark() { return wordmark; } };
  })();

  // src/lib/en.js
  const __m6 = (() => {

const en = {
  brand: { homeLabel: "ERAZ Rent a Car \u2014 Home", slogan: "Eagle vision" },
  nav: {
    home: "Home",
    vehicles: "Vehicles",
    services: "Services",
    about: "About us",
    contacts: "Contact",
    book: "Book a vehicle",
    requestBooking: "Request a booking",
    status: "Request status",
    faq: "FAQ",
    terms: "Terms",
    privacy: "Privacy",
    language: "Language",
    lang: { pt: "Portugu\xEAs", en: "English" },
    skip: "Skip to content", noscript: "This site needs JavaScript to be enabled.",
    main: "Main navigation",
    mobile: "Mobile navigation",
    openMenu: "Open menu",
    closeMenu: "Close menu"
  },
  footer: {
    brandName: "ERAZ RENT A CAR",
    tagline: "Car rental with or without a driver. Official contact details and fleet will be published once confirmed by the company.",
    navigation: "NAVIGATION",
    location: "LOCATION",
    legal: "LEGAL",
    contactsLink: "Contacts",
    link: {
      vehicles: "Vehicles",
      services: "Services",
      business: "Businesses",
      faq: "Frequently asked questions",
      status: "Check a request",
      terms: "Terms and conditions",
      privacy: "Privacy policy"
    },
    rights: "© {year} ERAZ Rent a Car. All rights reserved."
  },
  band: {
    eyebrow: "GET IN TOUCH",
    title: "Let's find the right solution for you.",
    cta: "Contact us"
  },
  common: {
    processing: "Processing\u2026",
    loading: "Loading\u2026",
    error: "Something went wrong. Please try again.",
    retry: "Try again",
    whatsapp: "WhatsApp",
    clear: "Clear",
    search: "Search",
    all: "All",
    none: "Nothing to show.",
    new: "New",
    back: "Back",
    save: "Save",
    saved: "Changes applied (in memory only).",
    cancel: "Cancel",
    create: "Create",
    add: "Add",
    edit: "Edit",
    remove: "Remove",
    archive: "Archive",
    restore: "Restore",
    actions: "Actions",
    up: "Move up",
    down: "Move down",
    previous: "Previous",
    next: "Next",
    pagination: "Pagination",
    pageOf: "Page {page} of {pages}",
    results: "{n} results",
    exportCsv: "Export CSV"
  },
  validation: {
    required: "Required field.",
    tooLong: "Text is too long.",
    phone: "Enter a valid phone number (+244 or 9 digits).",
    email: "Enter a valid e-mail address.",
    date: "Invalid date.",
    pickupPast: "Pick-up cannot be in the past.",
    returnAfterPickup: "Return must be after pick-up.",
    minDays: "Duration is below the minimum allowed.",
    maxDays: "Duration is above the maximum allowed.",
    termsRequired: "You must accept the terms.",
    spam: "Invalid request.",
    passwordMin: "Password must be at least 10 characters.",
    passwordMatch: "Passwords do not match.",
    number: "Enter a valid number.",
    positive: "Enter a positive value.",
    year: "Enter a 4-digit year.",
    fuel: "Enter a value between 0 and 100."
  },
  status: {
    pending: "Pending",
    in_review: "Under review",
    confirmed: "Confirmed",
    in_progress: "In progress",
    completed: "Completed",
    cancelled: "Cancelled",
    rejected: "Rejected"
  },
  seo: {
    home: {
      title: "ERAZ Rent a Car | Car rental",
      description: "Car rental. Browse vehicles and send your booking request to the ERAZ team."
    },
    vehicles: {
      title: "Vehicles | ERAZ Rent a Car",
      description: "Browse the vehicles available for rent."
    },
    vehicle: {
      title: "Vehicle | ERAZ Rent a Car",
      description: "Features, price and booking request for this vehicle."
    },
    book: {
      title: "Request a booking | ERAZ Rent a Car",
      description: "Send your vehicle booking request. The team reviews and confirms it manually."
    },
    status: {
      title: "Request status | ERAZ Rent a Car",
      description: "Check the status of your request with your reference and phone number."
    },
    services: {
      title: "Services | ERAZ Rent a Car",
      description: "Car rental and direct service from the ERAZ team."
    },
    business: {
      title: "Business | ERAZ Rent a Car",
      description: "Mobility for companies: ask ERAZ for a proposal."
    },
    about: {
      title: "About us | ERAZ Rent a Car",
      description: "Get to know ERAZ Rent a Car."
    },
    contacts: {
      title: "Contact | ERAZ Rent a Car",
      description: "Contact details for ERAZ Rent a Car."
    },
    faq: {
      title: "FAQ | ERAZ Rent a Car",
      description: "Answers to common questions about renting a vehicle."
    },
    terms: {
      title: "Terms | ERAZ Rent a Car",
      description: "Terms and conditions of the service."
    },
    privacy: {
      title: "Privacy | ERAZ Rent a Car",
      description: "How we handle your personal data."
    }
  },
  notfound: {
    title: "Page not found",
    text: "The page you are looking for does not exist or has been moved.",
    home: "Go to home"
  },
  error: {
    title: "This page didn't load",
    text: "Something went wrong on our side. You can refresh the page or go back home."
  },
  whatsapp: {
    greeting: "Hello! I would like to rent a vehicle. Could you help me with availability and price?",
    greetingDriver: "Hello! I would like to rent a vehicle with a driver. Could you help me with availability and price?",
    ref: "Reference",
    vehicle: "Vehicle",
    pickup: "Pick-up",
    return: "Return"
  },
  message: { intro: "Hello! I just sent a booking request on the ERAZ website:" },
  home: {
    slides: {
      label: "Some of our vehicles",
      of: "{n} of {total}",
      prev: "Previous vehicle", next: "Next vehicle", goTo: "Show vehicle {n}",
      pause: "Pause vehicle rotation", play: "Resume vehicle rotation",
      coaster: { name: "Toyota Coaster", tag: "Transfers and groups", alt: "White Toyota Coaster minibus" },
      rover: { name: "Range Rover", tag: "Weddings and events", alt: "Black Range Rover decorated with flowers for a wedding" }
    },
    eyebrow: "ERAZ RENT A CAR",
    title: "The right mobility for every destination.",
    text: "Car rental for anyone looking for a simple way to get around. Choose what you need and talk directly to ERAZ.",
    heroAlt: "ERAZ Rent a Car vehicles",
    seeVehicles: "See vehicles",
    search: {
      eyebrow: "YOUR NEXT STEP",
      title: "Find the ideal vehicle.",
      note: "Availability is confirmed by the team."
    },
    fleet: { eyebrow: "VEHICLES", title: "Meet our fleet", all: "See all" },
    how: { eyebrow: "HOW IT WORKS", title: "Simple, from start to finish." },
    steps: {
      choose: { title: "Choose a vehicle", text: "Tell us what kind of vehicle you need." },
      send: { title: "Send your request", text: "Give us the dates and the place you want." },
      confirm: {
        title: "Confirm the details",
        text: "The team confirms availability and details with you."
      },
      pickup: { title: "Pick up the vehicle", text: "Arrange the pick-up with the team." }
    },
    business: {
      eyebrow: "FOR BUSINESS",
      title: "Mobility for your business.",
      text: "Need to organise staff travel, meetings or operations? Share your company's needs with ERAZ and ask for a tailored proposal.",
      cta: "Talk to ERAZ"
    },
    why: {
      eyebrow: "WHY ERAZ",
      title: "A choice designed around your mobility.",
      direct: {
        tag: "CONTACT",
        title: "Direct service",
        text: "Talk to the team to clarify what you need before deciding."
      },
      simple: {
        tag: "PROCESS",
        title: "Simple request",
        text: "Give us the dates, the place and the type of vehicle you need."
      }
    }
  },
  form: {
    vehicle: "Vehicle",
    anyVehicle: "No preference",
    pickupAt: "Pick-up (date and time)",
    returnAt: "Return (date and time)",
    pickupLocation: "Pick-up location",
    returnLocation: "Return location",
    select: "Select\u2026",
    name: "Name",
    phone: "Phone / WhatsApp",
    email: "E-mail",
    emailOptional: "E-mail (optional)",
    notes: "Notes",
    terms: "I have read and accept the",
    continue: "Continue",
    quickNote: "This sends nothing: it takes you to the full form.",
    submit: "Prepare request",
    sending: "Processing\u2026",
    submitNote: "Sending a request never means a confirmed booking. The team reviews and confirms manually.",
    copy: "Copy message",
    newRequest: "New request",
    notConfirmed: "This request is not a confirmed booking: the team reviews and confirms it manually.",
    sent: {
      title: "Request received",
      text: "We received your request with reference {ref}. Keep it to check the status. The team will review it and contact you to confirm."
    },
    availability: {
      free: "Available on these dates. ",
      busy: "Not available on these dates. ",
      busyVehicle: "This vehicle is already booked on these dates. Choose other dates or see the alternatives.",
      busyDriver: "No driver is available on these dates. Please choose other dates.",
      indicative: "The request is only reserved once confirmed by our team."
    },
    estimate: {
      title: "Estimate, subject to confirmation",
      days: "Days",
      subtotal: "Subtotal",
      discount: "Discount",
      fees: "Delivery/collection fees",
      total: "Estimated total",
      deposit: "Deposit",
      disclaimer: "Estimate, subject to confirmation. The final amount is set by the team."
    },
    alternatives: "Similar vehicles free on these dates:"
  },
  vehicles: {
    eyebrow: "VEHICLES / ERAZ",
    title: "Find the right vehicle.",
    description: "Browse the vehicles published by ERAZ and request your booking.",
    empty: {
      title: "Fleet in preparation",
      text: "No vehicles have been published yet. Tell us the dates and the type of vehicle you need and we will prepare your request.",
      cta: "Prepare request"
    },
    noResults: { title: "No results", text: "No vehicle matches the selected filters." },
    count: "{n} vehicles found",
    filter: {
      search: "Make or model",
      category: "Category",
      transmission: "Transmission",
      seats: "Seats",
      maxPrice: "Max price / day",
      all: "All"
    }
  },
  vehicle: {
    from: "From",
    perDay: "day",
    onRequest: "Price on request",
    onRequestNote: "The team will send you the price once your request is received.",
    view: "View details",
    seatsCount: "{n} seats",
    year: "Year",
    seats: "Seats",
    fuel: "Fuel",
    dailyRate: "Daily rate",
    deposit: "Deposit",
    photo: "Photo {n}",
    transmission: { label: "Transmission", manual: "Manual", automatic: "Automatic" },
    rates: {
      title: "Rates by duration and season",
      tier: "From {days} days: {pct}% discount",
      seasonal: "{label} ({from} to {to}): rate \xD7{mult}"
    },
    conditions: "Conditions",
    requestTitle: "Request this vehicle",
    whatsapp: "Chat on WhatsApp",
    nextSteps: {
      title: "Next steps",
      "1": "Send your request with the dates you want.",
      "2": "The team reviews it and confirms availability.",
      "3": "Arrange pick-up and payment directly with the team."
    },
    notFound: {
      title: "Vehicle not found",
      text: "This vehicle does not exist or is no longer available for requests."
    },
    backToList: "See vehicles"
  },
  book: {
    eyebrow: "BOOKING / ERAZ",
    title: "Tell us what you need.",
    description: "Fill in your trip details. Sending a request does not confirm the booking: the team reviews and confirms it."
  },
  lookup: {
    eyebrow: "REQUEST / ERAZ",
    title: "Your request status",
    description: "Enter the request reference and the phone number you used.",
    ref: "Reference",
    submit: "Check",
    notFound: {
      title: "Request not found",
      text: "Check the reference and phone number and try again."
    },
    status: "Status",
    reason: "Reason"
  },
  services: {
    eyebrow: "SERVICES / ERAZ",
    title: "Mobility made simple.",
    description: "A direct way to request a vehicle and talk through your needs with the team.",
    rental: {
      title: "Car rental",
      text: "Tell us the period and type of vehicle you want. The team can explain the available options."
    },
    support: {
      title: "Personal service",
      text: "Explain what you need and get guidance directly from ERAZ before confirming the details."
    },
    business: {
      title: "Business requests",
      text: "If you need mobility for professional travel, get in touch to discuss possibilities, subject to confirmation."
    }
  },
  business: {
    eyebrow: "BUSINESS",
    title: "Mobility for your business.",
    description: "Share your company's needs and ask for a proposal.",
    fallback: "Contact ERAZ to learn about the business conditions available, subject to confirmation."
  },
  about: {
    eyebrow: "ABOUT US / ERAZ",
    title: "Mobility. Trust. Service.",
    description: "Get to know ERAZ Rent a Car and get in touch to find the vehicle that suits your needs.",
    heading: "About ERAZ Rent a Car",
    imageAlt: "Illustrative car photo",
    fallback: "This page will be completed with the history, team and institutional information confirmed by the company."
  },
  contacts: {
    eyebrow: "CONTACT / ERAZ",
    title: "Let's talk about your next trip.",
    description: "Tell us the type of vehicle and the dates you need.",
    find: "Find ERAZ.",
    none: "Official contact channels will be published once confirmed.",
    address: "ADDRESS",
    phone: "PHONE",
    email: "E-MAIL",
    hours: "OPENING HOURS",
    requests: {
      eyebrow: "BOOKING REQUESTS",
      title: "Start with your request.",
      text: "Give us the dates, the pick-up place and what you are looking for.",
      cta: "Prepare request"
    }
  },
  faq: {
    title: "Frequently asked questions",
    description: "Answers to the most common questions.",
    empty: {
      title: "No questions published yet",
      text: "Frequently asked questions will be published by the team."
    }
  },
  legal: {
    eyebrow: "LEGAL INFORMATION",
    terms: { title: "Terms and conditions" },
    privacy: { title: "Privacy policy" },
    intro: "Legal information from ERAZ Rent a Car.",
    empty: {
      title: "Content to be published",
      text: "The text will be provided or approved by ERAZ."
    }
  },
  roles: {
    superadmin: "Super administrator",
    admin: "Administrator",
    attendant: "Attendant",
    finance: "Finance"
  },
  fleetState: {
    available: "Available",
    rented: "Rented",
    maintenance: "In maintenance",
    unavailable: "Unavailable",
    draft: "Not published",
    archived: "Archived"
  },
  docType: {
    insurance: "Insurance",
    inspection: "Inspection",
    registration: "Registration",
    other: "Other"
  },
  docState: { valid: "Valid", expiring: "Expiring", expired: "Expired" },
  paymentType: {
    rental: "Rental payment",
    deposit_in: "Deposit received",
    deposit_out: "Deposit returned",
    extra: "Penalty/extra charged"
  },
  paymentMethod: {
    tpa: "Card terminal (TPA)",
    transfer: "Bank transfer",
    cash: "Cash",
    multicaixa_express: "Multicaixa Express",
    other: "Other"
  },
  ext: {
    busyFormTitle: "Dates already taken for this vehicle",
    waFloatLabel: "Chat with us on WhatsApp",
    waFloatText: "WhatsApp",
    waMessage: "Ready-made WhatsApp message",
    waMessageHint: "Text the customer sees already written when WhatsApp opens. If left empty, a default message is used. The vehicle name, dates and reference are added automatically when available.",
    driverMandatoryTitle: "All vehicles are rented with an ERAZ driver",
    driverMandatoryText: "We do not rent vehicles for self-driving: every rental comes with an ERAZ driver.",
    driverMandatoryRate: "Driver: {rate} per hour, minimum {min} h per day, added to the vehicle's daily rate.",
    driverMandatoryIncluded: "Driver included in the price. Tell us below how many hours per day you need (minimum {min} h).",
    driverBadge: "With ERAZ driver", driverRow: "Driving", driverRowValue: "Always with an ERAZ driver",
    driverIncluded: "ERAZ driver", driverIncludedValue: "Included",
    foreignNoteDriver: "On delivery we will ask for your passport or another identity document.",
    driverMandatoryLabel: "ERAZ driver mandatory on every rental",
    driverMandatoryHint: "When on, customers cannot request vehicles without a driver (the server enforces it too).",
    driverCapacity: "Number of drivers (0 = no limit)",
    driverCapacityHint: "With a number set, rentals beyond that capacity in the same period are neither accepted nor confirmed.",
    wholeDay: "Block the whole day",
    wholeDayHint: "A vehicle booked on a day is unavailable that whole day (00:00 to 24:00, local time). Off: only the rental hours plus preparation are blocked. Bookings already confirmed keep the mode they were confirmed under.",
    service: "Service type", selfDrive: "Self-drive", withDriver: "With driver", driverHours: "Driver hours per day",
    driverRate: "Driver: {rate} per hour (minimum {min} h per day).", driverHoursInvalid: "Enter the hours per day (company minimum, maximum 14).",
    estimateDriver: "Driver ({hours} h/day × {days} day(s))", foreign: "I am a foreign visitor / not resident in Angola", nationality: "Nationality",
    foreignNote: "At pick-up we will ask for your passport and driving licence (and an international permit, if applicable).", waContinue: "Continue on WhatsApp",
    waService: "Service", busyTitle: "Already booked periods", busyNone: "No booked periods recorded at the moment.", busyNote: "This vehicle cannot be requested on these dates.",
    driverPanel: "Driver", driverName: "Assigned driver", driverUnassigned: "Not assigned", hoursPerDay: "h/day",
    hourlyRate: "Driver hourly rate (Kz). 0 = included in the price", minHours: "Minimum hours per day", staleHours: "Alert pending requests after (hours)",
    stale: "{n} pending request(s) for more than {h} h — reply to the customer.", seePending: "View bookings",
    depositTitle: "Deposit", depositRequired: "Deposit required", depositReceived: "Received", depositReturned: "Returned", depositHeld: "Held by the company",
    dep: { pending: "To be received", held: "Received (held)", returned: "Returned", withheld: "Partly returned (withheld)" },
    withholdNote: "Refund is lower than the amount held: state the reason (damage, fines, etc.) in the note.",
    docType: "Document type", bi: "ID card (BI)", passport: "Passport", licenseCountry: "Driving licence country", intlPermit: "International permit (no.)", accommodation: "Accommodation in Angola",
    contractTemplate: "Contract template", contractHint: "Paste the company template. Automatic fields: {{referencia}} {{cliente}} {{telefone}} {{viatura}} {{levantamento}} {{devolucao}} {{total}} {{caucao}} {{servico}} {{motorista}}.",
    contractEmpty: "Contract template not loaded yet (Content). Only the booking sheet is shown.", lessor: "The company", lessee: "The customer"
  },
  admin: {
    signedInAs: "Signed in as",
    logout: "Sign out",
    sessionExpired: "Your session expired. Please sign in again.",
    notifications: "Notifications: {n} unread",
    noAccess: {
      title: "No access",
      text: "Your role has no permission for this section."
    },
    nav: {
      label: "Admin navigation",
      dashboard: "Dashboard",
      bookings: "Bookings",
      calendar: "Calendar",
      fleet: "Fleet",
      inspections: "Check-out / check-in",
      customers: "Customers",
      pricing: "Pricing & conditions",
      payments: "Payments",
      content: "Content",
      reports: "Reports",
      users: "Users"
    },
    login: {
      title: "Sign in to the admin",
      password: "Password",
      submit: "Sign in",
      busy: "Signing in\u2026",
      forgot: "Recover password",
      error: "Wrong email or password.",
      forbidden: "This account does not have access to the admin.",
      rateLimited: "Too many attempts. Please try again in a few minutes.",
      unavailable: "Could not reach the server. Please try again."
    },
    recover: {
      title: "Recover password",
      submit: "Send link",
      back: "Back to sign in",
      sent: "If the email belongs to an admin account, we sent a link to set a new password."
    },
    setpw: {
      title: "Set password",
      intro: "Choose a password with at least 10 characters.",
      confirm: "Repeat password",
      submit: "Save password",
      done: "Password set. You can now sign in.",
      invalidLink: "The link expired or was already used. Request a new one under \"Recover password\".",
      rejected: "This password was not accepted. Choose a stronger one."
    },
    dashboard: {
      title: "Dashboard",
      description: "Overview calculated from the data. Signed in as: {actor}.",
      available: "Available vehicles",
      rented: "Rented",
      pending: "Pending requests",
      confirmed: "Confirmed bookings",
      fleetByState: "Fleet by state",
      monthly: "Requests per month",
      requests: "Requests",
      confirmedShort: "Confirmed",
      pickups: "Upcoming pick-ups (7 days)",
      returns: "Upcoming returns (7 days)",
      recent: "Recent requests",
      docAlerts: "Expiring documents",
      empty: {
        title: "No data yet",
        text: "Once there are vehicles and requests, the indicators will show up here."
      }
    },
    bookings: {
      title: "Bookings",
      description: "Requests and bookings, with search and filters.",
      ref: "Reference",
      customer: "Customer",
      vehicle: "Vehicle",
      pickup: "Pick-up",
      return: "Return",
      status: "Status",
      from: "From",
      to: "To",
      new: "New booking",
      newDescription: "Manual creation, with the same validations as the website.",
      serviceHint: "If the chosen vehicle requires a driver, the booking is always with a driver.",
      created: "Booking created.",
      initialStatus: "Booking status", initialStatusHint: "Bookings created by staff are never pending: they go straight to the chosen status.", createdNotConfirmed: "Booking created and put in review, but it could not be confirmed: {error}",
      empty: { title: "No bookings", text: "Public requests and manual bookings show up here." }
    },
    booking: {
      notFound: "Booking not found.",
      details: "Details",
      noVehicle: "No vehicle specified",
      sourceLabel: "Source",
      source: { public: "Public request", manual: "Created in the admin" },
      reason: "Reason",
      override: "Document exception",
      snapshot: "Frozen price (confirmation)",
      estimate: "Price estimate",
      snapshotNote: "Future rate changes do not affect this booking.",
      noPrice: "No estimate (no vehicle specified).",
      changeStatus: "Change status",
      newStatus: "New status",
      reasonRequired: "Reason (required)",
      apply: "Apply",
      finalStatus: "Final status: no further transitions.",
      manualNote: "Confirmation is always manual and re-checks availability.",
      docsBlocked: "The vehicle has expired insurance or inspection.",
      docsBlockedRole: "Only an Administrator can record an exception.",
      overrideReason: "Exception reason (required)",
      statusChanged: "Status updated (in memory only).",
      notes: "Internal notes",
      addNote: "Add note",
      noteAdded: "Note added.",
      inspections: "Check-out / check-in",
      goInspections: "Go to check-out / check-in",
      historyTitle: "History",
      print: "Printable summary",
      history: {
        created: "Request created",
        status: "Status change",
        note: "Internal note",
        edit: "Edit",
        payment: "Payment recorded",
        inspection: "Check-out/check-in"
      },
      error: {
        not_allowed: "Transition not allowed.",
        reason_required: "Enter the reason.",
        not_found: "Booking not found.",
        no_vehicle: "Specify a vehicle before confirming.",
        conflict: "Conflict: the vehicle is already booked or blocked on these dates.",
        docs_blocked: "Vehicle has expired mandatory documents.",
        no_driver_available: "No driver available: all drivers are busy in this period."
      }
    },
    print: {
      title: "Booking summary",
      disclaimer: "This summary is not an electronic contract and has no digital signature."
    },
    calendar: {
      title: "Fleet calendar",
      description: "Vehicles in rows, days in columns. Click a booking to open it.",
      today: "Today",
      range: "Range",
      days: "days",
      legend: "Legend",
      blocked: "Block",
      conflict: "Conflict"
    },
    fleet: {
      driverRequired: "ERAZ driver mandatory for this vehicle", driverRequiredHint: "When on, this vehicle is only rented with a driver (the server enforces it too). When off, the customer chooses with or without driver.",
      title: "Fleet",
      description: "Manage vehicles, photos, documents and unavailability.",
      vehicle: "Vehicle",
      new: "New vehicle",
      publish: "Publish",
      unpublish: "Unpublish",
      published: "Published",
      empty: { title: "No vehicles", text: "Create the first vehicle with ERAZ's official data." },
      data: "Vehicle data",
      brand: "Make",
      model: "Model",
      descriptionLabel: "Description",
      features: "Features",
      featuresHint: "One per line; PT and EN in the same order.",
      photos: "Photos",
      addPhotos: "Add photos",
      photoHint: "JPEG, PNG or WebP up to 5 MB.",
      photoType: "File type not allowed: {name}",
      photoSize: "File too large: {name}",
      mainPhoto: "Main",
      makeMain: "Make main",
      saveToApply: "Save the vehicle to apply the photo changes.",
      documents: "Documents and deadlines",
      docType: "Type",
      docNumber: "Number",
      docExpiry: "Expiry",
      docFile: "File",
      docsBlocked: "Mandatory document expired: the vehicle cannot be confirmed on new bookings.",
      docsMissing: "Missing documents: {types}.",
      blocks: "Maintenance and unavailability",
      blockType: "Type",
      block: { maintenance: "Maintenance", unavailable: "Unavailable" },
      usage: "Usage history"
    },
    inspections: {
      title: "Check-out / check-in",
      description: "Record check-out and check-in with mileage, fuel and damage.",
      empty: { title: "No eligible bookings", text: "Confirmed bookings show up here." },
      kind: { out: "Check-out (hand-over)", in: "Check-in (return)" },
      at: "Date and time",
      odometer: "Mileage (km)",
      fuel: "Fuel (%)",
      condition: "General condition",
      receivedBy: "Received by",
      deliveredBy: "Delivered by",
      damages: "Damage",
      damageDesc: "Damage description",
      photo: "Photo",
      isNew: "New damage",
      addDamage: "Add damage",
      compare: "Check-out vs check-in comparison",
      driven: "Distance driven"
    },
    customers: {
      title: "Customers",
      description: "Customers, history and driver details.",
      new: "New customer",
      bookings: "Bookings",
      data: "Customer details",
      idDocument: "ID document",
      birthDate: "Date of birth",
      licenseNumber: "Licence number",
      licenseExpiry: "Licence expiry",
      additionalDrivers: "Additional drivers",
      minimize: "Only collect the data you need.",
      history: "Booking history",
      underage: "Driver is {age} years old: below the minimum age ({min}).",
      licenseExpired: "The driving licence expires before the end of the rental.",
      empty: { title: "No customers", text: "Customers are created from bookings or manually." }
    },
    pricing: {
      title: "Pricing & conditions",
      description: "Rates, discounts, extras, fees and rules.",
      general: "General rules",
      currency: "Currency",
      rounding: "Rounding",
      noRounding: "No rounding",
      minDays: "Minimum days",
      maxDays: "Maximum days",
      grace: "Return grace period (hours)",
      prep: "Preparation between bookings (hours)",
      requireEmail: "E-mail required on the request",
      baseNote: "The base rate and deposit are set on each vehicle (Fleet).",
      seasonal: "Seasonal rates",
      label: "Name",
      start: "Start",
      end: "End",
      multiplier: "Multiplier",
      scope: "Applies to",
      allVehicles: "All vehicles",
      tiers: "Duration discounts",
      discountPct: "Discount (%)",
      extras: "Additional services",
      price: "Price",
      penalties: "Penalties and extras",
      unitLabel: "Unit",
      unit: { fixed: "Fixed", per_hour: "Per hour", per_km: "Per km", per_day: "Per day" },
      locations: "Locations and delivery/collection fees",
      fee: "Fee",
      cancellation: "Cancellation rules",
      snapshotNote: "Future changes never modify bookings that are already confirmed (frozen price)."
    },
    payments: {
      title: "Payments",
      description: "Manual record of amounts received and returned.",
      noAutomation: "There are no online or automatic payments: only payments made outside the system are recorded here.",
      register: "Record payment",
      registered: "Payment recorded (in memory only).",
      type: "Type",
      amount: "Amount",
      date: "Date",
      method: "Method",
      reference: "Reference/receipt",
      by: "Recorded by",
      contracted: "Contracted",
      received: "Received",
      outstanding: "Outstanding",
      depositHeld: "Deposit held",
      edit: "Edit payment",
      editReason: "Reason for the edit (required)",
      empty: { title: "No payments recorded", text: "Recorded payments show up here." }
    },
    content: {
      title: "Content",
      description: "Texts, contact details and images, in Portuguese and English.",
      missing: "Translation missing",
      contacts: "Official contact details",
      legalHint: "Have the terms and privacy policy reviewed by a lawyer before publishing them.",
      contactsHint: "Empty fields stay hidden on the website.",
      whatsapp: "WhatsApp (international number)",
      conditions: "Conditions and payment methods (informational)",
      acceptedPayments: "Accepted payment methods",
      driverRules: "Driver requirements",
      mileageRules: "Mileage, fuel and delays",
      texts: "Texts",
      banner: "Notice/banner",
      seo: "SEO description",
      images: "Images",
      heroImage: "Home main image",
      detailImage: "About page image",
      defaultImage: "Using the illustrative default image.",
      useDefaultImage: "Use default image",
      logoNote: "The logo and real photos will be uploaded when ERAZ provides them.",
      question: "Question",
      answer: "Answer",
      addFaq: "Add question"
    },
    users: {
      title: "Users",
      description: "Invitations, roles and deactivation.",
      note: "Permissions depend on the role and are checked on the server. An administrator cannot manage superadministrators.",
      invite: "Invite user",
      sendInvite: "Send invitation",
      invited: "Invitation recorded (in memory only).",
      role: "Role",
      active: "Active",
      inactive: "Deactivated",
      activate: "Activate",
      deactivate: "Deactivate",
      empty: { title: "No users", text: "Invite the first user." }
    },
    reports: {
      title: "Reports",
      description: "Requests, conversion, utilisation and amounts.",
      period: "Period",
      last: "Last {n} days",
      custom: "Custom",
      requests: "Requests",
      conversion: "Conversion",
      utilization: "Fleet utilisation",
      confirmedCount: "Confirmed/in progress/completed",
      money: "Amounts",
      estimated: "Estimated (unconfirmed requests)",
      moneyNote: "Estimated, contracted and actually received amounts are measured separately.",
      byStatus: "Bookings by status",
      topVehicles: "Most requested vehicles"
    }
  }
};


  return { get en() { return en; } };
  })();

  // src/lib/pt.js
  const __m7 = (() => {

const pt = {
  brand: { homeLabel: "ERAZ Rent a Car \u2014 In\xEDcio", slogan: "Vis\xE3o de \xE1guia" },
  nav: {
    home: "In\xEDcio",
    vehicles: "Viaturas",
    services: "Servi\xE7os",
    about: "Sobre N\xF3s",
    contacts: "Contactos",
    book: "Reservar uma viatura",
    requestBooking: "Solicitar reserva",
    status: "Estado do pedido",
    faq: "FAQ",
    terms: "Termos",
    privacy: "Privacidade",
    language: "Idioma",
    lang: { pt: "Portugu\xEAs", en: "English" },
    skip: "Saltar para o conteúdo", noscript: "Este site precisa de JavaScript ativado.",
    main: "Navega\xE7\xE3o principal",
    mobile: "Navega\xE7\xE3o m\xF3vel",
    openMenu: "Abrir menu",
    closeMenu: "Fechar menu"
  },
  footer: {
    brandName: "ERAZ RENT A CAR",
    tagline: "Aluguer de viaturas com ou sem motorista. Dados de contacto e frota oficial serão publicados após confirmação pela empresa.",
    navigation: "NAVEGAÇÃO",
    location: "LOCALIZAÇÃO",
    legal: "LEGAL",
    contactsLink: "Contactos",
    link: {
      vehicles: "Viaturas",
      services: "Serviços",
      business: "Empresas",
      faq: "Perguntas frequentes",
      status: "Consultar pedido",
      terms: "Termos e condições",
      privacy: "Política de privacidade"
    },
    rights: "© {year} ERAZ Rent a Car. Todos os direitos reservados."
  },
  band: {
    eyebrow: "FALE CONNOSCO",
    title: "Vamos encontrar a solu\xE7\xE3o certa para si.",
    cta: "Entrar em contacto"
  },
  common: {
    processing: "A processar\u2026",
    loading: "A carregar\u2026",
    error: "Ocorreu um erro. Tente novamente.",
    retry: "Tentar novamente",
    whatsapp: "WhatsApp",
    clear: "Limpar",
    search: "Pesquisar",
    all: "Todos",
    none: "Nada a mostrar.",
    new: "Novo",
    back: "Voltar",
    save: "Guardar",
    saved: "Altera\xE7\xF5es aplicadas (apenas em mem\xF3ria).",
    cancel: "Cancelar",
    create: "Criar",
    add: "Adicionar",
    edit: "Editar",
    remove: "Remover",
    archive: "Arquivar",
    restore: "Restaurar",
    actions: "A\xE7\xF5es",
    up: "Subir",
    down: "Descer",
    previous: "Anterior",
    next: "Seguinte",
    pagination: "Pagina\xE7\xE3o",
    pageOf: "P\xE1gina {page} de {pages}",
    results: "{n} resultados",
    exportCsv: "Exportar CSV"
  },
  validation: {
    required: "Campo obrigat\xF3rio.",
    tooLong: "Texto demasiado longo.",
    phone: "Indique um telefone v\xE1lido (+244 ou 9 d\xEDgitos).",
    email: "Indique um e-mail v\xE1lido.",
    date: "Data inv\xE1lida.",
    pickupPast: "O levantamento n\xE3o pode ser no passado.",
    returnAfterPickup: "A devolu\xE7\xE3o tem de ser posterior ao levantamento.",
    minDays: "Dura\xE7\xE3o inferior ao m\xEDnimo permitido.",
    maxDays: "Dura\xE7\xE3o superior ao m\xE1ximo permitido.",
    termsRequired: "\xC9 necess\xE1rio aceitar os termos.",
    spam: "Pedido inv\xE1lido.",
    passwordMin: "A palavra-passe tem de ter pelo menos 10 caracteres.",
    passwordMatch: "As palavras-passe n\xE3o coincidem.",
    number: "Indique um n\xFAmero v\xE1lido.",
    positive: "Indique um valor positivo.",
    year: "Indique um ano com 4 d\xEDgitos.",
    fuel: "Indique um valor entre 0 e 100."
  },
  status: {
    pending: "Pendente",
    in_review: "Em an\xE1lise",
    confirmed: "Confirmada",
    in_progress: "Em curso",
    completed: "Conclu\xEDda",
    cancelled: "Cancelada",
    rejected: "Rejeitada"
  },
  seo: {
    home: {
      title: "ERAZ Rent a Car | Aluguer de viaturas",
      description: "Aluguer de viaturas. Consulte as viaturas e envie o seu pedido de reserva \xE0 equipa ERAZ."
    },
    vehicles: {
      title: "Viaturas | ERAZ Rent a Car",
      description: "Consulte as viaturas dispon\xEDveis para aluguer."
    },
    vehicle: {
      title: "Viatura | ERAZ Rent a Car",
      description: "Caracter\xEDsticas, pre\xE7o e pedido de reserva da viatura."
    },
    book: {
      title: "Solicitar reserva | ERAZ Rent a Car",
      description: "Envie o seu pedido de reserva de viatura. O pedido \xE9 analisado e confirmado pela equipa."
    },
    status: {
      title: "Estado do pedido | ERAZ Rent a Car",
      description: "Consulte o estado do seu pedido com a refer\xEAncia e o telefone."
    },
    services: {
      title: "Servi\xE7os | ERAZ Rent a Car",
      description: "Aluguer de viaturas e atendimento direto da equipa ERAZ."
    },
    business: {
      title: "Empresas | ERAZ Rent a Car",
      description: "Mobilidade para empresas: pe\xE7a uma proposta \xE0 ERAZ."
    },
    about: {
      title: "Sobre N\xF3s | ERAZ Rent a Car",
      description: "Conhe\xE7a a ERAZ Rent a Car."
    },
    contacts: {
      title: "Contactos | ERAZ Rent a Car",
      description: "Contactos da ERAZ Rent a Car."
    },
    faq: {
      title: "Perguntas frequentes | ERAZ Rent a Car",
      description: "Respostas \xE0s perguntas mais frequentes sobre o aluguer de viaturas."
    },
    terms: { title: "Termos | ERAZ Rent a Car", description: "Termos e condi\xE7\xF5es do servi\xE7o." },
    privacy: {
      title: "Privacidade | ERAZ Rent a Car",
      description: "Como tratamos os seus dados pessoais."
    }
  },
  notfound: {
    title: "P\xE1gina n\xE3o encontrada",
    text: "A p\xE1gina que procura n\xE3o existe ou foi movida.",
    home: "Ir para o in\xEDcio"
  },
  error: {
    title: "Esta p\xE1gina n\xE3o carregou",
    text: "Algo correu mal do nosso lado. Pode atualizar a p\xE1gina ou voltar ao in\xEDcio."
  },
  whatsapp: {
    greeting: "Ol\xE1! Gostaria de alugar uma viatura. Pode ajudar-me com a disponibilidade e o pre\xE7o?",
    greetingDriver: "Ol\xE1! Gostaria de alugar uma viatura com motorista. Pode ajudar-me com a disponibilidade e o pre\xE7o?",
    ref: "Refer\xEAncia",
    vehicle: "Viatura",
    pickup: "Levantamento",
    return: "Devolu\xE7\xE3o"
  },
  message: { intro: "Ol\xE1! Acabei de enviar um pedido de reserva no site da ERAZ:" },
  home: {
    slides: {
      label: "Algumas das nossas viaturas",
      of: "{n} de {total}",
      prev: "Viatura anterior", next: "Viatura seguinte", goTo: "Ver a viatura {n}",
      pause: "Pausar a rotação das viaturas", play: "Retomar a rotação das viaturas",
      coaster: { name: "Toyota Coaster", tag: "Transfers e grupos", alt: "Minibus Toyota Coaster branco" },
      rover: { name: "Range Rover", tag: "Casamentos e eventos", alt: "Range Rover preto decorado com flores para um casamento" }
    },
    eyebrow: "ERAZ RENT A CAR",
    title: "A mobilidade certa para cada destino.",
    text: "Aluguer de viaturas para quem procura uma forma simples de se deslocar. Escolha o que precisa e fale diretamente com a ERAZ.",
    heroAlt: "Viaturas da ERAZ Rent a Car",
    seeVehicles: "Ver viaturas",
    search: {
      eyebrow: "O SEU PR\xD3XIMO PASSO",
      title: "Encontre a viatura ideal.",
      note: "A disponibilidade \xE9 confirmada pela equipa."
    },
    fleet: { eyebrow: "VIATURAS", title: "Conhe\xE7a a nossa frota", all: "Ver todas" },
    how: { eyebrow: "COMO FUNCIONA", title: "Simples, do in\xEDcio ao fim." },
    steps: {
      choose: { title: "Escolha a viatura", text: "Diga-nos que tipo de viatura procura." },
      send: { title: "Envie o pedido", text: "Indique as datas e o local pretendidos." },
      confirm: {
        title: "Confirme os detalhes",
        text: "A equipa confirma a disponibilidade e os detalhes consigo."
      },
      pickup: { title: "Levante a viatura", text: "Combine o levantamento com a equipa." }
    },
    business: {
      eyebrow: "PARA EMPRESAS",
      title: "Mobilidade para o seu neg\xF3cio.",
      text: "Precisa de organizar desloca\xE7\xF5es de colaboradores, reuni\xF5es ou opera\xE7\xF5es? Partilhe as necessidades da sua empresa com a ERAZ e pe\xE7a uma proposta adequada.",
      cta: "Falar com a ERAZ"
    },
    why: {
      eyebrow: "PORQU\xCA ERAZ",
      title: "Uma escolha pensada para a sua mobilidade.",
      direct: {
        tag: "CONTACTO",
        title: "Atendimento direto",
        text: "Fale com a equipa para esclarecer o que precisa antes de decidir."
      },
      simple: {
        tag: "PROCESSO",
        title: "Pedido simples",
        text: "Indique as datas, o local e o tipo de viatura que procura."
      }
    }
  },
  form: {
    vehicle: "Viatura",
    anyVehicle: "Sem prefer\xEAncia",
    pickupAt: "Levantamento (data e hora)",
    returnAt: "Devolu\xE7\xE3o (data e hora)",
    pickupLocation: "Local de levantamento",
    returnLocation: "Local de devolu\xE7\xE3o",
    select: "Selecionar\u2026",
    name: "Nome",
    phone: "Telefone / WhatsApp",
    email: "E-mail",
    emailOptional: "E-mail (opcional)",
    notes: "Observa\xE7\xF5es",
    terms: "Li e aceito os",
    continue: "Continuar",
    quickNote: "Isto n\xE3o envia nada: leva-o ao formul\xE1rio completo.",
    submit: "Preparar pedido",
    sending: "A processar\u2026",
    submitNote: "Enviar um pedido nunca significa reserva confirmada. A equipa analisa e confirma manualmente.",
    copy: "Copiar mensagem",
    newRequest: "Novo pedido",
    notConfirmed: "Este pedido n\xE3o \xE9 uma reserva confirmada: a equipa analisa e confirma manualmente.",
    sent: {
      title: "Pedido recebido",
      text: "Recebemos o seu pedido com a refer\xEAncia {ref}. Guarde-a para consultar o estado. A equipa vai analis\xE1-lo e contact\xE1-lo para confirmar."
    },
    availability: {
      free: "Disponível nestas datas. ",
      busy: "Indisponível nestas datas. ",
      busyVehicle: "Esta viatura já está reservada nestas datas. Escolha outras datas ou veja as alternativas.",
      busyDriver: "Não há motorista disponível nestas datas. Escolha outras datas.",
      indicative: "O pedido só fica reservado depois de confirmado pela nossa equipa."
    },
    estimate: {
      title: "Estimativa, sujeita a confirma\xE7\xE3o",
      days: "Dias",
      subtotal: "Subtotal",
      discount: "Desconto",
      fees: "Taxas de entrega/recolha",
      total: "Total estimado",
      deposit: "Cau\xE7\xE3o",
      disclaimer: "Estimativa, sujeita a confirma\xE7\xE3o. O valor final \xE9 definido pela equipa."
    },
    alternatives: "Viaturas semelhantes livres nestas datas:"
  },
  vehicles: {
    eyebrow: "VIATURAS / ERAZ",
    title: "Encontre a viatura certa.",
    description: "Consulte as viaturas publicadas pela ERAZ e pe\xE7a a sua reserva.",
    empty: {
      title: "Frota em prepara\xE7\xE3o",
      text: "Ainda n\xE3o h\xE1 viaturas publicadas. Diga-nos as datas e o tipo de viatura que procura e preparamos o seu pedido.",
      cta: "Preparar pedido"
    },
    noResults: {
      title: "Sem resultados",
      text: "Nenhuma viatura corresponde aos filtros escolhidos."
    },
    count: "{n} viaturas encontradas",
    filter: {
      search: "Marca ou modelo",
      category: "Categoria",
      transmission: "Caixa",
      seats: "Lugares",
      maxPrice: "Pre\xE7o m\xE1ximo / dia",
      all: "Todos"
    }
  },
  vehicle: {
    from: "Desde",
    perDay: "dia",
    onRequest: "Preço sob consulta",
    onRequestNote: "A equipa envia o valor depois de receber o seu pedido.",
    view: "Ver detalhes",
    seatsCount: "{n} lugares",
    year: "Ano",
    seats: "Lota\xE7\xE3o",
    fuel: "Combust\xEDvel",
    dailyRate: "Tarifa di\xE1ria",
    deposit: "Cau\xE7\xE3o",
    photo: "Fotografia {n}",
    transmission: { label: "Caixa", manual: "Manual", automatic: "Autom\xE1tica" },
    rates: {
      title: "Tarifas por dura\xE7\xE3o e \xE9poca",
      tier: "A partir de {days} dias: {pct}% de desconto",
      seasonal: "{label} ({from} a {to}): tarifa \xD7{mult}"
    },
    conditions: "Condi\xE7\xF5es",
    requestTitle: "Pedir esta viatura",
    whatsapp: "Falar no WhatsApp",
    nextSteps: {
      title: "Pr\xF3ximos passos",
      "1": "Envie o pedido com as datas pretendidas.",
      "2": "A equipa analisa e confirma a disponibilidade.",
      "3": "Combine o levantamento e o pagamento diretamente com a equipa."
    },
    notFound: {
      title: "Viatura n\xE3o encontrada",
      text: "Esta viatura n\xE3o existe ou j\xE1 n\xE3o est\xE1 dispon\xEDvel para pedidos."
    },
    backToList: "Ver viaturas"
  },
  book: {
    eyebrow: "RESERVA / ERAZ",
    title: "Conte-nos o que procura.",
    description: "Preencha os detalhes da sua desloca\xE7\xE3o. Enviar um pedido n\xE3o confirma a reserva: a equipa analisa e confirma."
  },
  lookup: {
    eyebrow: "PEDIDO / ERAZ",
    title: "Estado do seu pedido",
    description: "Introduza a refer\xEAncia do pedido e o telefone usado.",
    ref: "Refer\xEAncia",
    submit: "Consultar",
    notFound: {
      title: "Pedido n\xE3o encontrado",
      text: "Confirme a refer\xEAncia e o telefone e tente novamente."
    },
    status: "Estado",
    reason: "Motivo"
  },
  services: {
    eyebrow: "SERVI\xC7OS / ERAZ",
    title: "Mobilidade sem complica\xE7\xF5es.",
    description: "Uma forma direta de pedir uma viatura e esclarecer as suas necessidades com a equipa.",
    rental: {
      title: "Aluguer de viaturas",
      text: "Indique o per\xEDodo e o tipo de viatura pretendidos. A equipa poder\xE1 esclarecer as op\xE7\xF5es dispon\xEDveis."
    },
    support: {
      title: "Atendimento personalizado",
      text: "Explique a sua necessidade e receba orienta\xE7\xE3o diretamente da ERAZ antes de confirmar os detalhes."
    },
    business: {
      title: "Pedidos empresariais",
      text: "Se procura mobilidade para desloca\xE7\xF5es profissionais, entre em contacto para consultar possibilidades, sujeitas a confirma\xE7\xE3o."
    }
  },
  business: {
    eyebrow: "EMPRESAS",
    title: "Mobilidade para o seu neg\xF3cio.",
    description: "Partilhe as necessidades da sua empresa e pe\xE7a uma proposta.",
    fallback: "Contacte a ERAZ para conhecer as condi\xE7\xF5es empresariais dispon\xEDveis, sujeitas a confirma\xE7\xE3o."
  },
  about: {
    eyebrow: "SOBRE N\xD3S / ERAZ",
    title: "Mobilidade. Confian\xE7a. Servi\xE7o.",
    description: "Conhe\xE7a a ERAZ Rent a Car e entre em contacto para encontrar a viatura adequada \xE0 sua necessidade.",
    heading: "Sobre a ERAZ Rent a Car",
    imageAlt: "Fotografia autom\xF3vel ilustrativa",
    fallback: "Esta p\xE1gina ser\xE1 completada com a hist\xF3ria, a equipa e a informa\xE7\xE3o institucional confirmadas pela empresa."
  },
  contacts: {
    eyebrow: "CONTACTOS / ERAZ",
    title: "Vamos conversar sobre a sua pr\xF3xima desloca\xE7\xE3o.",
    description: "Fale connosco sobre o tipo de viatura e as datas que procura.",
    find: "Encontre a ERAZ.",
    none: "Os canais oficiais de contacto ser\xE3o publicados ap\xF3s confirma\xE7\xE3o.",
    address: "MORADA",
    phone: "TELEFONE",
    email: "E-MAIL",
    hours: "HOR\xC1RIO",
    requests: {
      eyebrow: "PEDIDOS DE RESERVA",
      title: "Comece pelo seu pedido.",
      text: "Indique as datas, o local de levantamento e o que procura.",
      cta: "Preparar pedido"
    }
  },
  faq: {
    title: "Perguntas frequentes",
    description: "Respostas \xE0s d\xFAvidas mais comuns.",
    empty: {
      title: "Ainda sem perguntas publicadas",
      text: "As perguntas frequentes ser\xE3o publicadas pela equipa."
    }
  },
  legal: {
    eyebrow: "INFORMA\xC7\xC3O LEGAL",
    terms: { title: "Termos e condi\xE7\xF5es" },
    privacy: { title: "Pol\xEDtica de privacidade" },
    intro: "Informa\xE7\xE3o legal da ERAZ Rent a Car.",
    empty: {
      title: "Conte\xFAdo por publicar",
      text: "O texto ser\xE1 fornecido ou aprovado pela ERAZ."
    }
  },
  roles: {
    superadmin: "Superadministrador",
    admin: "Administrador",
    attendant: "Atendente",
    finance: "Financeiro"
  },
  fleetState: {
    available: "Dispon\xEDvel",
    rented: "Alugada",
    maintenance: "Em manuten\xE7\xE3o",
    unavailable: "Indispon\xEDvel",
    draft: "N\xE3o publicada",
    archived: "Arquivada"
  },
  docType: { insurance: "Seguro", inspection: "Inspe\xE7\xE3o", registration: "Livrete", other: "Outro" },
  docState: { valid: "V\xE1lido", expiring: "A expirar", expired: "Expirado" },
  paymentType: {
    rental: "Pagamento do aluguer",
    deposit_in: "Cau\xE7\xE3o recebida",
    deposit_out: "Cau\xE7\xE3o devolvida",
    extra: "Penaliza\xE7\xE3o/extra cobrado"
  },
  paymentMethod: {
    tpa: "TPA (cartão)",
    transfer: "Transfer\xEAncia",
    cash: "Numer\xE1rio",
    multicaixa_express: "Multicaixa Express",
    other: "Outro"
  },
  ext: {
    busyFormTitle: "Datas já ocupadas desta viatura",
    waFloatLabel: "Falar connosco no WhatsApp",
    waFloatText: "WhatsApp",
    waMessage: "Mensagem pronta do WhatsApp",
    waMessageHint: "Texto que o cliente j\xE1 v\xEA escrito ao abrir o WhatsApp. Se ficar vazio, usa-se uma mensagem por omiss\xE3o. O nome da viatura, as datas e a refer\xEAncia s\xE3o acrescentados automaticamente quando existem.",
    driverMandatoryTitle: "Todas as viaturas são alugadas com motorista da ERAZ",
    driverMandatoryText: "Não alugamos viaturas para condução própria: em todos os alugueres, a viatura segue com um motorista da ERAZ.",
    driverMandatoryRate: "Motorista: {rate} por hora, mínimo de {min} h por dia, somado ao valor diário da viatura.",
    driverMandatoryIncluded: "Motorista incluído no preço. Indique abaixo as horas de que precisa por dia (mínimo {min} h).",
    driverBadge: "Com motorista ERAZ", driverRow: "Condução", driverRowValue: "Sempre com motorista da ERAZ",
    driverIncluded: "Motorista ERAZ", driverIncludedValue: "Incluído",
    foreignNoteDriver: "Na entrega serão pedidos o passaporte ou outro documento de identificação.",
    driverMandatoryLabel: "Motorista da ERAZ obrigatório em todos os alugueres",
    driverMandatoryHint: "Quando ativo, o cliente não pode pedir viaturas sem motorista (o servidor também o impõe).",
    driverCapacity: "Número de motoristas (0 = sem limite)",
    driverCapacityHint: "Com um número definido, não se aceitam nem confirmam alugueres para além dessa capacidade no mesmo período.",
    wholeDay: "Bloquear o dia inteiro",
    wholeDayHint: "Uma viatura reservada num dia fica indisponível nesse dia todo (das 00:00 às 24:00, hora local). Desligado: bloqueia só as horas do aluguer mais a preparação. As reservas já confirmadas mantêm o modo com que foram confirmadas.",
    service: "Tipo de serviço", selfDrive: "Sem motorista", withDriver: "Com motorista", driverHours: "Horas de motorista por dia",
    driverRate: "Motorista: {rate} por hora (mínimo {min} h por dia).", driverHoursInvalid: "Indique as horas por dia (mínimo da empresa, máximo 14).",
    estimateDriver: "Motorista ({hours} h/dia × {days} dia(s))", foreign: "Sou estrangeiro / não residente em Angola", nationality: "Nacionalidade",
    foreignNote: "Na entrega serão pedidos o passaporte e a carta de condução (e carta internacional, se aplicável).", waContinue: "Continuar no WhatsApp",
    waService: "Serviço", busyTitle: "Períodos já ocupados", busyNone: "Sem períodos ocupados registados neste momento.", busyNote: "Nestas datas não é possível fazer o pedido para esta viatura.",
    driverPanel: "Motorista", driverName: "Motorista atribuído", driverUnassigned: "Por atribuir", hoursPerDay: "h/dia",
    hourlyRate: "Tarifa do motorista por hora (Kz). 0 = incluído no preço", minHours: "Mínimo de horas por dia", staleHours: "Alertar pedidos pendentes após (horas)",
    stale: "{n} pedido(s) pendente(s) há mais de {h} h — responda ao cliente.", seePending: "Ver reservas",
    depositTitle: "Caução", depositRequired: "Caução exigida", depositReceived: "Recebida", depositReturned: "Devolvida", depositHeld: "Em posse da empresa",
    dep: { pending: "Por receber", held: "Recebida (em posse)", returned: "Devolvida", withheld: "Devolvida em parte (retenção)" },
    withholdNote: "Devolução inferior ao valor em posse: indique o motivo (danos, multas, etc.) na nota.",
    docType: "Tipo de documento", bi: "BI", passport: "Passaporte", licenseCountry: "País da carta de condução", intlPermit: "Carta internacional (n.º)", accommodation: "Alojamento em Angola",
    contractTemplate: "Modelo do contrato", contractHint: "Cole o modelo da empresa. Campos automáticos: {{referencia}} {{cliente}} {{telefone}} {{viatura}} {{levantamento}} {{devolucao}} {{total}} {{caucao}} {{servico}} {{motorista}}.",
    contractEmpty: "Modelo do contrato ainda não carregado (Conteúdos). Mostra-se apenas a ficha da reserva.", lessor: "A empresa", lessee: "O cliente"
  },
  admin: {
    signedInAs: "Sess\xE3o iniciada como",
    logout: "Terminar sess\xE3o",
    sessionExpired: "A sess\xE3o expirou. Volte a entrar.",
    notifications: "Notifica\xE7\xF5es: {n} por ler",
    noAccess: {
      title: "Sem acesso",
      text: "O seu papel n\xE3o tem permiss\xE3o para esta sec\xE7\xE3o."
    },
    nav: {
      label: "Navega\xE7\xE3o do painel",
      dashboard: "Dashboard",
      bookings: "Reservas",
      calendar: "Calend\xE1rio",
      fleet: "Frota",
      inspections: "Entrega e devolu\xE7\xE3o",
      customers: "Clientes",
      pricing: "Pre\xE7os e condi\xE7\xF5es",
      payments: "Pagamentos",
      content: "Conte\xFAdos",
      reports: "Relat\xF3rios",
      users: "Utilizadores"
    },
    login: {
      title: "Entrar no painel",
      password: "Palavra-passe",
      submit: "Entrar",
      busy: "A entrar\u2026",
      forgot: "Recuperar palavra-passe",
      error: "Email ou palavra-passe incorretos.",
      forbidden: "Esta conta n\xE3o tem acesso ao painel.",
      rateLimited: "Demasiadas tentativas. Tente novamente dentro de alguns minutos.",
      unavailable: "N\xE3o foi poss\xEDvel contactar o servidor. Tente novamente."
    },
    recover: {
      title: "Recuperar palavra-passe",
      submit: "Enviar liga\xE7\xE3o",
      back: "Voltar ao in\xEDcio de sess\xE3o",
      sent: "Se o email pertencer a uma conta do painel, envi\xE1mos uma liga\xE7\xE3o para definir nova palavra-passe."
    },
    setpw: {
      title: "Definir palavra-passe",
      intro: "Escolha uma palavra-passe com pelo menos 10 caracteres.",
      confirm: "Repetir palavra-passe",
      submit: "Guardar palavra-passe",
      done: "Palavra-passe definida. J\xE1 pode entrar.",
      invalidLink: "A liga\xE7\xE3o expirou ou j\xE1 foi usada. Pe\xE7a uma nova em \"Recuperar palavra-passe\".",
      rejected: "Esta palavra-passe n\xE3o foi aceite. Escolha outra, mais forte."
    },
    dashboard: {
      title: "Dashboard",
      description: "Vis\xE3o geral calculada a partir dos dados. Sess\xE3o: {actor}.",
      available: "Viaturas dispon\xEDveis",
      rented: "Alugadas",
      pending: "Pedidos pendentes",
      confirmed: "Reservas confirmadas",
      fleetByState: "Frota por estado",
      monthly: "Pedidos por m\xEAs",
      requests: "Pedidos",
      confirmedShort: "Confirmados",
      pickups: "Pr\xF3ximas entregas (7 dias)",
      returns: "Pr\xF3ximas devolu\xE7\xF5es (7 dias)",
      recent: "Pedidos recentes",
      docAlerts: "Documentos a expirar",
      empty: {
        title: "Ainda sem dados",
        text: "Quando houver viaturas e pedidos, os indicadores aparecem aqui."
      }
    },
    bookings: {
      title: "Reservas",
      description: "Pedidos e reservas, com pesquisa e filtros.",
      ref: "Refer\xEAncia",
      customer: "Cliente",
      vehicle: "Viatura",
      pickup: "Levantamento",
      return: "Devolu\xE7\xE3o",
      status: "Estado",
      from: "De",
      to: "At\xE9",
      new: "Nova reserva",
      newDescription: "Cria\xE7\xE3o manual, com as mesmas valida\xE7\xF5es do site.",
      serviceHint: "Se a viatura escolhida exigir motorista, a reserva fica sempre com motorista.",
      created: "Reserva criada.",
      initialStatus: "Estado da reserva", initialStatusHint: "Reservas criadas pelo balcão não ficam pendentes: entram diretamente no estado escolhido.", createdNotConfirmed: "Reserva criada e colocada em análise, mas não foi possível confirmar: {error}",
      empty: {
        title: "Sem reservas",
        text: "Os pedidos p\xFAblicos e as reservas manuais aparecem aqui."
      }
    },
    booking: {
      notFound: "Reserva n\xE3o encontrada.",
      details: "Detalhes",
      noVehicle: "Sem viatura indicada",
      sourceLabel: "Origem",
      source: { public: "Pedido p\xFAblico", manual: "Criada no painel" },
      reason: "Motivo",
      override: "Exce\xE7\xE3o de documentos",
      snapshot: "Pre\xE7o congelado (confirma\xE7\xE3o)",
      estimate: "Estimativa de pre\xE7o",
      snapshotNote: "Altera\xE7\xF5es futuras de tarifas n\xE3o alteram esta reserva.",
      noPrice: "Sem estimativa (sem viatura indicada).",
      changeStatus: "Mudar estado",
      newStatus: "Novo estado",
      reasonRequired: "Motivo (obrigat\xF3rio)",
      apply: "Aplicar",
      finalStatus: "Estado final: sem mais transi\xE7\xF5es.",
      manualNote: "A confirma\xE7\xE3o \xE9 sempre manual e revalida a disponibilidade.",
      docsBlocked: "A viatura tem seguro ou inspe\xE7\xE3o expirados.",
      docsBlockedRole: "S\xF3 um Administrador pode registar uma exce\xE7\xE3o.",
      overrideReason: "Motivo da exce\xE7\xE3o (obrigat\xF3rio)",
      statusChanged: "Estado atualizado (apenas em mem\xF3ria).",
      notes: "Notas internas",
      addNote: "Adicionar nota",
      noteAdded: "Nota adicionada.",
      inspections: "Entrega e devolu\xE7\xE3o",
      goInspections: "Ir para entrega e devolu\xE7\xE3o",
      historyTitle: "Hist\xF3rico",
      print: "Resumo imprim\xEDvel",
      history: {
        created: "Pedido criado",
        status: "Mudan\xE7a de estado",
        note: "Nota interna",
        edit: "Edi\xE7\xE3o",
        payment: "Pagamento registado",
        inspection: "Check-out/check-in"
      },
      error: {
        not_allowed: "Transi\xE7\xE3o n\xE3o permitida.",
        reason_required: "Indique o motivo.",
        not_found: "Reserva n\xE3o encontrada.",
        no_vehicle: "Indique uma viatura antes de confirmar.",
        conflict: "Conflito: a viatura j\xE1 est\xE1 reservada ou bloqueada nestas datas.",
        docs_blocked: "Viatura com documentos obrigat\xF3rios expirados.",
        no_driver_available: "Sem motorista dispon\xEDvel: todos os motoristas est\xE3o ocupados neste per\xEDodo."
      }
    },
    print: {
      title: "Resumo da reserva",
      disclaimer: "Este resumo n\xE3o \xE9 um contrato eletr\xF3nico e n\xE3o tem assinatura digital."
    },
    calendar: {
      title: "Calend\xE1rio da frota",
      description: "Viaturas em linhas, dias em colunas. Clique numa reserva para a abrir.",
      today: "Hoje",
      range: "Intervalo",
      days: "dias",
      legend: "Legenda",
      blocked: "Bloqueio",
      conflict: "Conflito"
    },
    fleet: {
      driverRequired: "Motorista da ERAZ obrigatório nesta viatura", driverRequiredHint: "Se ativo, esta viatura só se aluga com motorista (o servidor também o impõe). Se desativo, o cliente escolhe com ou sem motorista.",
      title: "Frota",
      description: "Gerir viaturas, fotografias, documentos e indisponibilidade.",
      vehicle: "Viatura",
      new: "Nova viatura",
      publish: "Publicar",
      unpublish: "Despublicar",
      published: "Publicada",
      empty: {
        title: "Sem viaturas",
        text: "Crie a primeira viatura com os dados oficiais da ERAZ."
      },
      data: "Dados da viatura",
      brand: "Marca",
      model: "Modelo",
      descriptionLabel: "Descri\xE7\xE3o",
      features: "Caracter\xEDsticas",
      featuresHint: "Uma por linha; PT e EN pela mesma ordem.",
      photos: "Fotografias",
      addPhotos: "Adicionar fotografias",
      photoHint: "JPEG, PNG ou WebP at\xE9 5 MB.",
      photoType: "Formato n\xE3o permitido: {name}",
      photoSize: "Ficheiro demasiado grande: {name}",
      mainPhoto: "Principal",
      makeMain: "Tornar principal",
      saveToApply: "Guarde a viatura para aplicar as altera\xE7\xF5es \xE0s fotografias.",
      documents: "Documentos e prazos",
      docType: "Tipo",
      docNumber: "N\xFAmero",
      docExpiry: "Validade",
      docFile: "Ficheiro",
      docsBlocked: "Documento obrigat\xF3rio expirado: a viatura n\xE3o pode ser confirmada em novas reservas.",
      docsMissing: "Documentos em falta: {types}.",
      blocks: "Manuten\xE7\xE3o e indisponibilidade",
      blockType: "Tipo",
      block: { maintenance: "Manuten\xE7\xE3o", unavailable: "Indispon\xEDvel" },
      usage: "Hist\xF3rico de utiliza\xE7\xE3o"
    },
    inspections: {
      title: "Entrega e devolu\xE7\xE3o",
      description: "Registe check-out e check-in com quilometragem, combust\xEDvel e danos.",
      empty: { title: "Sem reservas eleg\xEDveis", text: "As reservas confirmadas aparecem aqui." },
      kind: { out: "Check-out (entrega)", in: "Check-in (devolu\xE7\xE3o)" },
      at: "Data e hora",
      odometer: "Quilometragem (km)",
      fuel: "Combust\xEDvel (%)",
      condition: "Estado geral",
      receivedBy: "Quem recebeu",
      deliveredBy: "Quem entregou",
      damages: "Danos",
      damageDesc: "Descri\xE7\xE3o do dano",
      photo: "Fotografia",
      isNew: "Dano novo",
      addDamage: "Adicionar dano",
      compare: "Compara\xE7\xE3o entrega vs devolu\xE7\xE3o",
      driven: "Quil\xF3metros percorridos"
    },
    customers: {
      title: "Clientes",
      description: "Clientes, hist\xF3rico e dados do condutor.",
      new: "Novo cliente",
      bookings: "Reservas",
      data: "Dados do cliente",
      idDocument: "Documento de identifica\xE7\xE3o",
      birthDate: "Data de nascimento",
      licenseNumber: "N\xFAmero da carta",
      licenseExpiry: "Validade da carta",
      additionalDrivers: "Condutores adicionais",
      minimize: "Recolha apenas os dados necess\xE1rios.",
      history: "Hist\xF3rico de reservas",
      underage: "Condutor com {age} anos: abaixo da idade m\xEDnima ({min}).",
      licenseExpired: "A carta de condu\xE7\xE3o expira antes do fim do aluguer.",
      empty: {
        title: "Sem clientes",
        text: "Os clientes s\xE3o criados a partir de reservas ou manualmente."
      }
    },
    pricing: {
      title: "Pre\xE7os e condi\xE7\xF5es",
      description: "Tarifas, descontos, extras, taxas e regras.",
      general: "Regras gerais",
      currency: "Moeda",
      rounding: "Arredondamento",
      noRounding: "Sem arredondamento",
      minDays: "M\xEDnimo de dias",
      maxDays: "M\xE1ximo de dias",
      grace: "Toler\xE2ncia na devolu\xE7\xE3o (horas)",
      prep: "Prepara\xE7\xE3o entre reservas (horas)",
      requireEmail: "E-mail obrigat\xF3rio no pedido",
      baseNote: "A tarifa base e a cau\xE7\xE3o definem-se em cada viatura (Frota).",
      seasonal: "Tarifas sazonais",
      label: "Nome",
      start: "In\xEDcio",
      end: "Fim",
      multiplier: "Multiplicador",
      scope: "Aplica-se a",
      allVehicles: "Todas as viaturas",
      tiers: "Descontos por dura\xE7\xE3o",
      discountPct: "Desconto (%)",
      extras: "Servi\xE7os adicionais",
      price: "Pre\xE7o",
      penalties: "Penaliza\xE7\xF5es e extras",
      unitLabel: "Unidade",
      unit: { fixed: "Fixo", per_hour: "Por hora", per_km: "Por km", per_day: "Por dia" },
      locations: "Locais e taxas de entrega/recolha",
      fee: "Taxa",
      cancellation: "Regras de cancelamento",
      snapshotNote: "Altera\xE7\xF5es futuras nunca modificam reservas j\xE1 confirmadas (pre\xE7o congelado)."
    },
    payments: {
      title: "Pagamentos",
      description: "Registo manual de valores recebidos e devolvidos.",
      noAutomation: "N\xE3o h\xE1 pagamentos online nem autom\xE1ticos: aqui s\xF3 se registam pagamentos feitos fora do sistema.",
      register: "Registar pagamento",
      registered: "Pagamento registado (apenas em mem\xF3ria).",
      type: "Tipo",
      amount: "Valor",
      date: "Data",
      method: "Meio",
      reference: "Refer\xEAncia/comprovativo",
      by: "Registado por",
      contracted: "Contratado",
      received: "Recebido",
      outstanding: "Em falta",
      depositHeld: "Cau\xE7\xE3o retida",
      edit: "Editar pagamento",
      editReason: "Motivo da edi\xE7\xE3o (obrigat\xF3rio)",
      empty: {
        title: "Sem pagamentos registados",
        text: "Os pagamentos registados aparecem aqui."
      }
    },
    content: {
      title: "Conte\xFAdos",
      description: "Textos, contactos e imagens, em portugu\xEAs e ingl\xEAs.",
      missing: "Falta tradu\xE7\xE3o",
      contacts: "Contactos oficiais",
      legalHint: "Reveja os termos e a pol\xEDtica de privacidade com um jurista antes de os publicar.",
      contactsHint: "Campos vazios ficam ocultos no site.",
      whatsapp: "WhatsApp (n\xFAmero internacional)",
      conditions: "Condi\xE7\xF5es e meios de pagamento (informativo)",
      acceptedPayments: "Meios de pagamento aceites",
      driverRules: "Condi\xE7\xF5es do condutor",
      mileageRules: "Quilometragem, combust\xEDvel e atrasos",
      texts: "Textos",
      banner: "Aviso/banner",
      seo: "Descri\xE7\xE3o SEO",
      images: "Imagens",
      heroImage: "Imagem principal da home",
      detailImage: "Imagem da p\xE1gina Sobre",
      defaultImage: "A usar a imagem ilustrativa por defeito.",
      useDefaultImage: "Usar a imagem por defeito",
      logoNote: "O log\xF3tipo e as fotografias reais ser\xE3o carregados quando a ERAZ os fornecer.",
      question: "Pergunta",
      answer: "Resposta",
      addFaq: "Adicionar pergunta"
    },
    users: {
      title: "Utilizadores",
      description: "Convites, pap\xE9is e desativa\xE7\xE3o.",
      note: "As permiss\xF5es dependem do papel e s\xE3o verificadas no servidor. Um administrador n\xE3o gere superadministradores.",
      invite: "Convidar utilizador",
      sendInvite: "Enviar convite",
      invited: "Convite registado (apenas em mem\xF3ria).",
      role: "Papel",
      active: "Ativo",
      inactive: "Desativado",
      activate: "Ativar",
      deactivate: "Desativar",
      empty: { title: "Sem utilizadores", text: "Convide o primeiro utilizador." }
    },
    reports: {
      title: "Relat\xF3rios",
      description: "Pedidos, convers\xE3o, utiliza\xE7\xE3o e valores.",
      period: "Per\xEDodo",
      last: "\xDAltimos {n} dias",
      custom: "Personalizado",
      requests: "Pedidos",
      conversion: "Convers\xE3o",
      utilization: "Utiliza\xE7\xE3o da frota",
      confirmedCount: "Confirmadas/em curso/conclu\xEDdas",
      money: "Valores",
      estimated: "Estimado (pedidos por confirmar)",
      moneyNote: "Estimado, contratado e efetivamente recebido s\xE3o medidos separadamente.",
      byStatus: "Reservas por estado",
      topVehicles: "Viaturas mais pedidas"
    }
  }
};


  return { get pt() { return pt; } };
  })();

  // src/lib/i18n.js
  const __m5 = (() => {
const { en } = __m6;
const { pt } = __m7;



const LOCALES = ["pt", "en"];
const DEFAULT_LOCALE = "pt";
const LOCALE_STORAGE_KEY = "eraz-lang";
const dictionaries = { pt, en };
const isLocale = (v) => v === "pt" || v === "en";

function translate(locale, key, vars) {
  const value = key.split(".").reduce((node, part) => (node && typeof node === "object" ? node[part] : undefined), dictionaries[locale]);
  if (typeof value !== "string") return key;
  return vars ? value.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? "")) : value;
}

/** Conteúdo pt/en: se faltar o idioma pedido mostra o alternativo. */
function pick(value, locale) {
  const other = locale === "pt" ? "en" : "pt";
  return (value[locale] ?? "").trim() || (value[other] ?? "").trim();
}
const hasMissingTranslation = (v) => Boolean(v.pt.trim()) !== Boolean(v.en.trim());

function detectLocale() {
  try {
    const stored = globalThis.localStorage?.getItem(LOCALE_STORAGE_KEY);
    if (isLocale(stored)) return stored;
  } catch { /* sem armazenamento */ }
  return (globalThis.navigator?.language ?? "").toLowerCase().startsWith("en") ? "en" : "pt";
}
function rememberLocale(l) {
  try { globalThis.localStorage?.setItem(LOCALE_STORAGE_KEY, l); } catch { /* sem armazenamento */ }
}

  return { get translate() { return translate; }, get pick() { return pick; }, get detectLocale() { return detectLocale; }, get rememberLocale() { return rememberLocale; }, get LOCALES() { return LOCALES; }, get DEFAULT_LOCALE() { return DEFAULT_LOCALE; }, get LOCALE_STORAGE_KEY() { return LOCALE_STORAGE_KEY; }, get dictionaries() { return dictionaries; }, get isLocale() { return isLocale; }, get hasMissingTranslation() { return hasMissingTranslation; } };
  })();

  // src/lib/domain/phone.js
  const __m10 = (() => {

function normalizePhone(input) {
  const raw = input.trim().replace(/[\s().-]/g, "");
  if (!raw) return null;
  const international = raw.startsWith("+") || raw.startsWith("00");
  const digits = raw.startsWith("+") ? raw.slice(1) : raw.startsWith("00") ? raw.slice(2) : raw;
  if (!/^\d+$/.test(digits)) return null;
  if (digits.startsWith("244")) return digits.length === 12 ? `+${digits}` : null;
  if (international) return digits.length >= 8 && digits.length <= 15 ? `+${digits}` : null;
  if (digits.length === 9 && /^[29]/.test(digits)) return `+244${digits}`;
  return null;
}
function whatsappLink(phone, message) {
  const normalized = normalizePhone(phone);
  if (!normalized) return null;
  return `https://wa.me/${normalized.slice(1)}?text=${encodeURIComponent(message)}`;
}


  return { get normalizePhone() { return normalizePhone; }, get whatsappLink() { return whatsappLink; } };
  })();

  // src/lib/domain/time.js
  const __m12 = (() => {

const LUANDA_TZ = "Africa/Luanda";
const LUANDA_OFFSET_MS = 60 * 60 * 1e3;
const HOUR_MS = 60 * 60 * 1e3;
const DAY_MS = 24 * HOUR_MS;
function luandaDateKey(input) {
  const d = new Date(input);
  return new Date(d.getTime() + LUANDA_OFFSET_MS).toISOString().slice(0, 10);
}
function luandaLocalToIso(local) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const d = /* @__PURE__ */ new Date(`${local}:00+01:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
function isoToLuandaLocal(iso) {
  return new Date(new Date(iso).getTime() + LUANDA_OFFSET_MS).toISOString().slice(0, 16);
}
const tag = (locale) => locale === "pt" ? "pt-AO" : "en-GB";
function formatDateTime(iso, locale) {
  return new Intl.DateTimeFormat(tag(locale), {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: LUANDA_TZ
  }).format(new Date(iso));
}
function formatDate(iso, locale) {
  return new Intl.DateTimeFormat(tag(locale), { dateStyle: "medium", timeZone: LUANDA_TZ }).format(
    new Date(iso)
  );
}
function formatMoney(amount, currency, locale) {
  return new Intl.NumberFormat(tag(locale), {
    style: "currency",
    currency,
    maximumFractionDigits: 0
  }).format(amount);
}


  return { get DAY_MS() { return DAY_MS; }, get HOUR_MS() { return HOUR_MS; }, get LUANDA_OFFSET_MS() { return LUANDA_OFFSET_MS; }, get LUANDA_TZ() { return LUANDA_TZ; }, get formatDate() { return formatDate; }, get formatDateTime() { return formatDateTime; }, get formatMoney() { return formatMoney; }, get isoToLuandaLocal() { return isoToLuandaLocal; }, get luandaDateKey() { return luandaDateKey; }, get luandaLocalToIso() { return luandaLocalToIso; } };
  })();

  // src/lib/domain/pricing.js
  const __m11 = (() => {
const { DAY_MS, HOUR_MS, luandaDateKey } = __m12;

function rentalDays(pickupAt, returnAt, graceHours) {
  const ms = new Date(returnAt).getTime() - new Date(pickupAt).getTime();
  if (!Number.isFinite(ms) || ms <= 0) return 0;
  return Math.max(1, Math.ceil((ms - graceHours * HOUR_MS) / DAY_MS));
}
function roundTo(value, step) {
  return step > 1 ? Math.round(value / step) * step : Math.round(value);
}
function estimatePrice(input) {
  const days = rentalDays(input.pickupAt, input.returnAt, input.graceHours);
  if (days === 0) return null;
  const start = new Date(input.pickupAt).getTime();
  let subtotal = 0;
  for (let i = 0; i < days; i++) {
    const key = luandaDateKey(start + i * DAY_MS);
    const rule = input.seasonal.find(
      (r) => (r.vehicleId === null || r.vehicleId === input.vehicleId) && key >= r.start && key <= r.end
    );
    subtotal += roundTo(input.dailyRate * (rule ? rule.multiplier : 1), input.rounding);
  }
  const tier = input.tiers.filter((t) => days >= t.minDays).sort((a, b) => b.discountPct - a.discountPct)[0];
  const discount = tier ? roundTo(subtotal * tier.discountPct / 100, input.rounding) : 0;
  const extrasTotal = input.extras.reduce((sum, e) => sum + e.amount, 0);
  const hours = Number(input.driver?.hoursPerDay), rate = Number(input.driver?.hourlyRate);
  const driver = hours > 0 && rate > 0 ? { hoursPerDay: hours, hourlyRate: rate, total: Math.round(days * hours * rate) } : null;
  return {
    ...(driver ? { driver } : {}),
    currency: input.currency,
    dailyRate: input.dailyRate,
    days,
    subtotal,
    discount,
    fees: input.fees,
    extras: input.extras,
    deposit: input.deposit,
    total: subtotal - discount + input.fees + extrasTotal + (driver?.total ?? 0),
    capturedAt: (input.now ?? /* @__PURE__ */ new Date()).toISOString()
  };
}


  return { get estimatePrice() { return estimatePrice; }, get rentalDays() { return rentalDays; } };
  })();

  // src/lib/data/schemas.js
  const __m9 = (() => {
const { normalizePhone } = __m10;
const { rentalDays } = __m11;
const { luandaLocalToIso } = __m12;




/** Mensagens são chaves i18n (validation.*), traduzidas na interface. */
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Valida um pedido de reserva (público ou manual). Devolve { ok, errors } com uma chave de
 * mensagem por campo. rules: { requireEmail, minDays, maxDays, graceHours, now? }
 */
function validateBookingRequest(v, rules) {
  const errors = {};
  const need = (k, min = 1) => { if (!String(v[k] ?? "").trim() || String(v[k]).trim().length < min) errors[k] = "validation.required"; };
  need("name", 2); // local de levantamento/devolução: fixo (espaço da ERAZ), não é pedido ao cliente
  if (String(v.name ?? "").length > 120) errors.name = "validation.tooLong";
  if (String(v.notes ?? "").length > 1000) errors.notes = "validation.tooLong";
  if (!normalizePhone(v.phone ?? "")) errors.phone = errors.phone ?? "validation.phone";
  const email = String(v.email ?? "").trim();
  if (email) { if (!EMAIL.test(email)) errors.email = "validation.email"; }
  else if (rules.requireEmail) errors.email = "validation.required";
  if (v.terms !== true) errors.terms = "validation.termsRequired";
  if (v.serviceType === "with_driver" && v.driverHours !== null && v.driverHours !== undefined && v.driverHours !== "") { const h = Number(v.driverHours); if (!(h >= (rules.driverMinHours ?? 1) && h <= 14)) errors.driverHours = "ext.driverHoursInvalid"; }
  if (v.foreign === true && !String(v.nationality ?? "").trim()) errors.nationality = "validation.required";
  if (String(v.website ?? "") !== "") errors.website = "validation.spam";

  if (!v.pickupAt) errors.pickupAt = "validation.required";
  if (!v.returnAt) errors.returnAt = "validation.required";
  const pickup = v.pickupAt ? luandaLocalToIso(v.pickupAt) : null;
  const ret = v.returnAt ? luandaLocalToIso(v.returnAt) : null;
  if (v.pickupAt && !pickup) errors.pickupAt = "validation.date";
  if (v.returnAt && !ret) errors.returnAt = "validation.date";
  if (pickup && ret) {
    if (new Date(pickup) < (rules.now ?? new Date())) errors.pickupAt = "validation.pickupPast";
    if (new Date(ret) <= new Date(pickup)) errors.returnAt = "validation.returnAfterPickup";
    else {
      const days = rentalDays(pickup, ret, rules.graceHours);
      if (days < rules.minDays) errors.returnAt = "validation.minDays";
      if (days > rules.maxDays) errors.returnAt = "validation.maxDays";
    }
  }
  return { ok: Object.keys(errors).length === 0, errors };
}

function validateCustomer(v) {
  const errors = {};
  if (String(v.name ?? "").trim().length < 2) errors.name = "validation.required";
  if (!normalizePhone(v.phone ?? "")) errors.phone = "validation.phone";
  if (v.email && !EMAIL.test(String(v.email).trim())) errors.email = "validation.email";
  return { ok: Object.keys(errors).length === 0, errors };
}

/** Idade em anos completos numa data de referência. */
function ageOn(birthDate, ref) {
  const b = new Date(`${birthDate}T00:00:00Z`);
  let age = ref.getUTCFullYear() - b.getUTCFullYear();
  const m = ref.getUTCMonth() - b.getUTCMonth();
  if (m < 0 || (m === 0 && ref.getUTCDate() < b.getUTCDate())) age--;
  return age;
}

/** Valida idade mínima e validade da carta face ao fim do aluguer. */
function checkDriver(c, rules, rentalEnd) {
  const age = c.birthDate ? ageOn(c.birthDate, rentalEnd) : null;
  const expired = c.licenseExpiry ? new Date(`${c.licenseExpiry}T23:59:59+01:00`) < rentalEnd : false;
  return { minAge: age, licenseOk: c.licenseExpiry ? !expired : null, underage: age !== null && age < rules.minAge, licenseExpired: expired };
}

  return { get validateBookingRequest() { return validateBookingRequest; }, get validateCustomer() { return validateCustomer; }, get ageOn() { return ageOn; }, get checkDriver() { return checkDriver; } };
  })();

  // src/lib/data/types.js
  const __m13 = (() => {

const BOOKING_STATUSES = [
  "pending",
  "in_review",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "rejected"
];
const ROLES = ["superadmin", "admin", "attendant", "finance"];


  return { get BOOKING_STATUSES() { return BOOKING_STATUSES; }, get ROLES() { return ROLES; } };
  })();

  // src/lib/domain/availability.js
  const __m14 = (() => {
const { HOUR_MS } = __m12;

const BLOCKING_STATUSES = ["confirmed", "in_progress"];
const bookingInterval = (b) => ({ start: b.pickupAt, end: b.returnAt });
function overlaps(a, b) {
  return new Date(a.start) < new Date(b.end) && new Date(b.start) < new Date(a.end);
}
function withPrep(i, prepHours) {
  return {
    start: i.start,
    end: new Date(new Date(i.end).getTime() + prepHours * HOUR_MS).toISOString()
  };
}
function findConflicts(q) {
  const wanted = withPrep(q.range, q.prepHours);
  return {
    bookings: q.bookings.filter(
      (b) => b.vehicleId === q.vehicleId && b.ref !== q.ignoreRef && BLOCKING_STATUSES.includes(b.status) && overlaps(wanted, withPrep(bookingInterval(b), q.prepHours))
    ),
    blocks: q.blocks.filter(
      (p) => p.vehicleId === q.vehicleId && overlaps(wanted, withPrep(p, q.prepHours))
    )
  };
}
function isVehicleAvailable(q) {
  const c = findConflicts(q);
  return c.bookings.length === 0 && c.blocks.length === 0;
}
function calendarConflicts(bookings, blocks, prepHours) {
  const result = /* @__PURE__ */ new Map();
  const live = bookings.filter(
    (b) => b.vehicleId && b.status !== "cancelled" && b.status !== "rejected" && b.status !== "completed"
  );
  for (const b of live) {
    if (!b.vehicleId) continue;
    const blocking = BLOCKING_STATUSES.includes(b.status);
    const clash = findConflicts({
      vehicleId: b.vehicleId,
      range: bookingInterval(b),
      bookings,
      blocks,
      prepHours,
      ignoreRef: b.ref
    });
    if (clash.bookings.length === 0 && clash.blocks.length === 0) continue;
    result.set(b.ref, blocking ? "hard" : "soft");
  }
  return result;
}


  return { get BLOCKING_STATUSES() { return BLOCKING_STATUSES; }, get bookingInterval() { return bookingInterval; }, get calendarConflicts() { return calendarConflicts; }, get findConflicts() { return findConflicts; }, get isVehicleAvailable() { return isVehicleAvailable; }, get overlaps() { return overlaps; }, get withPrep() { return withPrep; } };
  })();

  // src/lib/domain/documents.js
  const __m16 = (() => {

const REQUIRED_DOC_TYPES = ["insurance", "inspection"];
function docState(expiresAt, now, warnDays = 30) {
  const end = (/* @__PURE__ */ new Date(`${expiresAt}T23:59:59+01:00`)).getTime();
  if (end < now.getTime()) return "expired";
  if (end - now.getTime() <= warnDays * 864e5) return "expiring";
  return "valid";
}
function vehicleDocCheck(docs, now, warnDays = 30) {
  const latest = /* @__PURE__ */ new Map();
  for (const d of docs) {
    const cur = latest.get(d.type);
    if (!cur || d.expiresAt > cur.expiresAt) latest.set(d.type, d);
  }
  const expired = [];
  const expiring = [];
  for (const d of latest.values()) {
    const s = docState(d.expiresAt, now, warnDays);
    if (s === "expired") expired.push(d);
    else if (s === "expiring") expiring.push(d);
  }
  return {
    blocked: expired.some((d) => REQUIRED_DOC_TYPES.includes(d.type)),
    expired,
    expiring,
    missing: REQUIRED_DOC_TYPES.filter((t) => !latest.has(t))
  };
}


  return { get REQUIRED_DOC_TYPES() { return REQUIRED_DOC_TYPES; }, get docState() { return docState; }, get vehicleDocCheck() { return vehicleDocCheck; } };
  })();

  // src/lib/domain/dashboard.js
  const __m15 = (() => {
const { BLOCKING_STATUSES } = __m14;
const { vehicleDocCheck } = __m16;
const { DAY_MS, luandaDateKey } = __m12;



const FLEET_STATES = [
  "available",
  "rented",
  "maintenance",
  "unavailable",
  "draft",
  "archived"
];
function fleetState(v, now, bookings, blocks) {
  if (v.archived) return "archived";
  if (!v.published) return "draft";
  const t = now.getTime();
  const active = (p) => new Date(p.start).getTime() <= t && t < new Date(p.end).getTime();
  const block = blocks.find((b) => b.vehicleId === v.id && active(b));
  if (block) return block.kind;
  if (bookings.some((b) => b.vehicleId === v.id && b.status === "in_progress")) return "rented";
  if (bookings.some(
    (b) => b.vehicleId === v.id && BLOCKING_STATUSES.includes(b.status) && active({ start: b.pickupAt, end: b.returnAt })
  ))
    return "rented";
  return "available";
}
function computeDashboard(i) {
  const fleetByState = {
    available: 0,
    rented: 0,
    maintenance: 0,
    unavailable: 0,
    draft: 0,
    archived: 0
  };
  for (const v of i.vehicles) fleetByState[fleetState(v, i.now, i.bookings, i.blocks)]++;
  const t = i.now.getTime();
  const week = t + 7 * DAY_MS;
  const within = (iso) => {
    const x = new Date(iso).getTime();
    return x >= t && x <= week;
  };
  const byTime = (key) => (a, b) => new Date(a[key]).getTime() - new Date(b[key]).getTime();
  const docAlerts = [];
  for (const v of i.vehicles.filter((x) => !x.archived)) {
    const check = vehicleDocCheck(
      i.documents.filter((d) => d.vehicleId === v.id),
      i.now
    );
    check.expired.forEach((doc) => docAlerts.push({ vehicle: v, kind: "expired", doc }));
    check.expiring.forEach((doc) => docAlerts.push({ vehicle: v, kind: "expiring", doc }));
  }
  const months = [];
  const base = new Date(i.now.getTime() + 36e5);
  for (let k = 5; k >= 0; k--) {
    const d = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() - k, 1));
    months.push(d.toISOString().slice(0, 7));
  }
  const monthly = months.map((month) => {
    const inMonth = i.bookings.filter((b) => luandaDateKey(b.createdAt).startsWith(month));
    return {
      month,
      requests: inMonth.length,
      confirmed: inMonth.filter((b) => ["confirmed", "in_progress", "completed"].includes(b.status)).length
    };
  });
  return {
    fleetByState,
    pending: i.bookings.filter((b) => b.status === "pending").length,
    stalePending: i.bookings.filter((b) => b.status === "pending" && i.now.getTime() - new Date(b.createdAt).getTime() > (i.staleHours ?? 4) * 36e5).length,
    confirmed: i.bookings.filter((b) => b.status === "confirmed").length,
    upcomingPickups: i.bookings.filter((b) => b.status === "confirmed" && within(b.pickupAt)).sort(byTime("pickupAt")),
    upcomingReturns: i.bookings.filter((b) => b.status === "in_progress" && within(b.returnAt)).sort(byTime("returnAt")),
    recent: [...i.bookings].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()).slice(0, 5),
    docAlerts,
    monthly
  };
}


  return { get FLEET_STATES() { return FLEET_STATES; }, get computeDashboard() { return computeDashboard; }, get fleetState() { return fleetState; } };
  })();

  // src/lib/domain/payments.js
  const __m17 = (() => {

function financialSummary(contracted, currency, payments) {
  const sum = (type) => payments.filter((p) => p.type === type && p.currency === currency).reduce((s, p) => s + p.amount, 0);
  const received = sum("rental");
  return {
    currency,
    contracted,
    received,
    outstanding: Math.max(contracted - received, 0),
    depositHeld: sum("deposit_in") - sum("deposit_out"),
    extrasReceived: sum("extra")
  };
}
/** Estado da caução a partir dos movimentos: pending | held | returned | withheld (devolvida em parte). */
function depositStatus(required, payments) {
  const sum = (type) => payments.filter((p) => p.type === type).reduce((s, p) => s + p.amount, 0);
  const received = sum("deposit_in"), returned = sum("deposit_out"), held = Math.max(received - returned, 0);
  const status = received === 0 ? "pending" : returned === 0 ? "held" : held === 0 ? "returned" : "withheld";
  return { required: required ?? 0, received, returned, held, status };
}


  return { get depositStatus() { return depositStatus; }, get financialSummary() { return financialSummary; } };
  })();

  // src/lib/domain/transitions.js
  const __m18 = (() => {

const TRANSITIONS = {
  pending: ["in_review", "rejected", "cancelled"],
  in_review: ["confirmed", "rejected", "cancelled"],
  confirmed: ["in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
  rejected: []
};
const REASON_REQUIRED = ["rejected", "cancelled"];
const allowedTransitions = (from) => TRANSITIONS[from];
const canTransition = (from, to) => TRANSITIONS[from].includes(to);
function applyTransition(booking, to, opts) {
  if (!canTransition(booking.status, to)) return { ok: false, error: "not_allowed" };
  const reason = opts.reason?.trim() ?? "";
  if (REASON_REQUIRED.includes(to) && reason.length === 0) {
    return { ok: false, error: "reason_required" };
  }
  const at = (opts.now ?? /* @__PURE__ */ new Date()).toISOString();
  return {
    ok: true,
    booking: {
      ...booking,
      status: to,
      reason: reason || booking.reason,
      history: [
        ...booking.history,
        { at, by: opts.by, kind: "status", from: booking.status, to, detail: reason }
      ]
    }
  };
}


  return { get REASON_REQUIRED() { return REASON_REQUIRED; }, get TRANSITIONS() { return TRANSITIONS; }, get allowedTransitions() { return allowedTransitions; }, get applyTransition() { return applyTransition; }, get canTransition() { return canTransition; } };
  })();

  // src/lib/domain/csv.js
  const __m20 = (() => {

function toCsv(rows) {
  const cell = (v) => {
    if (v === null) return "";
    let s = String(v);
    if (/^[=+\-@\t\r]/.test(s) && typeof v === "string") s = `'${s}`;
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\n");
}


  return { get toCsv() { return toCsv; } };
  })();

  // src/lib/domain/permissions.js
  const __m21 = (() => {

const MATRIX = {
  superadmin: [
    "fleet",
    "pricing",
    "content",
    "bookings",
    "bookings.read",
    "customers",
    "checkinout",
    "payments.record",
    "payments.manage",
    "reports",
    "export",
    "users"
  ],
  admin: [
    "fleet",
    "pricing",
    "content",
    "bookings",
    "bookings.read",
    "customers",
    "checkinout",
    "payments.record",
    "payments.manage",
    "reports",
    "export",
    "users"
  ],
  attendant: ["bookings", "bookings.read", "customers", "checkinout", "payments.record"],
  finance: ["bookings.read", "payments.record", "payments.manage"]
};
const can = (role, permission) => MATRIX[role].includes(permission);
const canManageRole = (actor, target) => can(actor, "users") && (actor === "superadmin" || target !== "superadmin");


  return { get can() { return can; }, get canManageRole() { return canManageRole; } };
  })();

  // src/ui/dom.js
  const __m22 = (() => {

/** Template seguro: interpolações são escapadas (anti-XSS) a menos que sejam raw(). */
const ESC = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]);
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
const raw = (s) => new Raw(String(s));
const part = (v) => (v instanceof Raw ? v.s : Array.isArray(v) ? v.map(part).join("") : v === null || v === undefined || v === false ? "" : esc(v));
function html(strings, ...vals) {
  let out = "";
  strings.forEach((s, i) => { out += s + (i < vals.length ? part(vals[i]) : ""); });
  return new Raw(out);
}
const mount = (el, r) => { el.innerHTML = r.s; };
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const debounce = (fn, ms = 250) => { let id; return (...a) => { clearTimeout(id); id = setTimeout(() => fn(...a), ms); }; };

  return { get html() { return html; }, get esc() { return esc; }, get raw() { return raw; }, get mount() { return mount; }, get $() { return $; }, get $$() { return $$; }, get debounce() { return debounce; } };
  })();

  // src/ui/icons.js
  const __m23 = (() => {
const { raw } = __m22;

const P = {
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>', menu: '<path d="M4 6h16M4 12h16M4 18h16"/>', x: '<path d="M6 6l12 12M18 6L6 18"/>',
  msg: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>', pin: '<path d="M12 21s7-6.2 7-11a7 7 0 1 0-14 0c0 4.8 7 11 7 11z"/><circle cx="12" cy="10" r="2.5"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>', mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 7l9 6 9-6"/>',
  car: '<path d="M5 16l1.5-5h11L19 16M3 16h18v3H3zM7 19v2M17 19v2"/>', clip: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4h6v3H9zM9 12h6M9 16h4"/>',
  check: '<circle cx="12" cy="12" r="9"/><path d="M8 12l3 3 5-6"/>', key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  bell: '<path d="M6 17V11a6 6 0 1 1 12 0v6l2 2H4zM10 21h4"/>', trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', up: '<path d="M12 19V5M6 11l6-6 6 6"/>', down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  download: '<path d="M12 4v11M7 11l5 5 5-5M5 20h14"/>', plus: '<path d="M12 5v14M5 12h14"/>', print: '<path d="M7 9V3h10v6M6 17H4v-6h16v6h-2M7 14h10v7H7z"/>', star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
};
const icon = (name, size = 18) => raw(`<svg aria-hidden="true" focusable="false" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name]}</svg>`);

  return { get icon() { return icon; } };
  })();

  // src/ui/admin-ui.js
  const __m19 = (() => {
const { toCsv } = __m20;
const { can } = __m21;
const { translate } = __m5;
const { $, $$, esc, html, mount, raw } = __m22;
const { icon } = __m23;






/** Estado do painel: utilizador autenticado (papel real, vindo da API) e idioma. */
const A = { user: null, role: "finance", lang: "pt", rerender: () => {} };
const t = (k, v) => translate(A.lang, k, v);
const can$ = (p) => can(A.role, p);
const actor = () => A.user?.name ?? "";
const go = (hash) => { location.hash = hash; };
const href = (h) => `#${h}`;

function toast(message, error = false) {
  let box = $("#toasts");
  if (!box) { document.body.insertAdjacentHTML("beforeend", `<div id="toasts" class="toasts" role="status" aria-live="polite"></div>`); box = $("#toasts"); }
  const el = document.createElement("div"); el.className = `toast${error ? " toast--error" : ""}`; el.textContent = message; box.appendChild(el);
  setTimeout(() => el.remove(), 4000);
}

/** Executa uma mutação, mostra toast e volta a desenhar a vista atual. */
async function act(fn, successKey) {
  try { const r = await fn(); if (successKey) toast(t(successKey)); A.rerender(); return r; }
  catch (e) { console.error(e); toast(t("common.error"), true); return undefined; }
}

const pageHeader = (title, description = "", actions = "") => html`<div class="page-header"><div><h1>${title}</h1>${description ? html`<p>${description}</p>` : ""}</div>${actions ? html`<div class="actions">${raw(actions)}</div>` : ""}</div>`;
const panel = (title, body, cls = "") => html`<section class="panel ${cls}">${title ? html`<h2>${title}</h2>` : ""}${body}</section>`;
const kpi = (label, value, hint = "") => html`<div class="kpi"><p class="kpi-label">${label}</p><p class="kpi-value">${value}</p>${hint ? html`<p class="kpi-hint">${hint}</p>` : ""}</div>`;
const badge = (status) => html`<span class="badge badge--${status}">${t(`status.${status}`)}</span>`;
const empty = (title, text = "") => html`<div class="state-box"><h3>${title}</h3>${text ? html`<p>${text}</p>` : ""}</div>`;
const loadingBlock = () => html`<div role="status"><span class="sr-only">${t("common.loading")}</span><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>`;
const errorBlock = () => html`<div role="alert" class="state-box state-box--error"><p><strong>${t("common.error")}</strong></p></div>`;
const noAccess = () => empty(t("admin.noAccess.title"), t("admin.noAccess.text"));
const field = (id, label, control, hint = "") => html`<div class="field"><label for="${id}">${label}</label>${control}${hint ? html`<p class="hint">${hint}</p>` : ""}<p class="field-error" id="${id}-error" role="alert"></p></div>`;
const options = (list, selected = "") => list.map(([v, l]) => html`<option value="${v}" ${String(v) === String(selected) ? raw("selected") : ""}>${l}</option>`);
const selectEl = (id, list, selected = "", attrs = "") => html`<select id="${id}" ${raw(attrs)}>${options(list, selected)}</select>`;
const val = (id, root = document) => $(`#${id}`, root)?.value ?? "";
const setError = (id, key, root = document) => {
  const e = $(`#${id}-error`, root); const i = $(`#${id}`, root);
  if (e) e.textContent = key ? t(key) : "";
  if (i) { if (key) { i.setAttribute("aria-invalid", "true"); i.setAttribute("aria-describedby", `${id}-error`); } else { i.removeAttribute("aria-invalid"); i.removeAttribute("aria-describedby"); } }
};
function downloadCsv(filename, rows) {
  const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a"); a.href = url; a.download = filename; a.click(); URL.revokeObjectURL(url);
}

/**
 * Tabela com pesquisa, filtros, ordenação e paginação (em cliente, sobre a camada de dados).
 * columns: [{id, header, cell(row), sort?(row)}]; filters: [{id,label,options:[[v,l]],test(row,v)}]
 */
function mountTable(host, o) {
  const st = { search: "", filters: {}, sort: null, page: 1 };
  const pageSize = o.pageSize ?? 10;
  mount(host, html`<div class="table-wrap-outer"><div class="toolbar" role="search">
    ${o.searchText ? html`<div class="field grow"><label for="${o.caption}-s">${t("common.search")}</label><input id="${o.caption}-s" type="search"></div>` : ""}
    ${(o.filters ?? []).map((f) => html`<div class="field"><label for="${o.caption}-${f.id}">${f.label}</label><select id="${o.caption}-${f.id}"><option value="">${t("common.all")}</option>${options(f.options)}</select></div>`)}
    ${raw(o.toolbar ?? "")}</div><div class="tbl"></div></div>`);
  const body = $(".tbl", host);
  const draw = () => {
    let rows = o.rows ?? [];
    const q = st.search.trim().toLowerCase();
    if (q && o.searchText) rows = rows.filter((r) => o.searchText(r).toLowerCase().includes(q));
    for (const f of o.filters ?? []) if (st.filters[f.id]) rows = rows.filter((r) => f.test(r, st.filters[f.id]));
    const col = st.sort && o.columns.find((c) => c.id === st.sort.id);
    if (col?.sort) rows = [...rows].sort((a, b) => { const x = col.sort(a), y = col.sort(b); return (x < y ? -1 : x > y ? 1 : 0) * st.sort.dir; });
    if (!rows.length) return mount(body, empty(o.empty.title, o.empty.text ?? ""));
    const pages = Math.max(1, Math.ceil(rows.length / pageSize)); st.page = Math.min(st.page, pages);
    const vis = rows.slice((st.page - 1) * pageSize, st.page * pageSize);
    mount(body, html`<div class="table-wrap"><table><caption class="sr-only">${o.caption}</caption><thead><tr>${o.columns.map((c) => {
      const dir = st.sort?.id === c.id ? st.sort.dir : 0;
      return html`<th scope="col" aria-sort="${dir === 1 ? "ascending" : dir === -1 ? "descending" : "none"}">${c.sort ? html`<button type="button" class="th-sort" data-sort="${c.id}">${c.header} ${dir === 1 ? "▲" : dir === -1 ? "▼" : "↕"}</button>` : c.header}</th>`;
    })}</tr></thead><tbody>${vis.map((r) => html`<tr>${o.columns.map((c) => html`<td>${c.cell(r)}</td>`)}</tr>`)}</tbody></table></div>
      <div class="pagination" role="navigation" aria-label="${t("common.pagination")}"><span class="muted">${t("common.results", { n: rows.length })}</span><div><button class="btn btn-outline btn-sm" data-pg="-1" ${st.page <= 1 ? raw("disabled") : ""}>${t("common.previous")}</button> <span>${t("common.pageOf", { page: st.page, pages })}</span> <button class="btn btn-outline btn-sm" data-pg="1" ${st.page >= pages ? raw("disabled") : ""}>${t("common.next")}</button></div></div>`);
    $$("[data-sort]", body).forEach((b) => b.addEventListener("click", () => { const id = b.dataset.sort; st.sort = { id, dir: st.sort?.id === id && st.sort.dir === 1 ? -1 : 1 }; draw(); }));
    $$("[data-pg]", body).forEach((b) => b.addEventListener("click", () => { st.page += Number(b.dataset.pg); draw(); }));
    o.onDraw?.(body);
  };
  $(`#${o.caption}-s`, host)?.addEventListener("input", (e) => { st.search = e.target.value; st.page = 1; draw(); });
  for (const f of o.filters ?? []) $(`#${o.caption}-${f.id}`, host).addEventListener("change", (e) => { st.filters[f.id] = e.target.value; st.page = 1; draw(); });
  draw();
  return { redraw: draw };
}



  return { get toast() { return toast; }, get act() { return act; }, get downloadCsv() { return downloadCsv; }, get mountTable() { return mountTable; }, get A() { return A; }, get t() { return t; }, get can$() { return can$; }, get actor() { return actor; }, get go() { return go; }, get href() { return href; }, get pageHeader() { return pageHeader; }, get panel() { return panel; }, get kpi() { return kpi; }, get badge() { return badge; }, get empty() { return empty; }, get loadingBlock() { return loadingBlock; }, get errorBlock() { return errorBlock; }, get noAccess() { return noAccess; }, get field() { return field; }, get options() { return options; }, get selectEl() { return selectEl; }, get val() { return val; }, get setError() { return setError; }, get $() { return $; }, get $$() { return $$; }, get esc() { return esc; }, get html() { return html; }, get mount() { return mount; }, get raw() { return raw; }, get icon() { return icon; } };
  })();

  // src/ui/admin-views-1.js
  const __m8 = (() => {
const data = __m1;
const { eagleIcon, installBrandSprite, wordmark } = __m4;
const { validateBookingRequest } = __m9;
const { BOOKING_STATUSES } = __m13;
const { calendarConflicts } = __m14;
const { computeDashboard, FLEET_STATES } = __m15;
const { vehicleDocCheck } = __m16;
const { depositStatus, financialSummary } = __m17;
const { whatsappLink } = __m10;
const { DAY_MS, formatDate, formatDateTime, formatMoney, luandaDateKey } = __m12;
const { allowedTransitions, REASON_REQUIRED } = __m18;
const { pick } = __m5;
const { A, act, badge, can$, downloadCsv, empty, errorBlock, field, go, href, html, kpi, mount, mountTable, noAccess, options, pageHeader, panel, raw, selectEl, setError, t, toast, val, actor, $, $$, esc } = __m19;














const vname = (vs, id) => { const v = vs.find((x) => x.id === id); return v ? `${v.brand} ${v.model}` : "—"; };
const loc = (settings, value) => { if (value === "eraz") return A.lang === "pt" ? "Espaço ERAZ" : "ERAZ premises"; const l = settings.locations.find((x) => x.id === value); return l ? pick(l.name, A.lang) : value || "—"; };
const money = (n, c) => formatMoney(n, c, A.lang);
const bar = (label, value, max, cls = "") => html`<div class="bar-row"><span>${label}</span><div class="bar"><i class="${cls}" style="width:${max ? Math.round((value / max) * 100) : 0}%"></i></div><strong>${value}</strong></div>`;

async function dashboard(view) {
  if (!can$("bookings.read") && !can$("fleet")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const d = computeDashboard({ vehicles: s.vehicles, documents: s.documents, bookings: s.bookings, blocks: s.blocks, now: new Date(), staleHours: s.settings.staleHours ?? 4 });
  const maxM = Math.max(1, ...d.monthly.map((m) => m.requests));
  const list = (items, fn) => (items.length ? html`<ul class="plain">${items.map(fn)}</ul>` : html`<p class="muted">${t("common.none")}</p>`);
  const ref = (b) => html`<a class="link" href="${href(`/reservas/${b.ref}`)}">${b.ref}</a>`;
  mount(view, html`${pageHeader(t("admin.dashboard.title"), t("admin.dashboard.description", { actor: actor() }))}
    ${d.stalePending > 0 ? html`<div class="alert" role="alert"><strong>${t("ext.stale", { n: d.stalePending, h: s.settings.staleHours ?? 4 })}</strong> <a class="link" href="#/reservas">${t("ext.seePending")}</a></div>` : ""}
    ${s.vehicles.length === 0 && s.bookings.length === 0 ? empty(t("admin.dashboard.empty.title"), t("admin.dashboard.empty.text")) : ""}
    <div class="grid grid-4">${kpi(t("admin.dashboard.available"), d.fleetByState.available)}${kpi(t("admin.dashboard.rented"), d.fleetByState.rented)}${kpi(t("admin.dashboard.pending"), d.pending)}${kpi(t("admin.dashboard.confirmed"), d.confirmed)}</div>
    <div class="grid grid-2">
      ${panel(t("admin.dashboard.fleetByState"), html`<ul class="plain">${FLEET_STATES.map((st) => html`<li class="between"><span>${t(`fleetState.${st}`)}</span><strong>${d.fleetByState[st]}</strong></li>`)}</ul>`)}
      ${panel(t("admin.dashboard.monthly"), html`${d.monthly.map((m) => html`<div class="bar-group"><span class="bar-label">${m.month}</span>${bar(t("admin.dashboard.requests"), m.requests, maxM)}${bar(t("admin.dashboard.confirmedShort"), m.confirmed, maxM, "ok")}</div>`)}`)}
      ${panel(t("admin.dashboard.pickups"), list(d.upcomingPickups, (b) => html`<li>${ref(b)} · ${vname(s.vehicles, b.vehicleId)} · ${formatDateTime(b.pickupAt, A.lang)}</li>`))}
      ${panel(t("admin.dashboard.returns"), list(d.upcomingReturns, (b) => html`<li>${ref(b)} · ${vname(s.vehicles, b.vehicleId)} · ${formatDateTime(b.returnAt, A.lang)}</li>`))}
      ${panel(t("admin.dashboard.recent"), list(d.recent, (b) => html`<li class="between"><span>${ref(b)} · ${b.customerName}</span>${badge(b.status)}</li>`))}
      ${panel(t("admin.dashboard.docAlerts"), list(d.docAlerts, (a) => html`<li><strong class="${a.kind === "expired" ? "danger" : "warn"}">${t(`docState.${a.kind}`)}</strong> · ${vname(s.vehicles, a.vehicle.id)} · ${t(`docType.${a.doc.type}`)} · ${a.doc.expiresAt}</li>`))}
    </div>`);
}

async function bookings(view) {
  if (!can$("bookings.read")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const rows = [...s.bookings].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  mount(view, html`${pageHeader(t("admin.bookings.title"), t("admin.bookings.description"), `${can$("export") ? `<button class="btn btn-outline" id="exp">${t("common.exportCsv")}</button>` : ""}${can$("bookings") ? `<a class="btn btn-primary" href="#/reservas/nova">+ ${t("admin.bookings.new")}</a>` : ""}`)}<div id="tbl"></div>`);
  mountBookingsTable($("#tbl"), rows, s, "", "", "");
  $("#exp")?.addEventListener("click", () => downloadCsv("reservas.csv", [["ref", "status", "customer", "phone", "vehicle", "pickup", "return"], ...rows.map((b) => [b.ref, b.status, b.customerName, b.phone, vname(s.vehicles, b.vehicleId), b.pickupAt, b.returnAt])]));
}

function mountBookingsTable(host, rows, s, status, from, to) {
  mountTable(host, {
    caption: "bookings", rows, rowKey: (b) => b.ref,
    searchText: (b) => `${b.ref} ${b.customerName} ${b.phone} ${vname(s.vehicles, b.vehicleId)}`,
    filters: [{ id: "status", label: t("admin.bookings.status"), options: BOOKING_STATUSES.map((x) => [x, t(`status.${x}`)]), test: (b, v) => b.status === v }],
    toolbar: `<div class="field"><label for="bk-from">${esc(t("admin.bookings.from"))}</label><input id="bk-from" type="date" value="${esc(from)}"></div><div class="field"><label for="bk-to">${esc(t("admin.bookings.to"))}</label><input id="bk-to" type="date" value="${esc(to)}"></div>`,
    empty: { title: t("admin.bookings.empty.title"), text: t("admin.bookings.empty.text") },
    columns: [
      { id: "ref", header: t("admin.bookings.ref"), sort: (b) => b.ref, cell: (b) => html`<a class="link" href="${href(`/reservas/${b.ref}`)}">${b.ref}</a>` },
      { id: "customer", header: t("admin.bookings.customer"), sort: (b) => b.customerName, cell: (b) => html`${b.customerName}${b.read ? "" : html` <span class="tag-new">${t("common.new")}</span>`}` },
      { id: "vehicle", header: t("admin.bookings.vehicle"), cell: (b) => vname(s.vehicles, b.vehicleId) },
      { id: "pickup", header: t("admin.bookings.pickup"), sort: (b) => b.pickupAt, cell: (b) => formatDateTime(b.pickupAt, A.lang) },
      { id: "return", header: t("admin.bookings.return"), sort: (b) => b.returnAt, cell: (b) => formatDateTime(b.returnAt, A.lang) },
      { id: "status", header: t("admin.bookings.status"), sort: (b) => b.status, cell: (b) => badge(b.status) },
    ],
  });
  const sel = $("#bookings-status", host); if (sel && status) { sel.value = status; sel.dispatchEvent(new Event("change")); }
  const refilter = () => { const f = val("bk-from"), tt = val("bk-to"); const st = $("#bookings-status", host)?.value ?? ""; host.innerHTML = ""; mountBookingsTable(host, rows.filter((b) => { const day = luandaDateKey(b.pickupAt); return (!f || day >= f) && (!tt || day <= tt); }), s, st, f, tt); };
  $("#bk-from", host).addEventListener("change", refilter); $("#bk-to", host).addEventListener("change", refilter);
}

async function bookingNew(view) {
  if (!can$("bookings")) return mount(view, noAccess());
  const [s, vehicles] = await Promise.all([data.getSettings(), data.listAllVehicles()]);
  mount(view, html`${pageHeader(t("admin.bookings.new"), t("admin.bookings.newDescription"))}${panel("", html`<form class="form-grid-2" novalidate>
    ${field("vehicleId", t("form.vehicle"), selectEl("vehicleId", [["", t("form.anyVehicle")], ...vehicles.filter((v) => !v.archived).map((v) => [v.id, `${v.brand} ${v.model}`])]))}<span></span>
    ${field("pickupAt", t("form.pickupAt"), raw('<input id="pickupAt" type="datetime-local">'))}${field("returnAt", t("form.returnAt"), raw('<input id="returnAt" type="datetime-local">'))}
    ${field("name", t("form.name"), raw('<input id="name">'))}${field("phone", t("form.phone"), raw('<input id="phone" type="tel">'))}
    ${field("email", s.requireEmail ? t("form.email") : t("form.emailOptional"), raw('<input id="email" type="email">'))}
    ${field("serviceType", t("ext.service"), selectEl("serviceType", [["self_drive", t("ext.selfDrive")], ["with_driver", t("ext.withDriver")]]), t("admin.bookings.serviceHint"))}<span></span>
    ${field("nationality", t("ext.nationality"), raw('<input id="nationality">'))}<span></span>
    ${field("initialStatus", t("admin.bookings.initialStatus"), selectEl("initialStatus", [["in_review", t("status.in_review")], ["confirmed", t("status.confirmed")]], "in_review"), t("admin.bookings.initialStatusHint"))}<span></span>
    <div class="span-2">${field("notes", t("form.notes"), raw('<textarea id="notes"></textarea>'))}</div>
    <div class="span-2"><button class="btn btn-primary" type="submit">${t("common.create")}</button></div></form>`)}`);
  $("form", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = { vehicleId: val("vehicleId") || null, pickupAt: val("pickupAt"), returnAt: val("returnAt"), pickupLocation: "eraz", returnLocation: "eraz", name: val("name"), phone: val("phone"), email: val("email"), notes: val("notes"), terms: true, website: "", serviceType: val("serviceType"), driverHours: null, initialStatus: val("initialStatus") || "in_review", foreign: !!val("nationality").trim(), nationality: val("nationality") };
    const { ok, errors } = validateBookingRequest(v, { requireEmail: s.requireEmail, minDays: s.minDays, maxDays: s.maxDays, graceHours: s.graceHours, driverMinHours: 1 });
    for (const k of ["vehicleId", "pickupAt", "returnAt", "name", "phone", "email", "notes"]) setError(k, errors[k] ?? null);
    if (!ok) return;
    let b;
    try { b = await data.createBookingManual(v, actor()); }
    catch (ex) {
      if (ex?.code === "period_unavailable" || ex?.code === "no_driver_available") return toast(t(ex.code === "no_driver_available" ? "form.availability.busyDriver" : "form.availability.busyVehicle"), true);
      throw ex;
    }
    if (b.statusError) toast(t("admin.bookings.createdNotConfirmed", { error: t(`admin.booking.error.${b.statusError}`) }), true);
    else toast(t("admin.bookings.created"));
    go(`/reservas/${b.ref}`);
  });
}

async function bookingDetail(view, ref) {
  if (!can$("bookings.read")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const b = s.bookings.find((x) => x.ref === ref);
  if (!b) return mount(view, empty(t("admin.booking.notFound")));
  if (!b.read) data.markBookingRead(ref);
  const v = s.vehicles.find((x) => x.id === b.vehicleId);
  const docs = v ? vehicleDocCheck(s.documents.filter((d) => d.vehicleId === v.id), new Date()) : null;
  const pays = s.payments.filter((p) => p.bookingRef === b.ref);
  const price = b.snapshot ?? b.estimate; const cur = price?.currency ?? "AOA";
  const fin = b.snapshot ? financialSummary(b.snapshot.total, b.snapshot.currency, pays) : null;
  const dep = depositStatus(b.snapshot?.deposit, pays);
  const insp = s.inspections.filter((i) => i.bookingRef === b.ref);
  const next = allowedTransitions(b.status);
  const wa = whatsappLink(b.phone, `${t("whatsapp.greeting")}\n${t("whatsapp.ref")}: ${b.ref}`);
  const dl = (k, val) => html`<dt>${k}</dt><dd>${val}</dd>`;
  mount(view, html`${pageHeader(b.ref, `${b.customerName} · ${b.phone}`, `${badge(b.status).s}${wa ? `<a class="btn btn-outline" href="${esc(wa)}" target="_blank" rel="noopener noreferrer">${t("common.whatsapp")}</a>` : ""}<a class="btn btn-outline" href="#/reservas/${esc(b.ref)}/imprimir">${t("admin.booking.print")}</a>`)}
  <div class="grid grid-2">
    ${panel(t("admin.booking.details"), html`<dl class="dl">${dl(t("admin.bookings.vehicle"), v ? html`<a class="link" href="${href(`/frota/${v.id}`)}">${v.brand} ${v.model}</a>` : t("admin.booking.noVehicle"))}${dl(t("admin.bookings.pickup"), `${formatDateTime(b.pickupAt, A.lang)} · ${loc(s.settings, b.pickupLocation)}`)}${dl(t("admin.bookings.return"), `${formatDateTime(b.returnAt, A.lang)} · ${loc(s.settings, b.returnLocation)}`)}${dl(t("form.email"), b.email ?? "—")}${dl(t("ext.service"), b.serviceType === "with_driver" ? `${t("ext.withDriver")} · ${b.driverHoursPerDay} ${t("ext.hoursPerDay")}` : t("ext.selfDrive"))}${b.foreign ? dl(t("ext.nationality"), b.nationality || "—") : ""}${dl(t("admin.booking.sourceLabel"), t(`admin.booking.source.${b.source}`))}${dl(t("form.notes"), b.notes || "—")}${b.reason ? dl(t("admin.booking.reason"), b.reason) : ""}${b.docOverrideReason ? dl(t("admin.booking.override"), b.docOverrideReason) : ""}</dl>`)}
    ${panel(b.snapshot ? t("admin.booking.snapshot") : t("admin.booking.estimate"), price ? html`<dl class="dl">${dl(t("form.estimate.days"), price.days)}${dl(t("form.estimate.subtotal"), money(price.subtotal, cur))}${dl(t("form.estimate.discount"), `−${money(price.discount, cur)}`)}${dl(t("form.estimate.fees"), money(price.fees, cur))}${price.driver ? dl(t("ext.estimateDriver", { hours: price.driver.hoursPerDay, days: price.days }), money(price.driver.total, cur)) : ""}${dl(t("form.estimate.total"), money(price.total, cur))}${dl(t("form.estimate.deposit"), money(price.deposit, cur))}</dl><p class="hint">${b.snapshot ? t("admin.booking.snapshotNote") : t("form.estimate.disclaimer")}</p>
      ${fin ? html`<dl class="dl sep">${dl(t("admin.payments.contracted"), money(fin.contracted, cur))}${dl(t("admin.payments.received"), money(fin.received, cur))}${dl(t("admin.payments.outstanding"), money(fin.outstanding, cur))}${dl(t("admin.payments.depositHeld"), money(fin.depositHeld, cur))}</dl>` : ""}` : html`<p class="muted">${t("admin.booking.noPrice")}</p>`)}
    ${b.serviceType === "with_driver" ? panel(t("ext.driverPanel"), html`<p>${b.driverHoursPerDay} ${t("ext.hoursPerDay")} · ${b.driverName ?? t("ext.driverUnassigned")}</p>${can$("bookings") ? html`${field("drv-name", t("ext.driverName"), raw(`<input id="drv-name" value="${esc(b.driverName ?? "")}">`))}<button class="btn btn-outline" id="drv-save">${t("common.save")}</button>` : ""}`) : ""}
    ${b.snapshot ? panel(t("ext.depositTitle"), html`<dl class="dl">${dl(t("ext.depositRequired"), money(b.snapshot.deposit, cur))}${dl(t("ext.depositReceived"), money(dep.received, cur))}${dl(t("ext.depositReturned"), money(dep.returned, cur))}${dl(t("ext.depositHeld"), money(dep.held, cur))}${dl(t("admin.bookings.status"), t(`ext.dep.${dep.status}`))}</dl>${can$("payments.record") ? html`<a class="link" href="#/pagamentos">${t("admin.payments.register")}</a>` : ""}`) : ""}
    ${panel(t("admin.booking.changeStatus"), !can$("bookings") || next.length === 0 ? html`<p class="muted">${next.length === 0 ? t("admin.booking.finalStatus") : t("admin.noAccess.text")}</p>` : html`<div class="stack">
      ${field("to", t("admin.booking.newStatus"), selectEl("to", [["", t("form.select")], ...next.map((x) => [x, t(`status.${x}`)])]))}
      <div id="reason-box" hidden>${field("reason", t("admin.booking.reasonRequired"), raw('<textarea id="reason"></textarea>'))}</div>
      <div id="override-box" class="alert" role="alert" hidden><strong>${t("admin.booking.docsBlocked")}</strong>${A.role === "admin" || A.role === "superadmin" ? field("override", t("admin.booking.overrideReason"), raw('<input id="override">')) : html`<p>${t("admin.booking.docsBlockedRole")}</p>`}</div>
      <button class="btn btn-primary" id="apply" disabled>${t("admin.booking.apply")}</button><p class="hint">${t("admin.booking.manualNote")}</p></div>`)}
    ${panel(t("admin.booking.notes"), html`<p class="pre">${b.internalNotes || t("common.none")}</p>${can$("bookings") ? html`${field("note", t("admin.booking.addNote"), raw('<textarea id="note"></textarea>'))}<button class="btn btn-outline" id="add-note">${t("common.save")}</button>` : ""}`)}
    ${panel(t("admin.booking.inspections"), html`${insp.length ? html`<ul class="plain">${insp.map((i) => html`<li>${t(`admin.inspections.kind.${i.kind}`)} · ${formatDateTime(i.at, A.lang)} · ${i.odometer} km · ${i.fuel}%</li>`)}</ul>` : html`<p class="muted">${t("common.none")}</p>`}${can$("checkinout") ? html`<a class="link" href="#/entregas">${t("admin.booking.goInspections")}</a>` : ""}`)}
    ${panel(t("admin.booking.historyTitle"), html`<ol class="timeline">${[...b.history].reverse().map((h) => html`<li><span class="muted">${formatDateTime(h.at, A.lang)} · ${h.by}</span><br>${t(`admin.booking.history.${h.kind}`)}${h.to ? ` → ${t(`status.${h.to}`)}` : ""}${h.detail ? ` — ${h.detail}` : ""}</li>`)}</ol>`)}
  </div>`);
  const toSel = $("#to", view);
  if (toSel) {
    const apply = $("#apply", view);
    const sync = () => {
      const to = toSel.value;
      $("#reason-box", view).hidden = !REASON_REQUIRED.includes(to);
      $("#override-box", view).hidden = !(to === "confirmed" && docs?.blocked);
      apply.disabled = !to;
    };
    toSel.addEventListener("change", sync);
    apply.addEventListener("click", async () => {
      const to = toSel.value; const reason = val("reason", view) || null; const override = val("override", view) || null;
      if (REASON_REQUIRED.includes(to) && !reason?.trim()) return setError("reason", "validation.required", view);
      const r = await data.transitionBooking(ref, to, { by: actor(), reason, overrideReason: override, role: A.role });
      if (r.ok) { toast(t("admin.booking.statusChanged")); A.rerender(); } else toast(t(`admin.booking.error.${r.error}`), true);
    });
  }
  $("#drv-save", view)?.addEventListener("click", async () => { await act(() => data.assignDriver(ref, val("drv-name", view), actor()), "common.saved"); });
  $("#add-note", view)?.addEventListener("click", async () => { const text = val("note", view).trim(); if (text) await act(() => data.addInternalNote(ref, text, actor()), "admin.booking.noteAdded"); });
}

async function bookingPrint(view, ref) {
  installBrandSprite();
  if (!can$("bookings.read")) return mount(view, noAccess());
  const [s, pricing, content] = await Promise.all([data.getAdminSnapshot(), data.getPricing(), data.getContent()]);
  const b = s.bookings.find((x) => x.ref === ref);
  if (!b) return mount(view, empty(t("admin.booking.notFound")));
  const price = b.snapshot ?? b.estimate; const cur = price?.currency ?? "AOA";
  const fill = { referencia: b.ref, cliente: b.customerName, telefone: b.phone, viatura: vname(s.vehicles, b.vehicleId), levantamento: `${formatDateTime(b.pickupAt, A.lang)} · ${loc(s.settings, b.pickupLocation)}`, devolucao: `${formatDateTime(b.returnAt, A.lang)} · ${loc(s.settings, b.returnLocation)}`, total: price ? money(price.total, cur) : "—", caucao: price ? money(price.deposit, cur) : "—", servico: b.serviceType === "with_driver" ? `${t("ext.withDriver")} (${b.driverHoursPerDay} ${t("ext.hoursPerDay")})` : t("ext.selfDrive"), motorista: b.driverName ?? "—" };
  const tpl = pick(content.contractTemplate ?? { pt: "", en: "" }, A.lang)?.replace(/\{\{(\w+)\}\}/g, (_, k) => fill[k] ?? "");
  const row = (k, v) => html`<tr><th scope="row">${k}</th><td>${v}</td></tr>`;
  mount(view, html`<div class="print-sheet"><div class="no-print between"><a class="btn btn-outline" href="#/reservas/${esc(ref)}">${t("common.back")}</a><button class="btn btn-primary" id="do-print">${t("admin.booking.print")}</button></div>
    <header class="print-brand">${raw(eagleIcon())}${raw(wordmark())}</header><h1>${t("admin.print.title")}</h1><p>${b.ref}</p><table><tbody>
    ${row(t("admin.bookings.customer"), `${b.customerName} · ${b.phone}`)}${row(t("admin.bookings.vehicle"), vname(s.vehicles, b.vehicleId))}${row(t("admin.bookings.pickup"), `${formatDateTime(b.pickupAt, A.lang)} · ${loc(s.settings, b.pickupLocation)}`)}${row(t("admin.bookings.return"), `${formatDateTime(b.returnAt, A.lang)} · ${loc(s.settings, b.returnLocation)}`)}${row(t("admin.bookings.status"), t(`status.${b.status}`))}
    ${price ? row(b.snapshot ? t("admin.booking.snapshot") : t("admin.booking.estimate"), `${price.days} × ${money(price.dailyRate, cur)} — ${t("form.estimate.total")}: ${money(price.total, cur)}`) : ""}${price ? row(t("form.estimate.deposit"), money(price.deposit, cur)) : ""}</tbody></table>
    ${tpl?.trim() ? html`<section class="contract">${tpl.split(/\n+/).map((x) => html`<p>${x}</p>`)}</section>` : html`<p class="hint no-print">${t("ext.contractEmpty")}</p>`}
    ${[pick(s.settings.driverRules, A.lang), pick(s.settings.mileageRules, A.lang), pick(pricing.cancellation, A.lang)].filter(Boolean).map((p) => html`<p>${p}</p>`)}
    <div class="signatures"><div><span>${t("ext.lessor")}</span></div><div><span>${t("ext.lessee")}</span></div></div>
    <p class="disclaimer">${t("admin.print.disclaimer")}</p></div>`);
  $("#do-print", view).addEventListener("click", () => window.print());
}

const STYLE = { pending: "st-pending", in_review: "st-review", confirmed: "st-confirmed", in_progress: "st-progress", completed: "st-done" };
async function calendar(view, state = (calendar.state ??= { offset: 0, days: 14 })) {
  if (!can$("fleet") && !can$("bookings")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const conflicts = calendarConflicts(s.bookings, s.blocks, s.settings.prepHours);
  const startMs = new Date(`${luandaDateKey(new Date())}T00:00:00+01:00`).getTime() + (state.offset - 1) * DAY_MS;
  const total = state.days * DAY_MS;
  const pos = (a, b) => { const x = Math.max(new Date(a).getTime(), startMs), y = Math.min(new Date(b).getTime(), startMs + total); return y <= x ? null : `left:${((x - startMs) / total) * 100}%;width:${((y - x) / total) * 100}%`; };
  const vehicles = s.vehicles.filter((v) => !v.archived);
  const today = luandaDateKey(new Date());
  const cols = Array.from({ length: state.days }, (_, i) => new Date(startMs + i * DAY_MS).toISOString());
  mount(view, html`${pageHeader(t("admin.calendar.title"), t("admin.calendar.description"), `<button class="btn btn-outline" data-nav="-1">${t("common.previous")}</button><button class="btn btn-outline" data-nav="0">${t("admin.calendar.today")}</button><button class="btn btn-outline" data-nav="1">${t("common.next")}</button><select id="cal-range" aria-label="${esc(t("admin.calendar.range"))}"><option value="14" ${state.days === 14 ? raw("selected") : ""}>14 ${t("admin.calendar.days")}</option><option value="30" ${state.days === 30 ? raw("selected") : ""}>30 ${t("admin.calendar.days")}</option></select>`)}
    <ul class="legend" aria-label="${t("admin.calendar.legend")}"><li><i class="st-confirmed"></i>${t("status.confirmed")}</li><li><i class="st-progress"></i>${t("status.in_progress")}</li><li><i class="st-pending"></i>${t("status.pending")}</li><li><i class="blocked"></i>${t("admin.calendar.blocked")}</li><li><i class="conflict"></i>${t("admin.calendar.conflict")}</li></ul>
    ${vehicles.length === 0 ? empty(t("admin.fleet.empty.title")) : html`<div class="table-wrap"><div class="timeline-grid" style="min-width:900px">
      <div class="tl-head"><div class="tl-name">${t("admin.fleet.vehicle")}</div><div class="tl-days" style="grid-template-columns:repeat(${state.days},1fr)">${cols.map((d) => html`<div class="${luandaDateKey(d) === today ? "today" : ""}">${formatDate(d, A.lang).replace(/\s\d{4}$/, "")}</div>`)}</div></div>
      ${vehicles.map((v) => html`<div class="tl-row"><div class="tl-name">${v.brand} ${v.model}</div><div class="tl-track">
        ${s.blocks.filter((b) => b.vehicleId === v.id).map((b) => { const p = pos(b.start, b.end); return p ? html`<div class="tl-item blocked" style="${p}" title="${t(`admin.fleet.block.${b.kind}`)} ${b.note}">${t(`admin.fleet.block.${b.kind}`)}</div>` : ""; })}
        ${s.bookings.filter((b) => b.vehicleId === v.id && !["cancelled", "rejected"].includes(b.status)).map((b) => { const p = pos(b.pickupAt, b.returnAt); if (!p) return ""; const lv = conflicts.get(b.ref); return html`<a class="tl-item ${STYLE[b.status] ?? ""} ${lv === "hard" ? "conflict" : lv === "soft" ? "conflict-soft" : ""}" href="${href(`/reservas/${b.ref}`)}" style="${p}" aria-label="${b.ref} ${t(`status.${b.status}`)}${lv ? ` — ${t("admin.calendar.conflict")}` : ""}">${b.ref.slice(-6)} ${b.customerName}</a>`; })}</div></div>`)}</div></div>`}`);
  $$("[data-nav]", view).forEach((b) => b.addEventListener("click", () => { const n = Number(b.dataset.nav); state.offset = n === 0 ? 0 : state.offset + n * state.days; calendar(view, state); }));
  $("#cal-range", view)?.addEventListener("change", (e) => { state.days = Number(e.target.value); calendar(view, state); });
}


  return { get dashboard() { return dashboard; }, get bookings() { return bookings; }, get bookingNew() { return bookingNew; }, get bookingDetail() { return bookingDetail; }, get bookingPrint() { return bookingPrint; }, get calendar() { return calendar; }, get options() { return options; } };
  })();

  // src/ui/admin-views-2.js
  const __m24 = (() => {
const data = __m1;
const { checkDriver, validateCustomer } = __m9;
const { docState, vehicleDocCheck } = __m16;
const { FLEET_STATES, fleetState } = __m15;
const { formatDateTime, formatMoney, isoToLuandaLocal } = __m12;
const { A, act, badge, can$, downloadCsv, empty, field, go, href, html, mount, mountTable, noAccess, options, pageHeader, panel, raw, selectEl, setError, t, toast, val, actor, $, $$, esc } = __m19;
const { icon } = __m23;








const money = (n, c) => formatMoney(n, c, A.lang);
const MAX_BYTES = 5 * 1024 * 1024;
const IMG_TYPES = ["image/jpeg", "image/png", "image/webp"];
const num = (v) => (String(v).trim() === "" ? NaN : Number(v));

async function fleet(view) {
  if (!can$("fleet")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot(); const now = new Date();
  const st = (v) => fleetState(v, now, s.bookings, s.blocks);
  mount(view, html`${pageHeader(t("admin.fleet.title"), t("admin.fleet.description"), `<a class="btn btn-primary" href="#/frota/nova">+ ${t("admin.fleet.new")}</a>`)}<div id="tbl"></div>`);
  mountTable($("#tbl"), {
    caption: "fleet", rows: s.vehicles, rowKey: (v) => v.id, searchText: (v) => `${v.brand} ${v.model} ${v.category}`,
    filters: [{ id: "state", label: t("admin.bookings.status"), options: FLEET_STATES.map((x) => [x, t(`fleetState.${x}`)]), test: (v, x) => st(v) === x }],
    empty: { title: t("admin.fleet.empty.title"), text: t("admin.fleet.empty.text") },
    columns: [
      { id: "name", header: t("admin.fleet.vehicle"), sort: (v) => `${v.brand} ${v.model}`, cell: (v) => html`<a class="link" href="${href(`/frota/${v.id}`)}">${v.brand} ${v.model}</a>` },
      { id: "cat", header: t("vehicles.filter.category"), sort: (v) => v.category, cell: (v) => v.category },
      { id: "rate", header: t("vehicle.dailyRate"), sort: (v) => v.dailyRate, cell: (v) => (v.dailyRate > 0 ? money(v.dailyRate, v.currency) : "—") },
      { id: "state", header: t("admin.bookings.status"), sort: (v) => st(v), cell: (v) => t(`fleetState.${st(v)}`) },
      { id: "act", header: t("common.actions"), cell: (v) => html`${v.archived ? "" : html`<button class="btn btn-outline btn-sm" data-pub="${v.id}" data-val="${!v.published}">${v.published ? t("admin.fleet.unpublish") : t("admin.fleet.publish")}</button> `}<button class="btn btn-ghost btn-sm" data-arch="${v.id}" data-val="${!v.archived}">${v.archived ? t("common.restore") : t("common.archive")}</button>` },
    ],
    onDraw: (body) => {
      $$("[data-pub]", body).forEach((b) => b.addEventListener("click", () => act(() => data.setVehiclePublished(b.dataset.pub, b.dataset.val === "true"), "common.saved")));
      $$("[data-arch]", body).forEach((b) => b.addEventListener("click", () => act(() => data.setVehicleArchived(b.dataset.arch, b.dataset.val === "true"), "common.saved")));
    },
  });
}

async function vehicleEditor(view, id) {
  if (!can$("fleet")) return mount(view, noAccess());
  const isNew = id === "nova";
  const v = isNew ? null : await data.getVehicle(id, { admin: true });
  if (!isNew && !v) return mount(view, empty("404"));
  let images = v ? [...v.images] : [];
  const lines = (arr, k) => (arr ?? []).map((f) => f[k]).join("\n");
  const inp = (i, label, value = "", extra = "") => field(i, label, raw(`<input id="${i}" value="${esc(value)}" ${extra}>`));
  mount(view, html`${pageHeader(v ? `${v.brand} ${v.model}` : t("admin.fleet.new"), "", `<a class="btn btn-outline" href="#/frota">${t("common.back")}</a>`)}
    ${panel(t("admin.fleet.data"), html`<form class="form-grid-3" novalidate>
      ${inp("brand", t("admin.fleet.brand"), v?.brand)}${inp("model", t("admin.fleet.model"), v?.model)}${inp("year", t("vehicle.year"), v?.year ?? "", 'inputmode="numeric"')}
      ${inp("category", t("vehicles.filter.category"), v?.category)}${field("transmission", t("vehicle.transmission.label"), selectEl("transmission", [["manual", t("vehicle.transmission.manual")], ["automatic", t("vehicle.transmission.automatic")]], v?.transmission ?? "manual"))}${inp("seats", t("vehicle.seats"), v?.seats ?? 5, 'type="number"')}
      ${inp("fuel", t("vehicle.fuel"), v?.fuel)}${inp("dailyRate", t("vehicle.dailyRate"), v?.dailyRate || "", 'type="number" min="0" step="any" inputmode="decimal" placeholder="Opcional (Kz)"')}${inp("deposit", t("vehicle.deposit"), v?.deposit ?? 0, 'type="number"')}
      
      ${field("descPt", `${t("admin.fleet.descriptionLabel")} (PT)`, raw(`<textarea id="descPt">${esc(v?.description.pt ?? "")}</textarea>`))}${field("descEn", `${t("admin.fleet.descriptionLabel")} (EN)`, raw(`<textarea id="descEn">${esc(v?.description.en ?? "")}</textarea>`))}<span></span>
      ${field("featPt", `${t("admin.fleet.features")} (PT)`, raw(`<textarea id="featPt">${esc(lines(v?.features, "pt"))}</textarea>`), t("admin.fleet.featuresHint"))}${field("featEn", `${t("admin.fleet.features")} (EN)`, raw(`<textarea id="featEn">${esc(lines(v?.features, "en"))}</textarea>`))}
      <label class="check span-3"><input id="driverRequired" type="checkbox" ${v?.driverRequired ? raw("checked") : ""}> ${t("admin.fleet.driverRequired")}</label><p class="hint span-3">${t("admin.fleet.driverRequiredHint")}</p>
      <label class="check"><input id="published" type="checkbox" ${v?.published ? raw("checked") : ""}> ${t("admin.fleet.published")}</label>
      <div class="span-3"><button class="btn btn-primary" type="submit">${t("common.save")}</button></div></form>`)}
    ${panel(t("admin.fleet.photos"), html`<label for="photos" class="lbl">${t("admin.fleet.addPhotos")}</label><input id="photos" type="file" accept="image/jpeg,image/png,image/webp" multiple><p class="hint">${t("admin.fleet.photoHint")}</p><div id="imgs"></div><p class="hint">${t("admin.fleet.saveToApply")}</p>`)}
    ${v ? html`<div id="docs-panel"></div><div id="blocks-panel"></div><div id="usage-panel"></div>` : ""}`);

  const drawImgs = () => {
    mount($("#imgs", view), images.length ? html`<ul class="img-grid">${images.map((im, i) => html`<li><img src="${im.url}" alt="${im.alt.pt}"><div class="row">${i === 0 ? html`<strong>${icon("star", 14)} ${t("admin.fleet.mainPhoto")}</strong>` : html`<button class="btn btn-outline btn-sm" data-main="${i}">${t("admin.fleet.makeMain")}</button>`}<button class="btn btn-ghost btn-icon" data-up="${i}" aria-label="${t("common.up")}" ${i === 0 ? raw("disabled") : ""}>${icon("up", 14)}</button><button class="btn btn-ghost btn-icon" data-down="${i}" aria-label="${t("common.down")}" ${i === images.length - 1 ? raw("disabled") : ""}>${icon("down", 14)}</button><button class="btn btn-ghost btn-icon" data-del="${i}" aria-label="${t("common.remove")}">${icon("trash", 14)}</button></div></li>`)}</ul>` : html`<p class="muted">${t("common.none")}</p>`);
    const swap = (i, d) => { const j = i + d; if (j < 0 || j >= images.length) return; [images[i], images[j]] = [images[j], images[i]]; drawImgs(); };
    $$("[data-main]", view).forEach((b) => b.addEventListener("click", () => { const [im] = images.splice(Number(b.dataset.main), 1); images.unshift(im); drawImgs(); }));
    $$("[data-up]", view).forEach((b) => b.addEventListener("click", () => swap(Number(b.dataset.up), -1)));
    $$("[data-down]", view).forEach((b) => b.addEventListener("click", () => swap(Number(b.dataset.down), 1)));
    $$("[data-del]", view).forEach((b) => b.addEventListener("click", () => { images.splice(Number(b.dataset.del), 1); drawImgs(); }));
  };
  drawImgs();
  $("#photos", view).addEventListener("change", async (e) => {
    const input = e.target, files = [...input.files];
    input.disabled = true;
    for (const f of files) {
      if (!IMG_TYPES.includes(f.type)) { toast(t("admin.fleet.photoType", { name: f.name }), true); continue; }
      if (f.size > MAX_BYTES) { toast(t("admin.fleet.photoSize", { name: f.name }), true); continue; }
      try {
        const up = await data.uploadVehicleImage(f);
        images.push({ id: up.id, path: up.path, url: up.url, alt: { pt: f.name.replace(/\.[^.]+$/, ""), en: f.name.replace(/\.[^.]+$/, "") } });
      } catch { toast(t("common.error"), true); }
    }
    input.value = ""; input.disabled = false; drawImgs();
  });

  $("form", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    const err = {};
    for (const k of ["brand", "model", "category"]) if (!val(k).trim()) err[k] = "validation.required";
    if (!/^(\d{4})?$/.test(val("year"))) err.year = "validation.year";
    const seats = num(val("seats")); if (!Number.isInteger(seats) || seats < 1 || seats > 1000) err.seats = "validation.number";
    const rate = val("dailyRate").trim() === "" ? 0 : num(val("dailyRate")); if (!(rate >= 0)) err.dailyRate = "validation.positive";  // tarifa opcional: vazio = sem preço
    const dep = num(val("deposit")); if (!(dep >= 0)) err.deposit = "validation.positive";
    for (const k of ["brand", "model", "year", "category", "seats", "dailyRate", "deposit"]) setError(k, err[k] ?? null);
    if (Object.keys(err).length) return;
    const pt = val("featPt").split("\n").map((x) => x.trim()).filter(Boolean), en = val("featEn").split("\n").map((x) => x.trim()).filter(Boolean);
    const saved = await data.saveVehicle({
      id: v?.id ?? null, brand: val("brand").trim(), model: val("model").trim(), year: val("year") ? Number(val("year")) : null, category: val("category").trim(),
      transmission: val("transmission"), seats, fuel: val("fuel"), dailyRate: rate, deposit: dep, currency: "AOA",
      description: { pt: val("descPt"), en: val("descEn") }, features: Array.from({ length: Math.max(pt.length, en.length) }, (_, i) => ({ pt: pt[i] ?? "", en: en[i] ?? "" })),
      images, driverRequired: $("#driverRequired", view).checked, published: $("#published", view).checked, archived: v?.archived ?? false,
    });
    toast(t("common.saved")); if (!v) go(`/frota/${saved.id}`); else A.rerender();
  });
  if (v) { await drawDocs(view, v.id); await drawBlocks(view, v.id); await drawUsage(view, v.id); }
}

async function drawDocs(view, vehicleId) {
  const s = await data.getAdminSnapshot();
  const docs = s.documents.filter((d) => d.vehicleId === vehicleId); const check = vehicleDocCheck(docs, new Date());
  const types = ["insurance", "inspection", "registration", "other"];
  mount($("#docs-panel", view), panel(t("admin.fleet.documents"), html`
    ${check.blocked ? html`<p class="alert" role="alert"><strong>${t("admin.fleet.docsBlocked")}</strong></p>` : ""}${check.missing.length ? html`<p class="warn">${t("admin.fleet.docsMissing", { types: check.missing.map((x) => t(`docType.${x}`)).join(", ") })}</p>` : ""}
    <ul class="plain">${docs.map((d) => html`<li class="between"><span><strong>${t(`docType.${d.type}`)}</strong> ${d.number} · ${d.expiresAt} · ${t(`docState.${docState(d.expiresAt, new Date())}`)}${d.fileName ? html` · <button type="button" class="link" data-opendoc="${d.vehicleId}/${d.id}/${d.fileName}">${d.fileName}</button>` : ""}</span><button class="btn btn-ghost btn-sm" data-deldoc="${d.id}">${t("common.remove")}</button></li>`)}${docs.length ? "" : html`<li class="muted">${t("common.none")}</li>`}</ul>
    <div class="form-row">${field("doc-type", t("admin.fleet.docType"), selectEl("doc-type", types.map((x) => [x, t(`docType.${x}`)])))}${field("doc-number", t("admin.fleet.docNumber"), raw('<input id="doc-number">'))}${field("doc-exp", t("admin.fleet.docExpiry"), raw('<input id="doc-exp" type="date">'))}${field("doc-file", t("admin.fleet.docFile"), raw('<input id="doc-file" type="file" accept="application/pdf,image/*">'))}<div class="end"><button class="btn btn-outline" id="add-doc">${t("common.add")}</button></div></div>`));
  const host = $("#docs-panel", view);
  $$("[data-opendoc]", host).forEach((b) => b.addEventListener("click", async () => { const url = await data.getFileUrl("vehicle-documents", b.dataset.opendoc); window.open(url, "_blank", "noopener"); }));
  $$("[data-deldoc]", host).forEach((b) => b.addEventListener("click", async () => { await data.deleteDocument(b.dataset.deldoc); toast(t("common.saved")); drawDocs(view, vehicleId); }));
  $("#add-doc", host).addEventListener("click", async () => {
    if (!val("doc-number", host).trim() || !val("doc-exp", host)) { setError("doc-number", val("doc-number", host).trim() ? null : "validation.required", host); setError("doc-exp", val("doc-exp", host) ? null : "validation.required", host); return; }
    const file = $("#doc-file", host).files[0];
    if (file && file.size > 10 * 1024 * 1024) return toast(t("admin.fleet.photoSize", { name: file.name }), true);
    const doc = await data.saveDocument({ id: null, vehicleId, type: val("doc-type", host), number: val("doc-number", host).trim(), expiresAt: val("doc-exp", host) });
    if (file) { try { await data.uploadDocumentFile(doc.id, file); } catch { toast(t("common.error"), true); } }
    toast(t("common.saved")); drawDocs(view, vehicleId);
  });
}

async function drawBlocks(view, vehicleId) {
  const s = await data.getAdminSnapshot(); const blocks = s.blocks.filter((b) => b.vehicleId === vehicleId);
  mount($("#blocks-panel", view), panel(t("admin.fleet.blocks"), html`<ul class="plain">${blocks.map((b) => html`<li class="between"><span><strong>${t(`admin.fleet.block.${b.kind}`)}</strong> ${formatDateTime(b.start, A.lang)} → ${formatDateTime(b.end, A.lang)}${b.note ? ` · ${b.note}` : ""}</span><button class="btn btn-ghost btn-sm" data-delblk="${b.id}">${t("common.remove")}</button></li>`)}${blocks.length ? "" : html`<li class="muted">${t("common.none")}</li>`}</ul>
    <div class="form-row">${field("blk-kind", t("admin.fleet.blockType"), selectEl("blk-kind", [["maintenance", t("admin.fleet.block.maintenance")], ["unavailable", t("admin.fleet.block.unavailable")]]))}${field("blk-start", t("admin.bookings.from"), raw('<input id="blk-start" type="datetime-local">'))}${field("blk-end", t("admin.bookings.to"), raw('<input id="blk-end" type="datetime-local">'))}${field("blk-note", t("form.notes"), raw('<input id="blk-note">'))}<div class="end"><button class="btn btn-outline" id="add-blk">${t("common.add")}</button></div></div>`));
  const host = $("#blocks-panel", view);
  $$("[data-delblk]", host).forEach((b) => b.addEventListener("click", async () => { await data.removeBlock(b.dataset.delblk); toast(t("common.saved")); drawBlocks(view, vehicleId); }));
  $("#add-blk", host).addEventListener("click", async () => {
    const st = val("blk-start", host), en = val("blk-end", host);
    setError("blk-start", st ? null : "validation.required", host); setError("blk-end", en ? null : "validation.required", host);
    if (!st || !en) return;
    const a = new Date(`${st}:00+01:00`), b = new Date(`${en}:00+01:00`);
    if (b <= a) return setError("blk-end", "validation.returnAfterPickup", host);
    await data.addBlock({ vehicleId, kind: val("blk-kind", host), start: a.toISOString(), end: b.toISOString(), note: val("blk-note", host) });
    toast(t("common.saved")); drawBlocks(view, vehicleId);
  });
}

async function drawUsage(view, vehicleId) {
  const s = await data.getAdminSnapshot(); const rows = s.bookings.filter((b) => b.vehicleId === vehicleId).sort((a, b) => b.pickupAt.localeCompare(a.pickupAt));
  mount($("#usage-panel", view), panel(t("admin.fleet.usage"), rows.length ? html`<ul class="plain">${rows.map((b) => html`<li><a class="link" href="${href(`/reservas/${b.ref}`)}">${b.ref}</a> ${formatDateTime(b.pickupAt, A.lang)} → ${formatDateTime(b.returnAt, A.lang)} ${badge(b.status)}</li>`)}</ul>` : html`<p class="muted">${t("common.none")}</p>`));
}

async function inspections(view, sel = null) {
  if (!can$("checkinout")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const rows = s.bookings.filter((b) => ["confirmed", "in_progress", "completed"].includes(b.status));
  mount(view, html`${pageHeader(t("admin.inspections.title"), t("admin.inspections.description"))}<div class="stack"><div id="tbl"></div><div id="ins-form"></div><div id="ins-compare"></div></div>`);
  mountTable($("#tbl", view), {
    caption: "inspections", rows, rowKey: (b) => b.ref, searchText: (b) => b.ref, empty: { title: t("admin.inspections.empty.title"), text: t("admin.inspections.empty.text") },
    columns: [
      { id: "ref", header: t("admin.bookings.ref"), sort: (b) => b.ref, cell: (b) => html`<a class="link" href="${href(`/reservas/${b.ref}`)}">${b.ref}</a>` },
      { id: "veh", header: t("admin.bookings.vehicle"), cell: (b) => { const v = s.vehicles.find((x) => x.id === b.vehicleId); return v ? `${v.brand} ${v.model}` : "—"; } },
      { id: "pick", header: t("admin.bookings.pickup"), sort: (b) => b.pickupAt, cell: (b) => formatDateTime(b.pickupAt, A.lang) },
      { id: "st", header: t("admin.bookings.status"), cell: (b) => badge(b.status) },
      { id: "act", header: t("common.actions"), cell: (b) => html`<button class="btn btn-outline btn-sm" data-ins="${b.ref}|out">${t("admin.inspections.kind.out")}</button> <button class="btn btn-outline btn-sm" data-ins="${b.ref}|in">${t("admin.inspections.kind.in")}</button>` },
    ],
    onDraw: (body) => $$("[data-ins]", body).forEach((b) => b.addEventListener("click", () => { const [ref, kind] = b.dataset.ins.split("|"); inspectionForm(view, s, ref, kind); })),
  });
  if (sel) inspectionForm(view, s, sel.ref, sel.kind);
}

function inspectionForm(view, s, ref, kind) {
  let damages = [];
  const host = $("#ins-form", view);
  const draw = () => {
    mount(host, panel(`${t(`admin.inspections.kind.${kind}`)} — ${ref}`, html`<div class="form-grid-4">
      ${field("ins-at", t("admin.inspections.at"), raw(`<input id="ins-at" type="datetime-local" value="${isoToLuandaLocal(new Date().toISOString())}">`))}${field("ins-km", t("admin.inspections.odometer"), raw('<input id="ins-km" type="number">'))}${field("ins-fuel", t("admin.inspections.fuel"), raw('<input id="ins-fuel" type="number" value="100">'))}${field("ins-who", kind === "out" ? t("admin.inspections.receivedBy") : t("admin.inspections.deliveredBy"), raw('<input id="ins-who">'))}
      <div class="span-4">${field("ins-cond", t("admin.inspections.condition"), raw('<textarea id="ins-cond"></textarea>'))}</div></div>
      <h3>${t("admin.inspections.damages")}</h3><ul class="plain">${damages.map((d, i) => html`<li class="form-row"><div class="field grow"><label for="dm-${i}">${t("admin.inspections.damageDesc")}</label><input id="dm-${i}" data-dm="${i}" value="${d.description}"></div><div class="field"><label for="dmp-${i}">${t("admin.inspections.photo")}</label><input id="dmp-${i}" data-dmp="${i}" type="file" accept="image/*"></div>${kind === "in" ? html`<label class="check"><input type="checkbox" data-dmn="${i}" ${d.isNew ? raw("checked") : ""}> ${t("admin.inspections.isNew")}</label>` : ""}<button class="btn btn-ghost btn-icon" data-dmx="${i}" aria-label="${t("common.remove")}">${icon("trash", 15)}</button></li>`)}</ul>
      <button class="btn btn-outline" id="add-dm">+ ${t("admin.inspections.addDamage")}</button><p class="field-error" id="ins-err" role="alert"></p>
      <div class="row"><button class="btn btn-primary" id="ins-save">${t("common.save")}</button><button class="btn btn-ghost" id="ins-cancel">${t("common.cancel")}</button></div>`));
    $$("[data-dm]", host).forEach((el) => el.addEventListener("input", () => (damages[el.dataset.dm].description = el.value)));
    $$("[data-dmp]", host).forEach((el) => el.addEventListener("change", async () => {
      const d = damages[el.dataset.dmp], f = el.files[0];
      d.photoName = null; d.photoPath = null;
      if (!f) return;
      if (f.size > 10 * 1024 * 1024) { el.value = ""; return toast(t("admin.fleet.photoSize", { name: f.name }), true); }
      try { const up = await data.uploadBookingFile(ref, f); d.photoName = f.name; d.photoPath = up.path; }
      catch { el.value = ""; toast(t("common.error"), true); }
    }));
    $$("[data-dmn]", host).forEach((el) => el.addEventListener("change", () => (damages[el.dataset.dmn].isNew = el.checked)));
    $$("[data-dmx]", host).forEach((el) => el.addEventListener("click", () => { damages.splice(Number(el.dataset.dmx), 1); keep(); draw(); }));
    $("#add-dm", host).addEventListener("click", () => { keep(); damages.push({ id: `dm${Date.now()}${damages.length}`, description: "", photoName: null, isNew: kind === "in" }); draw(); restore(); });
    $("#ins-cancel", host).addEventListener("click", () => { host.innerHTML = ""; $("#ins-compare", view).innerHTML = ""; });
    $("#ins-save", host).addEventListener("click", async () => {
      const km = num(val("ins-km", host)), fuel = num(val("ins-fuel", host)), who = val("ins-who", host).trim();
      const err = $("#ins-err", host);
      if (!(km >= 0)) return void (err.textContent = t("validation.number"));
      if (!(fuel >= 0 && fuel <= 100)) return void (err.textContent = t("validation.fuel"));
      if (!who) return void (err.textContent = t("validation.required"));
      await data.saveInspection({ bookingRef: ref, kind, at: new Date(`${val("ins-at", host)}:00+01:00`).toISOString(), odometer: km, fuel, condition: val("ins-cond", host), damages, by: actor(), counterpart: who }, actor());
      toast(t("common.saved")); A.rerender();
    });
  };
  let saved = {};
  const keep = () => { for (const k of ["ins-at", "ins-km", "ins-fuel", "ins-who", "ins-cond"]) saved[k] = val(k, host); };
  const restore = () => { for (const [k, v] of Object.entries(saved)) { const el = $(`#${k}`, host); if (el) el.value = v; } };
  draw();
  const list = s.inspections.filter((i) => i.bookingRef === ref);
  const out = list.find((i) => i.kind === "out"), inn = list.find((i) => i.kind === "in");
  const cmp = $("#ins-compare", view);
  if (!out && !inn) { cmp.innerHTML = ""; return; }
  const cell = (i, f) => (i ? f(i) : "—");
  const rows = [[t("admin.inspections.odometer"), (x) => `${x.odometer} km`], [t("admin.inspections.fuel"), (x) => `${x.fuel}%`], [t("admin.inspections.condition"), (x) => x.condition || "—"], [t("admin.inspections.damages"), (x) => x.damages.map((d) => `${d.description}${d.isNew ? ` (${t("admin.inspections.isNew")})` : ""}`).join("; ") || "—"]];
  mount(cmp, panel(t("admin.inspections.compare"), html`<table class="plain-table"><thead><tr><th></th><th>${t("admin.inspections.kind.out")}</th><th>${t("admin.inspections.kind.in")}</th></tr></thead><tbody>${rows.map(([k, f]) => html`<tr><th scope="row">${k}</th><td>${cell(out, f)}</td><td>${cell(inn, f)}</td></tr>`)}${out && inn ? html`<tr><th scope="row">${t("admin.inspections.driven")}</th><td colspan="2">${inn.odometer - out.odometer} km</td></tr>` : ""}</tbody></table>`));
}

async function customers(view) {
  if (!can$("customers")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot(); const rows = s.customers.filter((c) => !c.archived);
  const refs = (c) => s.bookings.filter((b) => b.customerId === c.id || b.phone === c.phone).map((b) => b.ref);
  mount(view, html`${pageHeader(t("admin.customers.title"), t("admin.customers.description"), `${can$("export") ? `<button class="btn btn-outline" id="exp">${t("common.exportCsv")}</button>` : ""}<a class="btn btn-primary" href="#/clientes/novo">+ ${t("admin.customers.new")}</a>`)}<div id="tbl"></div>`);
  mountTable($("#tbl", view), {
    caption: "customers", rows, rowKey: (c) => c.id, searchText: (c) => `${c.name} ${c.phone} ${refs(c).join(" ")}`, empty: { title: t("admin.customers.empty.title"), text: t("admin.customers.empty.text") },
    columns: [
      { id: "name", header: t("form.name"), sort: (c) => c.name, cell: (c) => html`<a class="link" href="${href(`/clientes/${c.id}`)}">${c.name}</a>` },
      { id: "phone", header: t("form.phone"), cell: (c) => c.phone }, { id: "email", header: t("form.email"), cell: (c) => c.email ?? "—" },
      { id: "n", header: t("admin.customers.bookings"), sort: (c) => refs(c).length, cell: (c) => refs(c).length },
    ],
  });
  $("#exp", view)?.addEventListener("click", () => downloadCsv("clientes.csv", [["name", "phone", "email"], ...rows.map((c) => [c.name, c.phone, c.email])]));
}

/** Idade mínima do condutor (anos): abaixo disto o painel mostra um alerta no cliente. */
const DEFAULT_MIN_AGE = 21;
async function customerEditor(view, id) {
  if (!can$("customers")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot(); const isNew = id === "novo";
  const c = isNew ? null : s.customers.find((x) => x.id === id);
  if (!isNew && !c) return mount(view, empty("404"));
  // Há viaturas que também se alugam sem motorista: a carta do cliente verifica-se sempre.
  const check = c ? checkDriver(c, { minAge: DEFAULT_MIN_AGE }, new Date()) : null;
  const bookings = c ? s.bookings.filter((b) => b.customerId === c.id || b.phone === c.phone) : [];
  const inp = (i, label, value = "", extra = "") => field(i, label, raw(`<input id="${i}" value="${esc(value ?? "")}" ${extra}>`));
  mount(view, html`${pageHeader(c?.name ?? t("admin.customers.new"), "", `<a class="btn btn-outline" href="#/clientes">${t("common.back")}</a>`)}
    ${check && (check.underage || check.licenseExpired) ? html`<div class="alert" role="alert">${check.underage ? html`<p>${t("admin.customers.underage", { age: check.minAge ?? 0, min: DEFAULT_MIN_AGE })}</p>` : ""}${check.licenseExpired ? html`<p>${t("admin.customers.licenseExpired")}</p>` : ""}</div>` : ""}
    ${panel(t("admin.customers.data"), html`<form class="form-grid-3" novalidate>${inp("name", t("form.name"), c?.name)}${inp("phone", t("form.phone"), c?.phone, 'type="tel"')}${inp("email", t("form.emailOptional"), c?.email, 'type="email"')}
      ${inp("idDocument", t("admin.customers.idDocument"), c?.idDocument)}${inp("birthDate", t("admin.customers.birthDate"), c?.birthDate, 'type="date"')}<span></span>
      ${inp("licenseNumber", t("admin.customers.licenseNumber"), c?.licenseNumber)}${inp("licenseExpiry", t("admin.customers.licenseExpiry"), c?.licenseExpiry, 'type="date"')}${field("documentType", t("ext.docType"), selectEl("documentType", [["bi", t("ext.bi")], ["passport", t("ext.passport")]], c?.documentType ?? "bi"))}${inp("nationality", t("ext.nationality"), c?.nationality)}${inp("licenseCountry", t("ext.licenseCountry"), c?.licenseCountry)}${inp("intlPermit", t("ext.intlPermit"), c?.intlPermit)}${inp("accommodation", t("ext.accommodation"), c?.accommodation)}${inp("additionalDrivers", t("admin.customers.additionalDrivers"), c?.additionalDrivers)}
      <div class="span-3">${field("notes", t("admin.booking.notes"), raw(`<textarea id="notes">${esc(c?.notes ?? "")}</textarea>`))}</div><p class="hint span-3">${t("admin.customers.minimize")}</p>
      <div class="span-3 row"><button class="btn btn-primary" type="submit">${t("common.save")}</button>${c ? html`<button class="btn btn-outline" type="button" id="arch">${c.archived ? t("common.restore") : t("common.archive")}</button>` : ""}</div></form>`)}
    ${c ? panel(t("admin.customers.history"), bookings.length ? html`<ul class="plain">${bookings.map((b) => html`<li><a class="link" href="${href(`/reservas/${b.ref}`)}">${b.ref}</a> ${formatDateTime(b.pickupAt, A.lang)} ${badge(b.status)}</li>`)}</ul>` : html`<p class="muted">${t("common.none")}</p>`) : ""}`);
  $("form", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(["name", "phone", "email", "idDocument", "licenseNumber", "licenseExpiry", "birthDate", "additionalDrivers", "notes", "documentType", "nationality", "licenseCountry", "intlPermit", "accommodation"].map((k) => [k, val(k, view)]));
    const { ok, errors } = validateCustomer(v);
    for (const k of ["name", "phone", "email"]) setError(k, errors[k] ?? null, view);
    if (!ok) return;
    const saved = await data.saveCustomer({ ...v, id: c?.id ?? null });
    toast(t("common.saved")); if (!c) go(`/clientes/${saved.id}`); else A.rerender();
  });
  $("#arch", view)?.addEventListener("click", () => act(() => data.setCustomerArchived(c.id, !c.archived), "common.saved"));
}


  return { get fleet() { return fleet; }, get vehicleEditor() { return vehicleEditor; }, get inspections() { return inspections; }, get customers() { return customers; }, get customerEditor() { return customerEditor; }, get options() { return options; } };
  })();

  // src/lib/domain/reports.js
  const __m26 = (() => {
const { financialSummary } = __m17;
const { DAY_MS } = __m12;


const CONVERTED = ["confirmed", "in_progress", "completed"];
function computeReport(i) {
  const from = new Date(i.from).getTime();
  const to = new Date(i.to).getTime();
  const inRange = i.bookings.filter((b) => {
    const t = new Date(b.createdAt).getTime();
    return t >= from && t <= to;
  });
  const byStatus = {
    pending: 0,
    in_review: 0,
    confirmed: 0,
    in_progress: 0,
    completed: 0,
    cancelled: 0,
    rejected: 0
  };
  inRange.forEach((b) => byStatus[b.status]++);
  const counts = /* @__PURE__ */ new Map();
  inRange.forEach(
    (b) => b.vehicleId && counts.set(b.vehicleId, (counts.get(b.vehicleId) ?? 0) + 1)
  );
  const topVehicles = [...counts.entries()].map(([vehicleId, requests]) => ({ vehicleId, requests })).sort((a, b) => b.requests - a.requests).slice(0, 5);
  const fleet = i.vehicles.filter((v) => v.published && !v.archived).length;
  const periodDays = Math.max((to - from) / DAY_MS, 0);
  let booked = 0;
  for (const b of i.bookings) {
    if (!CONVERTED.includes(b.status)) continue;
    const s = Math.max(new Date(b.pickupAt).getTime(), from);
    const e = Math.min(new Date(b.returnAt).getTime(), to);
    if (e > s) booked += (e - s) / DAY_MS;
  }
  const capacity = fleet * periodDays;
  const estimated = inRange.filter(
    (b) => ["pending", "in_review"].includes(b.status) && b.estimate?.currency === i.currency
  ).reduce((s, b) => s + (b.estimate?.total ?? 0), 0);
  let contracted = 0;
  let received = 0;
  let outstanding = 0;
  for (const b of i.bookings) {
    if (!b.snapshot || b.snapshot.currency !== i.currency || !CONVERTED.includes(b.status))
      continue;
    const f = financialSummary(
      b.snapshot.total,
      i.currency,
      i.payments.filter((p) => p.bookingRef === b.ref)
    );
    contracted += f.contracted;
    received += f.received;
    outstanding += f.outstanding;
  }
  return {
    requests: inRange.length,
    byStatus,
    conversion: inRange.length ? inRange.filter((b) => CONVERTED.includes(b.status)).length / inRange.length : 0,
    topVehicles,
    utilization: capacity > 0 ? Math.min(booked / capacity, 1) : 0,
    money: { estimated, contracted, received, outstanding }
  };
}


  return { get computeReport() { return computeReport; } };
  })();

  // src/ui/admin-views-3.js
  const __m25 = (() => {
const data = __m1;
const { BOOKING_STATUSES, ROLES } = __m13;
const { canManageRole } = __m21;
const { depositStatus, financialSummary } = __m17;
const { computeReport } = __m26;
const { DAY_MS, formatDate, formatMoney, luandaDateKey, luandaLocalToIso } = __m12;
const { hasMissingTranslation, pick } = __m5;
const { A, act, can$, downloadCsv, empty, field, html, mount, mountTable, noAccess, options, pageHeader, panel, raw, selectEl, setError, t, toast, val, actor, $, $$, esc } = __m19;
const { icon } = __m23;
const session = __m2;
const { eagleIcon, installBrandSprite, wordmark } = __m4;












const money = (n, c) => formatMoney(n, c, A.lang);
const uid = () => Math.random().toString(36).slice(2, 8);
const num = (v) => (String(v).trim() === "" ? NaN : Number(v));
const vname = (vs, id) => { const v = vs.find((x) => x.id === id); return v ? `${v.brand} ${v.model}` : "—"; };

/* ───────── Preços e condições ───────── */
async function pricing(view) {
  if (!can$("pricing")) return mount(view, noAccess());
  const [p0, s0, vehicles] = await Promise.all([data.getPricing(), data.getSettings(), data.listAllVehicles()]);
  const p = structuredClone(p0), s = structuredClone(s0);
  let err = "";
  const row = (text, kind, id) => html`<li class="between"><span>${text}</span><button class="btn btn-ghost btn-icon" data-rm="${kind}|${id}" aria-label="${t("common.remove")}">${icon("trash", 15)}</button></li>`;
  const draw = () => {
    mount(view, html`${pageHeader(t("admin.pricing.title"), t("admin.pricing.description"), `<button class="btn btn-primary" id="save">${t("common.save")}</button>`)}${err ? html`<p class="field-error" role="alert">${t(err)}</p>` : ""}
    <div class="grid grid-2">
      ${panel(t("admin.pricing.general"), html`<div class="form-grid-2">
        ${field("pr-drv", t("ext.hourlyRate"), raw(`<input id="pr-drv" type="number" min="0" value="${s.driver?.hourlyRate ?? 0}">`))}${field("pr-drvmin", t("ext.minHours"), raw(`<input id="pr-drvmin" type="number" min="1" max="14" value="${s.driver?.minHoursPerDay ?? 4}">`))}${field("pr-stale", t("ext.staleHours"), raw(`<input id="pr-stale" type="number" min="1" value="${s.staleHours ?? 4}">`))}${field("pr-round", t("admin.pricing.rounding"), selectEl("pr-round", [1, 10, 100, 1000].map((r) => [r, r === 1 ? t("admin.pricing.noRounding") : r]), p.rounding))}
        ${field("pr-min", t("admin.pricing.minDays"), raw(`<input id="pr-min" type="number" value="${s.minDays}">`))}${field("pr-max", t("admin.pricing.maxDays"), raw(`<input id="pr-max" type="number" value="${s.maxDays}">`))}
        ${field("pr-grace", t("admin.pricing.grace"), raw(`<input id="pr-grace" type="number" value="${s.graceHours}">`))}${field("pr-prep", t("admin.pricing.prep"), raw(`<input id="pr-prep" type="number" value="${s.prepHours}">`))}
        ${field("pr-cap", t("ext.driverCapacity"), raw(`<input id="pr-cap" type="number" min="0" max="500" value="${s.driver?.capacity ?? 0}">`))}<p class="hint">${t("ext.driverCapacityHint")}</p>
        <label class="check span-2"><input id="pr-whole" type="checkbox" ${s.fleet?.blockWholeDay !== false ? raw("checked") : ""}> ${t("ext.wholeDay")}</label><p class="hint span-2">${t("ext.wholeDayHint")}</p>
        <label class="check span-2"><input id="pr-email" type="checkbox" ${s.requireEmail ? raw("checked") : ""}> ${t("admin.pricing.requireEmail")}</label></div><p class="hint">${t("admin.pricing.baseNote")}</p>`)}
      ${panel(t("admin.pricing.seasonal"), html`<ul class="plain">${p.seasonal.map((r) => row(`${r.label} · ${r.start} → ${r.end} · ×${r.multiplier}`, "seasonal", r.id))}</ul><div class="form-row">
        ${field("se-l", t("admin.pricing.label"), raw('<input id="se-l">'))}${field("se-s", t("admin.pricing.start"), raw('<input id="se-s" type="date">'))}${field("se-e", t("admin.pricing.end"), raw('<input id="se-e" type="date">'))}${field("se-m", t("admin.pricing.multiplier"), raw('<input id="se-m" type="number" step="0.05" value="1.2">'))}
        ${field("se-v", t("admin.pricing.scope"), selectEl("se-v", [["", t("admin.pricing.allVehicles")], ...vehicles.map((v) => [v.id, `${v.brand} ${v.model}`])]))}<div class="end"><button class="btn btn-outline" id="add-se">${t("common.add")}</button></div></div>`)}
      ${panel(t("admin.pricing.tiers"), html`<ul class="plain">${p.tiers.map((x) => row(t("vehicle.rates.tier", { days: x.minDays, pct: x.discountPct }), "tiers", x.id))}</ul><div class="form-row">${field("ti-d", t("admin.pricing.minDays"), raw('<input id="ti-d" type="number">'))}${field("ti-p", t("admin.pricing.discountPct"), raw('<input id="ti-p" type="number">'))}<div class="end"><button class="btn btn-outline" id="add-ti">${t("common.add")}</button></div></div>`)}
      ${panel(t("admin.pricing.extras"), html`<ul class="plain">${p.extras.map((x) => row(`${pick(x.label, A.lang)} · ${x.price}${x.perDay ? ` / ${t("vehicle.perDay")}` : ""}`, "extras", x.id))}</ul><div class="form-row">${field("ex-pt", "PT", raw('<input id="ex-pt">'))}${field("ex-en", "EN", raw('<input id="ex-en">'))}${field("ex-pr", t("admin.pricing.price"), raw('<input id="ex-pr" type="number">'))}<label class="check"><input id="ex-day" type="checkbox" checked> ${t("vehicle.perDay")}</label><div class="end"><button class="btn btn-outline" id="add-ex">${t("common.add")}</button></div></div>`)}
      ${panel(t("admin.pricing.penalties"), html`<ul class="plain">${p.penalties.map((x) => row(`${pick(x.label, A.lang)} · ${x.amount} · ${t(`admin.pricing.unit.${x.unit}`)}`, "penalties", x.id))}</ul><div class="form-row">${field("pe-pt", "PT", raw('<input id="pe-pt">'))}${field("pe-en", "EN", raw('<input id="pe-en">'))}${field("pe-am", t("admin.pricing.price"), raw('<input id="pe-am" type="number">'))}${field("pe-un", t("admin.pricing.unitLabel"), selectEl("pe-un", ["fixed", "per_hour", "per_km", "per_day"].map((u) => [u, t(`admin.pricing.unit.${u}`)])))}<div class="end"><button class="btn btn-outline" id="add-pe">${t("common.add")}</button></div></div>`)}
      ${panel(t("admin.pricing.locations"), html`<ul class="plain">${s.locations.map((l) => row(`${pick(l.name, A.lang)} · ${t("admin.pricing.fee")}: ${l.fee}`, "locations", l.id))}</ul><div class="form-row">${field("lo-pt", "PT", raw('<input id="lo-pt">'))}${field("lo-en", "EN", raw('<input id="lo-en">'))}${field("lo-fe", t("admin.pricing.fee"), raw('<input id="lo-fe" type="number" value="0">'))}<div class="end"><button class="btn btn-outline" id="add-lo">${t("common.add")}</button></div></div>`)}
      ${panel(t("admin.pricing.cancellation"), html`<div class="form-grid-2">${field("ca-pt", "PT", raw(`<textarea id="ca-pt">${esc(p.cancellation.pt)}</textarea>`))}${field("ca-en", "EN", raw(`<textarea id="ca-en">${esc(p.cancellation.en)}</textarea>`))}</div><p class="hint">${t("admin.pricing.snapshotNote")}</p>`, "span-2")}
    </div>`);
    bind();
  };
  const readGeneral = () => { s.currency = "AOA"; s.driver = { ...s.driver, hourlyRate: num(val("pr-drv", view)) || 0, minHoursPerDay: num(val("pr-drvmin", view)) || 4, capacity: Math.max(0, Math.floor(num(val("pr-cap", view)) || 0)) }; s.fleet = { ...s.fleet, blockWholeDay: $("#pr-whole", view).checked }; s.staleHours = num(val("pr-stale", view)) || 4; p.rounding = Number(val("pr-round", view)); s.minDays = num(val("pr-min", view)); s.maxDays = num(val("pr-max", view)); s.graceHours = num(val("pr-grace", view)); s.prepHours = num(val("pr-prep", view)); s.requireEmail = $("#pr-email", view).checked; p.cancellation = { pt: val("ca-pt", view), en: val("ca-en", view) }; };
  const fail = (k) => { err = k; draw(); return false; };
  const add = (fn) => () => { readGeneral(); err = ""; if (fn() !== false) draw(); };
  const bind = () => {
    $$("[data-rm]", view).forEach((b) => b.addEventListener("click", () => { readGeneral(); const [kind, id] = b.dataset.rm.split("|"); const list = kind === "locations" ? s.locations : p[kind]; list.splice(list.findIndex((x) => x.id === id), 1); draw(); }));
    $("#add-se", view).addEventListener("click", add(() => { const m = num(val("se-m", view)), label = val("se-l", view).trim(), a = val("se-s", view), b = val("se-e", view); if (!label || !a || !b || !(m > 0)) return fail("validation.required"); if (b < a) return fail("validation.returnAfterPickup"); p.seasonal.push({ id: uid(), label, start: a, end: b, multiplier: m, vehicleId: val("se-v", view) || null }); }));
    $("#add-ti", view).addEventListener("click", add(() => { const d = num(val("ti-d", view)), pc = num(val("ti-p", view)); if (!(d >= 1) || !(pc > 0 && pc <= 100)) return fail("validation.number"); p.tiers.push({ id: uid(), minDays: d, discountPct: pc }); }));
    $("#add-ex", view).addEventListener("click", add(() => { const pr = num(val("ex-pr", view)), pt = val("ex-pt", view).trim(), en = val("ex-en", view).trim(); if ((!pt && !en) || !(pr >= 0)) return fail("validation.required"); p.extras.push({ id: uid(), label: { pt, en }, price: pr, perDay: $("#ex-day", view).checked }); }));
    $("#add-pe", view).addEventListener("click", add(() => { const am = num(val("pe-am", view)), pt = val("pe-pt", view).trim(), en = val("pe-en", view).trim(); if ((!pt && !en) || !(am >= 0)) return fail("validation.required"); p.penalties.push({ id: uid(), label: { pt, en }, amount: am, unit: val("pe-un", view) }); }));
    $("#add-lo", view).addEventListener("click", add(() => { const fe = num(val("lo-fe", view)), pt = val("lo-pt", view).trim(), en = val("lo-en", view).trim(); if ((!pt && !en) || !(fe >= 0)) return fail("validation.required"); s.locations.push({ id: uid(), name: { pt, en }, fee: fe }); }));
    $("#save", view).addEventListener("click", async () => { readGeneral(); try { await data.savePricing(p); await data.saveSettings(s); toast(t("common.saved")); } catch { toast(t("common.error"), true); } });
  };
  draw();
}

/* ───────── Pagamentos registados manualmente ───────── */
const PTYPES = ["rental", "deposit_in", "deposit_out", "extra"], PMETHODS = ["cash", "tpa", "transfer"];
async function payments(view) {
  if (!can$("payments.record") && !can$("payments.manage")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const eligible = s.bookings.filter((b) => ["confirmed", "in_progress", "completed"].includes(b.status));
  mount(view, html`${pageHeader(t("admin.payments.title"), t("admin.payments.description"))}<div class="stack"><div class="note" role="note">${t("admin.payments.noAutomation")}</div>
    ${can$("payments.record") ? panel(t("admin.payments.register"), html`<div class="form-grid-4">
      ${field("pay-ref", t("admin.bookings.ref"), selectEl("pay-ref", [["", t("form.select")], ...eligible.map((b) => [b.ref, `${b.ref} · ${b.customerName}`])]))}${field("pay-type", t("admin.payments.type"), selectEl("pay-type", PTYPES.map((x) => [x, t(`paymentType.${x}`)])))}
      ${field("pay-amount", t("admin.payments.amount"), raw('<input id="pay-amount" type="number">'))}${field("pay-date", t("admin.payments.date"), raw(`<input id="pay-date" type="date" value="${luandaDateKey(new Date())}">`))}
      ${field("pay-method", t("admin.payments.method"), selectEl("pay-method", PMETHODS.map((x) => [x, t(`paymentMethod.${x}`)])))}${field("pay-reference", t("admin.payments.reference"), raw('<input id="pay-reference">'))}${field("pay-note", t("form.notes"), raw('<input id="pay-note">'))}
      <div class="end"><button class="btn btn-primary" id="pay-save">${t("admin.payments.register")}</button></div></div><div id="pay-summary"></div>`) : ""}
    <div id="edit-box"></div><div id="tbl"></div></div>`);
  const cur = (ref) => eligible.find((b) => b.ref === ref)?.snapshot?.currency ?? s.settings.currency;
  $("#pay-ref", view)?.addEventListener("change", () => {
    const b = eligible.find((x) => x.ref === val("pay-ref", view)); const box = $("#pay-summary", view);
    if (!b?.snapshot) return void (box.innerHTML = "");
    const f = financialSummary(b.snapshot.total, b.snapshot.currency, s.payments.filter((p) => p.bookingRef === b.ref));
    mount(box, html`<dl class="dl cols-4"><div><dt>${t("admin.payments.contracted")}</dt><dd>${money(f.contracted, f.currency)}</dd></div><div><dt>${t("admin.payments.received")}</dt><dd>${money(f.received, f.currency)}</dd></div><div><dt>${t("admin.payments.outstanding")}</dt><dd>${money(f.outstanding, f.currency)}</dd></div><div><dt>${t("admin.payments.depositHeld")}</dt><dd>${money(f.depositHeld, f.currency)}</dd></div></dl>`);
  });
  $("#pay-save", view)?.addEventListener("click", async () => {
    const ref = val("pay-ref", view), amount = num(val("pay-amount", view));
    setError("pay-ref", ref ? null : "validation.required", view); setError("pay-amount", amount > 0 ? null : "validation.positive", view);
    if (!ref || !(amount > 0)) return;
    if (val("pay-type", view) === "deposit_out") {
      const held = depositStatus(0, s.payments.filter((p) => p.bookingRef === ref)).held;
      if (amount < held && !val("pay-note", view).trim()) { setError("pay-note", "ext.withholdNote", view); return; }
    }
    await act(() => data.registerPayment({ bookingRef: ref, type: val("pay-type", view), amount, currency: cur(ref), date: val("pay-date", view), method: val("pay-method", view), reference: val("pay-reference", view).trim() || null, note: val("pay-note", view) }, actor()), "admin.payments.registered");
  });
  mountTable($("#tbl", view), {
    caption: "payments", rows: s.payments, rowKey: (p) => p.id, searchText: (p) => `${p.bookingRef} ${p.reference ?? ""}`,
    filters: [{ id: "type", label: t("admin.payments.type"), options: PTYPES.map((x) => [x, t(`paymentType.${x}`)]), test: (p, v) => p.type === v }],
    empty: { title: t("admin.payments.empty.title"), text: t("admin.payments.empty.text") },
    columns: [
      { id: "date", header: t("admin.payments.date"), sort: (p) => p.date, cell: (p) => formatDate(`${p.date}T12:00:00+01:00`, A.lang) },
      { id: "ref", header: t("admin.bookings.ref"), sort: (p) => p.bookingRef, cell: (p) => html`<a class="link" href="#/reservas/${p.bookingRef}">${p.bookingRef}</a>` },
      { id: "type", header: t("admin.payments.type"), cell: (p) => t(`paymentType.${p.type}`) }, { id: "amount", header: t("admin.payments.amount"), sort: (p) => p.amount, cell: (p) => money(p.amount, p.currency) },
      { id: "method", header: t("admin.payments.method"), cell: (p) => t(`paymentMethod.${p.method}`) }, { id: "by", header: t("admin.payments.by"), cell: (p) => p.recordedBy },
      { id: "edit", header: t("common.actions"), cell: (p) => (can$("payments.manage") ? html`<button class="btn btn-ghost btn-sm" data-edit="${p.id}">${t("common.edit")}</button>` : "") },
    ],
    onDraw: (body) => $$("[data-edit]", body).forEach((b) => b.addEventListener("click", () => {
      const p = s.payments.find((x) => x.id === b.dataset.edit);
      mount($("#edit-box", view), panel(t("admin.payments.edit"), html`<div class="form-row">${field("ed-amount", t("admin.payments.amount"), raw(`<input id="ed-amount" type="number" value="${p.amount}">`))}${field("ed-reason", t("admin.payments.editReason"), raw('<input id="ed-reason">'))}<div class="end row"><button class="btn btn-primary" id="ed-save">${t("common.save")}</button><button class="btn btn-ghost" id="ed-cancel">${t("common.cancel")}</button></div></div>`));
      $("#ed-cancel", view).addEventListener("click", () => ($("#edit-box", view).innerHTML = ""));
      $("#ed-save", view).addEventListener("click", async () => {
        const amount = num(val("ed-amount", view)), reason = val("ed-reason", view).trim();
        setError("ed-reason", reason ? null : "validation.required", view); setError("ed-amount", amount > 0 ? null : "validation.positive", view);
        if (reason && amount > 0) await act(() => data.editPayment(p.id, { amount }, reason, actor()), "common.saved");
      });
    })),
  });
}

/* ───────── Conteúdos ───────── */
async function content(view) {
  if (!can$("content")) return mount(view, noAccess());
  const [c0, s0] = await Promise.all([data.getContent(), data.getSettings()]);
  const c = structuredClone(c0), s = structuredClone(s0);
  const loc = (id, label, get, rows = 4) => html`<fieldset class="loc"><legend>${label}<span class="tag-missing" id="${id}-m" ${hasMissingTranslation(get()) ? "" : raw("hidden")}>${t("admin.content.missing")}</span></legend><div class="form-grid-2"><textarea rows="${rows}" id="${id}-pt" aria-label="${label} (PT)">${get().pt}</textarea><textarea rows="${rows}" id="${id}-en" aria-label="${label} (EN)">${get().en}</textarea></div></fieldset>`;
  const draw = () => {
    mount(view, html`${pageHeader(t("admin.content.title"), t("admin.content.description"), `<button class="btn btn-primary" id="save">${t("common.save")}</button>`)}<div class="stack">
      ${panel(t("admin.content.contacts"), html`<p class="hint">${t("admin.content.contactsHint")}</p><div class="form-grid-2">${[["whatsapp", t("admin.content.whatsapp")], ["phone", t("contacts.phone")], ["email", t("contacts.email")], ["address", t("contacts.address")], ["hours", t("contacts.hours")]].map(([k, l]) => field(`ct-${k}`, l, raw(`<input id="ct-${k}" value="${esc(s.contact[k])}">`)))}</div>`)}
      ${panel(t("admin.content.conditions"), html`${loc("cd-pay", t("admin.content.acceptedPayments"), () => s.acceptedPayments, 3)}${loc("cd-drv", t("admin.content.driverRules"), () => s.driverRules, 3)}${loc("cd-km", t("admin.content.mileageRules"), () => s.mileageRules, 3)}`)}
      ${panel(t("admin.content.texts"), html`${loc("tx-about", t("nav.about"), () => c.about)}${loc("tx-wa", t("ext.waMessage"), () => (c.whatsappMessage ??= { pt: "", en: "" }), 3)}<p class="hint">${t("ext.waMessageHint")}</p>${loc("tx-biz", t("business.eyebrow"), () => c.business)}${loc("tx-banner", t("admin.content.banner"), () => c.banner, 2)}${loc("tx-seo", t("admin.content.seo"), () => c.seoDescription, 2)}${loc("tx-terms", t("nav.terms"), () => c.terms, 6)}${loc("tx-priv", t("nav.privacy"), () => c.privacy, 6)}${loc("tx-contract", t("ext.contractTemplate"), () => (c.contractTemplate ??= { pt: "", en: "" }), 12)}<p class="hint">${t("ext.contractHint")}</p><p class="hint">${t("admin.content.legalHint")}</p>`)}
      ${panel(t("admin.content.images"), html`<div class="form-grid-2">${["hero", "detail"].map((k) => html`<div><label class="lbl" for="img-${k}">${k === "hero" ? t("admin.content.heroImage") : t("admin.content.detailImage")}</label><input id="img-${k}" type="file" accept="image/jpeg,image/png,image/webp">${c[`${k}Image`] ? html`<div class="row"><img class="thumb" src="${c[`${k}Image`]}" alt=""><button class="btn btn-ghost btn-sm" data-defimg="${k}">${t("admin.content.useDefaultImage")}</button></div>` : html`<p class="hint">${t("admin.content.defaultImage")}</p>`}</div>`)}</div><p class="hint">${t("admin.content.logoNote")}</p>`)}
      ${panel("FAQ", html`<ul class="plain">${c.faq.map((f) => html`<li class="faq-edit" data-faq="${f.id}">${loc(`faq-q-${f.id}`, t("admin.content.question"), () => f.q, 2)}${loc(`faq-a-${f.id}`, t("admin.content.answer"), () => f.a, 3)}<div class="row"><label class="check"><input type="checkbox" data-fpub="${f.id}" ${f.published ? raw("checked") : ""}> ${t("admin.fleet.published")}</label><button class="btn btn-ghost btn-sm" data-frm="${f.id}">${icon("trash", 14)} ${t("common.remove")}</button></div></li>`)}</ul><button class="btn btn-outline" id="add-faq">+ ${t("admin.content.addFaq")}</button>`)}</div>`);
    bind();
  };
  const sync = () => {
    for (const k of Object.keys(s.contact)) s.contact[k] = val(`ct-${k}`, view);
    const L = (id) => ({ pt: val(`${id}-pt`, view), en: val(`${id}-en`, view) });
    s.acceptedPayments = L("cd-pay"); s.driverRules = L("cd-drv"); s.mileageRules = L("cd-km");
    c.about = L("tx-about"); c.whatsappMessage = L("tx-wa"); c.business = L("tx-biz"); c.banner = L("tx-banner"); c.seoDescription = L("tx-seo"); c.terms = L("tx-terms"); c.privacy = L("tx-priv"); c.contractTemplate = L("tx-contract");
    for (const f of c.faq) { f.q = L(`faq-q-${f.id}`); f.a = L(`faq-a-${f.id}`); f.published = $(`[data-fpub="${f.id}"]`, view).checked; }
  };
  const bind = () => {
    $$("textarea", view).forEach((el) => el.addEventListener("input", () => { const id = el.id.replace(/-(pt|en)$/, ""); const m = $(`#${id}-m`, view); if (m) m.hidden = !hasMissingTranslation({ pt: val(`${id}-pt`, view), en: val(`${id}-en`, view) }); }));
    for (const k of ["hero", "detail"]) {
      $(`#img-${k}`, view).addEventListener("change", async (e) => {
        const f = e.target.files[0];
        if (!f) return;
        if (f.size > 5 * 1024 * 1024) return toast(t("admin.fleet.photoSize", { name: f.name }), true);
        try { const up = await data.uploadContentImage(f); sync(); c[`${k}Image`] = up.url; draw(); } catch { e.target.value = ""; toast(t("common.error"), true); }
      });
      $(`[data-defimg="${k}"]`, view)?.addEventListener("click", () => { sync(); c[`${k}Image`] = null; draw(); });
    }
    $("#add-faq", view).addEventListener("click", () => { sync(); c.faq.push({ id: `f${Date.now()}`, q: { pt: "", en: "" }, a: { pt: "", en: "" }, published: false }); draw(); });
    $$("[data-frm]", view).forEach((b) => b.addEventListener("click", () => { sync(); c.faq = c.faq.filter((f) => f.id !== b.dataset.frm); draw(); }));
    $("#save", view).addEventListener("click", async () => { sync(); try { await data.saveContent(c); await data.saveSettings(s); toast(t("common.saved")); } catch { toast(t("common.error"), true); } });
  };
  draw();
}

/* ───────── Utilizadores ───────── */
async function users(view) {
  if (!can$("users")) return mount(view, noAccess());
  const list = await data.listUsers();
  const roles = ROLES.filter((r) => canManageRole(A.role, r));
  mount(view, html`${pageHeader(t("admin.users.title"), t("admin.users.description"))}<div class="stack"><div class="note" role="note">${t("admin.users.note")}</div>
    ${panel(t("admin.users.invite"), html`<div class="form-row">${field("u-name", t("form.name"), raw('<input id="u-name">'))}${field("u-email", t("form.email"), raw('<input id="u-email" type="email">'))}${field("u-role", t("admin.users.role"), selectEl("u-role", roles.map((r) => [r, t(`roles.${r}`)]), "attendant"))}<div class="end"><button class="btn btn-primary" id="u-invite">${t("admin.users.sendInvite")}</button></div></div>`)}<div id="tbl"></div></div>`);
  $("#u-invite", view).addEventListener("click", async () => {
    const name = val("u-name", view).trim(), email = val("u-email", view).trim();
    setError("u-name", name ? null : "validation.required", view); setError("u-email", /^\S+@\S+\.\S+$/.test(email) ? null : "validation.email", view);
    if (name && /^\S+@\S+\.\S+$/.test(email)) await act(() => data.inviteUser({ name, email, role: val("u-role", view) }, A.role), "admin.users.invited");
  });
  mountTable($("#tbl", view), {
    caption: "users", rows: list, rowKey: (u) => u.id, searchText: (u) => `${u.name} ${u.email}`, empty: { title: t("admin.users.empty.title"), text: t("admin.users.empty.text") },
    columns: [
      { id: "name", header: t("form.name"), sort: (u) => u.name, cell: (u) => u.name }, { id: "email", header: t("form.email"), cell: (u) => u.email },
      { id: "role", header: t("admin.users.role"), cell: (u) => canManageRole(A.role, u.role) ? html`<select data-role="${u.id}" aria-label="${t("admin.users.role")} ${u.name}">${options(roles.map((r) => [r, t(`roles.${r}`)]), u.role)}</select>` : t(`roles.${u.role}`) },
      { id: "st", header: t("admin.bookings.status"), cell: (u) => (u.active ? t("admin.users.active") : t("admin.users.inactive")) },
      { id: "act", header: t("common.actions"), cell: (u) => (canManageRole(A.role, u.role) ? html`<button class="btn btn-outline btn-sm" data-active="${u.id}" data-val="${!u.active}">${u.active ? t("admin.users.deactivate") : t("admin.users.activate")}</button>` : "") },
    ],
    onDraw: (body) => {
      $$("[data-role]", body).forEach((el) => el.addEventListener("change", () => act(() => data.updateUser(el.dataset.role, { role: el.value }, A.role), "common.saved")));
      $$("[data-active]", body).forEach((el) => el.addEventListener("click", () => act(() => data.updateUser(el.dataset.active, { active: el.dataset.val === "true" }, A.role), "common.saved")));
    },
  });
}

/* ───────── Relatórios ───────── */
async function reports(view, st = (reports.state ??= { preset: "30", from: luandaDateKey(Date.now() - 30 * DAY_MS), to: luandaDateKey(new Date()) })) {
  if (!can$("reports")) return mount(view, noAccess());
  const s = await data.getAdminSnapshot();
  const range = st.preset === "custom" ? { from: luandaLocalToIso(`${st.from}T00:00`) ?? new Date().toISOString(), to: luandaLocalToIso(`${st.to}T23:59`) ?? new Date().toISOString() } : { from: new Date(Date.now() - Number(st.preset) * DAY_MS).toISOString(), to: new Date().toISOString() };
  const cur = s.settings.currency;
  const r = computeReport({ bookings: s.bookings, payments: s.payments, vehicles: s.vehicles, from: range.from, to: range.to, currency: cur });
  const maxS = Math.max(1, ...BOOKING_STATUSES.map((x) => r.byStatus[x]));
  const mrow = (k, v, b = false) => html`<tr><th scope="row">${k}</th><td class="num ${b ? "bold" : ""}">${money(v, cur)}</td></tr>`;
  mount(view, html`${pageHeader(t("admin.reports.title"), t("admin.reports.description"), can$("export") ? `<button class="btn btn-outline" id="exp">${t("common.exportCsv")}</button>` : "")}
    <div class="toolbar">${field("rp-preset", t("admin.reports.period"), selectEl("rp-preset", [["7", t("admin.reports.last", { n: 7 })], ["30", t("admin.reports.last", { n: 30 })], ["90", t("admin.reports.last", { n: 90 })], ["365", t("admin.reports.last", { n: 365 })], ["custom", t("admin.reports.custom")]], st.preset))}
      ${st.preset === "custom" ? html`${field("rp-from", t("admin.bookings.from"), raw(`<input id="rp-from" type="date" value="${st.from}">`))}${field("rp-to", t("admin.bookings.to"), raw(`<input id="rp-to" type="date" value="${st.to}">`))}` : ""}</div>
    <div class="grid grid-4">${[[t("admin.reports.requests"), r.requests], [t("admin.reports.conversion"), `${Math.round(r.conversion * 100)}%`], [t("admin.reports.utilization"), `${Math.round(r.utilization * 100)}%`], [t("admin.reports.confirmedCount"), r.byStatus.confirmed + r.byStatus.in_progress + r.byStatus.completed]].map(([l, v]) => html`<div class="kpi"><p class="kpi-label">${l}</p><p class="kpi-value">${v}</p></div>`)}</div>
    <div class="grid grid-2">${panel(t("admin.reports.money"), html`<table class="plain-table"><tbody>${mrow(t("admin.reports.estimated"), r.money.estimated)}${mrow(t("admin.payments.contracted"), r.money.contracted)}${mrow(t("admin.payments.received"), r.money.received)}${mrow(t("admin.payments.outstanding"), r.money.outstanding, true)}</tbody></table><p class="hint">${t("admin.reports.moneyNote")}</p>`)}
      ${panel(t("admin.reports.byStatus"), html`${BOOKING_STATUSES.map((x) => html`<div class="bar-row"><span>${t(`status.${x}`)}</span><div class="bar"><i style="width:${Math.round((r.byStatus[x] / maxS) * 100)}%"></i></div><strong>${r.byStatus[x]}</strong></div>`)}`)}
      ${panel(t("admin.reports.topVehicles"), r.topVehicles.length ? html`<ol class="plain">${r.topVehicles.map((v) => html`<li class="between"><span>${vname(s.vehicles, v.vehicleId)}</span><strong>${v.requests}</strong></li>`)}</ol>` : html`<p class="muted">${t("common.none")}</p>`)}</div>`);
  $("#rp-preset", view).addEventListener("change", (e) => { st.preset = e.target.value; reports(view, st); });
  $("#rp-from", view)?.addEventListener("change", (e) => { st.from = e.target.value; reports(view, st); });
  $("#rp-to", view)?.addEventListener("change", (e) => { st.to = e.target.value; reports(view, st); });
  $("#exp", view)?.addEventListener("click", () => downloadCsv("relatorio.csv", [["metric", "value"], ["requests", r.requests], ["conversion", r.conversion], ["utilization", r.utilization], ["estimated", r.money.estimated], ["contracted", r.money.contracted], ["received", r.money.received], ["outstanding", r.money.outstanding], ...BOOKING_STATUSES.map((x) => [`status_${x}`, r.byStatus[x]])]));
}

/* ───────── Início de sessão, recuperação e definição de palavra-passe ───────── */
function authView(view, mode) {
  const login = mode === "login", recover = mode === "recover", setpw = mode === "setpw";
  const EMAIL = /^\S+@\S+\.\S+$/;
  const title = login ? t("admin.login.title") : recover ? t("admin.recover.title") : t("admin.setpw.title");
  const label = login ? t("admin.login.submit") : recover ? t("admin.recover.submit") : t("admin.setpw.submit");
  const pw = (id, autocomplete, text) => field(id, text, raw(`<input id="${id}" type="password" autocomplete="${autocomplete}">`));
  installBrandSprite();
  mount(view, html`<div class="auth"><div class="auth-logo">${raw(eagleIcon())}${raw(wordmark())}</div><h1>${title}</h1>${setpw ? html`<p>${t("admin.setpw.intro")}</p>` : ""}
    <p class="field-error" id="form-error" role="alert" hidden></p><div class="note" id="form-note" role="status" hidden></div>
    <form class="stack" novalidate>${setpw ? "" : field("email", t("form.email"), raw('<input id="email" type="email" autocomplete="username">'))}
    ${login ? pw("password", "current-password", t("admin.login.password")) : ""}${setpw ? html`${pw("password", "new-password", t("admin.login.password"))}${pw("password2", "new-password", t("admin.setpw.confirm"))}` : ""}
    <button class="btn btn-primary" type="submit">${label}</button></form>
    ${setpw ? "" : html`<a class="link" href="${login ? "#/recuperar" : "#/login"}">${login ? t("admin.login.forgot") : t("admin.recover.back")}</a>`}</div>`);
  const err = $("#form-error", view), note = $("#form-note", view), btn = $("button[type=submit]", view);
  const fail = (key) => { err.textContent = t(key); err.hidden = false; };
  if (setpw && !session.peekRecoveryToken()) { fail("admin.setpw.invalidLink"); btn.disabled = true; }
  const why = (e) => (e?.status === 429 ? "admin.login.rateLimited" : "admin.login.unavailable");
  $("#email", view)?.addEventListener("blur", () => setError("email", EMAIL.test(val("email", view)) ? null : "validation.email", view));
  $("form", view).addEventListener("submit", async (e) => {
    e.preventDefault();
    err.hidden = true; note.hidden = true;
    const email = setpw ? "" : val("email", view).trim(), pass = login || setpw ? val("password", view) : "";
    if (!setpw) setError("email", EMAIL.test(email) ? null : "validation.email", view);
    if (login) setError("password", pass ? null : "validation.required", view);
    if (setpw) {
      setError("password", pass.length >= 10 ? null : "validation.passwordMin", view);
      setError("password2", val("password2", view) === pass ? null : "validation.passwordMatch", view);
      if (pass.length < 10 || val("password2", view) !== pass) return;
    }
    if (!setpw && !EMAIL.test(email)) return;
    if (login && !pass) return;
    btn.disabled = true;
    try {
      if (login) { btn.textContent = t("admin.login.busy"); await session.login(email, pass); location.hash = "#/"; return; }
      if (recover) { await session.requestRecovery(email); note.textContent = t("admin.recover.sent"); note.hidden = false; btn.disabled = false; return; }
      const token = session.peekRecoveryToken();
      if (!token) { fail("admin.setpw.invalidLink"); btn.disabled = false; return; }
      await session.setPasswordWithToken(token, pass);
      session.clearRecoveryToken();
      mount(view, html`<div class="auth"><h1>${t("admin.setpw.title")}</h1><div class="note" role="status">${t("admin.setpw.done")}</div><a class="link" href="#/login">${t("admin.login.title")}</a></div>`);
    } catch (ex) {
      btn.disabled = false; btn.textContent = label;
      if (login) fail(ex?.status === 401 ? "admin.login.error" : ex?.status === 403 ? "admin.login.forbidden" : why(ex));
      else if (setpw) fail(ex?.status === 401 ? "admin.setpw.invalidLink" : ex?.status === 400 ? "admin.setpw.rejected" : why(ex));
      else fail(why(ex));
    }
  });
}


  return { get pricing() { return pricing; }, get payments() { return payments; }, get content() { return content; }, get users() { return users; }, get reports() { return reports; }, get authView() { return authView; }, get empty() { return empty; } };
  })();

  // src/admin.js
  const __m0 = (() => {
const data = __m1;
const session = __m2;
const { eagleIcon, installBrandSprite, wordmark } = __m4;
const { LOCALES, detectLocale, rememberLocale, translate } = __m5;
const v1 = __m8;
const v2 = __m24;
const v3 = __m25;
const { A, $, $$, can$, esc, html, loadingBlock, mount, raw, t, toast } = __m19;
const { icon } = __m23;
/* Painel de administração: SPA com rotas por hash, sessão real e dados na API. */
// compatibilidade: browsers sem structuredClone (dados são só JSON)
if (typeof structuredClone === "undefined") globalThis.structuredClone = (v) => JSON.parse(JSON.stringify(v));










const NAV = [
  ["/", "dashboard", "dashboard", ["bookings.read", "fleet"]], ["/reservas", "bookings", "clip", ["bookings.read"]], ["/calendario", "calendar", "check", ["fleet", "bookings"]],
  ["/frota", "fleet", "car", ["fleet"]], ["/entregas", "inspections", "key", ["checkinout"]], ["/clientes", "customers", "msg", ["customers"]],
  ["/precos", "pricing", "download", ["pricing"]], ["/pagamentos", "payments", "plus", ["payments.record", "payments.manage"]], ["/conteudos", "content", "mail", ["content"]],
  ["/relatorios", "reports", "star", ["reports"]], ["/utilizadores", "users", "phone", ["users"]],
];
const BARE = [/^\/login$/, /^\/recuperar$/, /^\/definir-palavra-passe$/, /\/imprimir$/];
const OPEN = [/^\/login$/, /^\/recuperar$/, /^\/definir-palavra-passe$/];

// Links dos emails de convite/recuperação chegam como #access_token=…&type=invite|recovery.
(function captureAuthLink() {
  const h = location.hash;
  if (!/^#(access_token|error)=/.test(h)) return;
  const p = new URLSearchParams(h.slice(1));
  const token = p.get("access_token"), type = p.get("type");
  try { history.replaceState(null, "", location.pathname + location.search); } catch { /* sem History API */ }
  if (token && (type === "recovery" || type === "invite")) session.stashRecoveryToken(token);
  location.hash = "#/definir-palavra-passe";
})();

session.setOnExpired(() => { toast(t("admin.sessionExpired"), true); location.hash = "#/login"; });
window.addEventListener("unhandledrejection", (ev) => {
  ev.preventDefault();
  if (ev.reason?.code === "session_expired") return;
  console.error(ev.reason);
  toast(t("common.error"), true);
});
A.lang = detectLocale();

/* Indicador de processamento: barra no topo em qualquer pedido; em gravações (guardar, confirmar, criar…) mostra também
   «A processar…» e bloqueia cliques repetidos até a API responder. */
(function busyIndicator() {
  let all = 0, writes = 0, overlayTimer = null;
  const root = document.createElement("div");
  root.innerHTML = '<div class="busy-bar" hidden></div><div class="busy-overlay" role="status" aria-live="polite" hidden><div class="busy-box"><span class="busy-spin" aria-hidden="true"></span><span class="busy-text"></span></div></div>';
  document.body.append(...root.children);
  const bar = document.querySelector(".busy-bar"), overlay = document.querySelector(".busy-overlay"), text = document.querySelector(".busy-text");
  const sync = () => {
    bar.hidden = all <= 0;
    document.body.toggleAttribute("aria-busy", all > 0);
    if (writes > 0) {
      if (!overlayTimer && overlay.hidden) overlayTimer = setTimeout(() => { overlayTimer = null; if (writes > 0) { text.textContent = t("common.processing"); overlay.hidden = false; } }, 250);
    } else { clearTimeout(overlayTimer); overlayTimer = null; overlay.hidden = true; }
  };
  window.addEventListener("eraz:busy", (e) => { all = Math.max(0, all + e.detail.delta); if (e.detail.write) writes = Math.max(0, writes + e.detail.delta); sync(); });
})();

const routes = [
  [/^\/$/, (v) => v1.dashboard(v)], [/^\/reservas$/, (v) => v1.bookings(v)], [/^\/reservas\/nova$/, (v) => v1.bookingNew(v)],
  [/^\/reservas\/([^/]+)\/imprimir$/, (v, m) => v1.bookingPrint(v, decodeURIComponent(m[1]))], [/^\/reservas\/([^/]+)$/, (v, m) => v1.bookingDetail(v, decodeURIComponent(m[1]))],
  [/^\/calendario$/, (v) => v1.calendar(v)], [/^\/frota$/, (v) => v2.fleet(v)], [/^\/frota\/([^/]+)$/, (v, m) => v2.vehicleEditor(v, decodeURIComponent(m[1]))],
  [/^\/entregas$/, (v) => v2.inspections(v)], [/^\/clientes$/, (v) => v2.customers(v)], [/^\/clientes\/([^/]+)$/, (v, m) => v2.customerEditor(v, decodeURIComponent(m[1]))],
  [/^\/precos$/, (v) => v3.pricing(v)], [/^\/pagamentos$/, (v) => v3.payments(v)], [/^\/conteudos$/, (v) => v3.content(v)], [/^\/utilizadores$/, (v) => v3.users(v)],
  [/^\/relatorios$/, (v) => v3.reports(v)], [/^\/login$/, (v) => v3.authView(v, "login")], [/^\/recuperar$/, (v) => v3.authView(v, "recover")], [/^\/definir-palavra-passe$/, (v) => v3.authView(v, "setpw")],
];
const currentPath = () => (location.hash.replace(/^#/, "") || "/").replace(/\?.*$/, "");

function shell() {
  installBrandSprite();
  const path = currentPath();
  const bare = BARE.some((r) => r.test(path));
  document.body.classList.toggle("bare", bare);
  if (bare) return mount($("#app"), html`<main id="view" tabindex="-1"></main>`);
  const items = NAV.filter(([, , , perms]) => perms.some((p) => can$(p)));
  const active = (to) => (to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`));
  const nav = html`<nav aria-label="${t("admin.nav.label")}">${items.map(([to, key, ic]) => html`<a href="#${to}" ${active(to) ? html`class="active" aria-current="page"` : ""}>${icon(ic, 17)} ${t(`admin.nav.${key}`)}</a>`)}</nav>`;
  mount($("#app"), html`<a class="sr-only" href="#view">${t("nav.skip")}</a>
    <aside class="sidebar"><div class="logo">${raw(eagleIcon())}${raw(wordmark("ADMIN"))}</div>${nav}</aside>
    <div class="main-col">
      <header class="topbar"><button class="btn btn-ghost btn-icon" id="menu" aria-expanded="false" aria-label="${t("nav.openMenu")}">${icon("menu", 22)}</button><div class="topbar-right">
        <span class="who" title="${A.user?.email ?? ""}">${A.user?.name ?? ""} · ${t(`roles.${A.role}`)}</span>
        <div role="group" aria-label="${t("nav.language")}" class="lang">${LOCALES.map((l) => html`<button type="button" data-l="${l}" aria-pressed="${l === A.lang}">${l.toUpperCase()}</button>`)}</div>
        <button class="btn btn-outline btn-sm" id="logout" type="button">${t("admin.logout")}</button>${can$("bookings.read") ? html`<a class="bell" href="#/reservas" id="bell" aria-label="${t("admin.notifications", { n: 0 })}">${icon("bell", 19)}<span class="bell-n" hidden></span></a>` : ""}</div></header>
      <div class="mobile-nav-box" id="mnav" hidden>${nav}</div>
      <main id="view" tabindex="-1"></main></div>`);
  $("#logout").addEventListener("click", async () => { await session.logout(); A.user = null; location.hash = "#/login"; });
  $$("[data-l]").forEach((b) => b.addEventListener("click", () => { A.lang = b.dataset.l; rememberLocale(A.lang); document.documentElement.lang = A.lang; render(); }));
  $("#menu").addEventListener("click", (e) => { const box = $("#mnav"); box.hidden = !box.hidden; e.currentTarget.setAttribute("aria-expanded", String(!box.hidden)); });
  data.getAdminSnapshot().then((s) => {
    const n = s.bookings.filter((b) => !b.read).length; const bell = $("#bell"); if (!bell) return;
    bell.setAttribute("aria-label", t("admin.notifications", { n })); const badge = $(".bell-n", bell); badge.textContent = n; badge.hidden = n === 0;
  }).catch(() => {});
}

async function render() {
  document.documentElement.lang = A.lang;
  document.title = "ERAZ Admin";
  const path = currentPath();
  if (!session.isSignedIn() && !OPEN.some((r) => r.test(path))) { location.hash = "#/login"; return; }
  if (session.isSignedIn() && (path === "/login" || path === "/recuperar")) { location.hash = "#/"; return; }
  const me = session.getUser();
  A.user = me; if (me) A.role = me.role;
  shell();
  const view = $("#view");
  mount(view, loadingBlock());
  const hit = routes.map(([re, fn]) => [re.exec(path), fn]).find(([m]) => m);
  try {
    if (hit) await hit[1](view, hit[0]);
    else mount(view, html`<div class="state-box"><h3>404</h3><p>${translate(A.lang, "notfound.text")}</p></div>`);
  } catch (e) {
    console.error(e);
    mount(view, html`<div role="alert" class="state-box state-box--error"><p><strong>${t("common.error")}</strong></p></div>`);
  }
}
A.rerender = render;
window.addEventListener("hashchange", () => { window.scrollTo(0, 0); render(); });
render();

  return {  };
  })();

})();
