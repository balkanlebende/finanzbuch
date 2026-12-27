'use strict';
/* Mein Finanzbuch – privates Haushaltsbuch
   Daten: Google Drive (Ordner "Finanzbuch") oder Demo-Modus (nur dieses Gerät). */

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
const MON_KURZ = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
const CFG = window.FINANZBUCH_CONFIG || {};

/* ================= Hilfsfunktionen ================= */
const eurFmt = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });
const zahlFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 2 });
const eur = n => eurFmt.format(n || 0);
const kursFmt = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 4 });
// Betrag in seiner eigenen Währung anzeigen
const geld = (n, code) => !code || code === 'EUR' ? eur(n) : zahlFmt.format(n) + ' ' + code;
const pad = n => String(n).padStart(2, '0');
const heute = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monatsKey = (j, m) => `${j}-${pad(m + 1)}`;
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const rund2 = n => Math.round(n * 100) / 100;

function parseBetrag(s) {
  s = String(s || '').trim().replace(/\s|€|rsd|din/gi, '');
  if (!s) return NaN;
  if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '');
  return parseFloat(s);
}
function betragAnzeige(n) { return zahlFmt.format(n).replace(/\./g, ' '); }
function inEur(e) { return fremd(e.waehrung) ? rund2(e.betrag / (e.kurs || 1)) : e.betrag; }
function fremd(code) { return !!code && code !== 'EUR'; }
// Kurse: Punkt und Komma sind beide Dezimaltrenner (1.955 = 1,955)
function parseKurs(s) { return parseFloat(String(s || '').trim().replace(',', '.')); }

// DOM-Helfer: Text wird immer als Text gesetzt (nie als HTML) – schützt vor eingeschleustem Code.
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  if (attrs) for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.setAttribute('style', v);
    else if (k in el && k !== 'list') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) {
    if (kid == null || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}
function toast(text, ms = 2200) {
  const t = document.getElementById('toast');
  t.textContent = text; t.classList.add('zeigen');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('zeigen'), ms);
}

/* ================= Standard-Daten ================= */
function standardDaten() {
  return {
    version: 1,
    einstellungen: {
      kurs: 117.2,
      katAus: ['Lebensmittel', 'Miete & Wohnen', 'Strom', 'Nebenkosten', 'Internet & TV', 'Mobilfunk', 'Auto & Tanken',
        'Gesundheit', 'Versicherungen', 'Haushalt', 'Kleidung', 'Freizeit & Ausflüge', 'Business & Content', 'Abos', 'Geschenke', 'Sonstiges'],
      katEin: ['Haupteinnahme', 'Sonstige Einnahmen'],
      katUnterlagen: ['Versicherungen', 'Ausweise & Personalien', 'Wohnen', 'Auto', 'Gesundheit', 'Verträge', 'Bank & Steuern', 'Sonstiges'],
      vorlagen: [
        { id: uid(), typ: 'aus', name: 'Strom', kategorie: 'Strom', betrag: null, waehrung: 'RSD' },
        { id: uid(), typ: 'aus', name: 'Nebenkosten (Infostan)', kategorie: 'Nebenkosten', betrag: null, waehrung: 'RSD' },
        { id: uid(), typ: 'aus', name: 'Internet & TV (MTS)', kategorie: 'Internet & TV', betrag: null, waehrung: 'RSD' },
        { id: uid(), typ: 'aus', name: 'Mobilfunk', kategorie: 'Mobilfunk', betrag: null, waehrung: 'RSD' }
      ]
    },
    eintraege: []
  };
}

/* ================= Speicher: Demo (nur dieses Gerät) ================= */
const idb = {
  db: null,
  async open() {
    if (this.db) return this.db;
    this.db = await new Promise((res, rej) => {
      const r = indexedDB.open('finanzbuch-demo', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('belege');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async op(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const tx = db.transaction('belege', mode); const req = fn(tx.objectStore('belege'));
      tx.oncomplete = () => res(req && req.result); tx.onerror = () => rej(tx.error);
    });
  }
};
const DemoSpeicher = {
  name: 'demo',
  async laden() {
    const roh = localStorage.getItem('finanzbuch-demo');
    if (roh) return JSON.parse(roh);
    const d = standardDaten(); await demoBeispiele(d); return d;
  },
  async speichern(d) { localStorage.setItem('finanzbuch-demo', JSON.stringify(d)); },
  async belegAblegen(blob, name) { const id = uid(); await idb.op('readwrite', s => s.put({ blob, name, mime: blob.type }, id)); return { id, name, mime: blob.type }; },
  async belegHolen(id) { const r = await idb.op('readonly', s => s.get(id)); return r ? r.blob : null; },
  async belegLoeschen(id) { await idb.op('readwrite', s => s.delete(id)); },
  async zuruecksetzen() { localStorage.removeItem('finanzbuch-demo'); await idb.op('readwrite', s => s.clear()); }
};

async function demoBeispiele(d) {
  const j = new Date().getFullYear(), m = new Date().getMonth();
  const k = d.einstellungen.kurs;
  const v = d.einstellungen.vorlagen;
  const add = (mo, tag, typ, beschreibung, kategorie, betrag, waehrung, extra = {}) => {
    const dt = new Date(j, m - mo, tag);
    d.eintraege.push({ id: uid(), datum: `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`, typ, beschreibung, kategorie, betrag, waehrung, kurs: k, ...extra });
  };
  for (let mo = 0; mo < 4; mo++) {
    add(mo, 1, 'ein', 'Haupteinnahme', 'Haupteinnahme', 1450, 'EUR');
    if (mo % 2 === 0) add(mo, 15, 'ein', 'Kooperation', 'Sonstige Einnahmen', 180, 'EUR');
    add(mo, 3, 'aus', 'Miete', 'Miete & Wohnen', 350, 'EUR');
    add(mo, 6, 'aus', 'Maxi Einkauf', 'Lebensmittel', 6840 + mo * 310, 'RSD');
    add(mo, 13, 'aus', 'Pijaca Zemun', 'Lebensmittel', 2350, 'RSD');
    add(mo, 20, 'aus', 'Lidl', 'Lebensmittel', 5120 - mo * 200, 'RSD');
    add(mo, 9, 'aus', 'Tanken', 'Auto & Tanken', 5500, 'RSD');
    if (mo > 0) {
      add(mo, 10, 'aus', 'Strom', 'Strom', 4200 + mo * 700, 'RSD', { vorlageId: v[0].id });
      add(mo, 12, 'aus', 'Nebenkosten (Infostan)', 'Nebenkosten', 3900, 'RSD', { vorlageId: v[1].id });
      add(mo, 8, 'aus', 'Internet & TV (MTS)', 'Internet & TV', 3599, 'RSD', { vorlageId: v[2].id });
    }
    add(mo, 8, 'aus', 'Mobilfunk', 'Mobilfunk', 1999, 'RSD', { vorlageId: v[3].id });
    add(mo, 12, 'aus', 'Claude-Abo', 'Abos', 2599, 'RSD');
  }
  // Beispiel-Beleg als Bild
  try {
    const c = document.createElement('canvas'); c.width = 600; c.height = 900;
    const g = c.getContext('2d');
    g.fillStyle = '#fffdf8'; g.fillRect(0, 0, 600, 900);
    g.fillStyle = '#2A211B'; g.font = 'bold 38px Georgia'; g.textAlign = 'center';
    g.fillText('MAXI', 300, 80); g.font = '22px monospace'; g.fillText('Beispiel-Beleg', 300, 120);
    g.textAlign = 'left';
    [['Hleb', '120,00'], ['Mleko 1l', '159,99'], ['Jaja 10 kom', '329,00'], ['Kajmak', '420,00'], ['Paprika 1kg', '249,00'], ['Kafa', '699,00']]
      .forEach(([a, b], i) => { g.fillText(a, 60, 200 + i * 46); g.textAlign = 'right'; g.fillText(b, 540, 200 + i * 46); g.textAlign = 'left'; });
    g.fillRect(60, 500, 480, 2); g.font = 'bold 28px monospace'; g.fillText('UKUPNO', 60, 550); g.textAlign = 'right'; g.fillText('6.840,00', 540, 550);
    const blob = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.85));
    const b = await DemoSpeicher.belegAblegen(blob, 'beleg-maxi.jpg');
    const e = d.eintraege.find(x => x.beschreibung === 'Maxi Einkauf');
    if (e) e.beleg = b;
  } catch (e) { /* ohne Beispielbeleg weiter */ }
}

/* ================= Speicher: Google Drive ================= */
const DRIVE = 'https://www.googleapis.com/drive/v3';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const Google = {
  token: null, ablauf: 0, client: null, warten: null,
  laden() {
    return new Promise((res, rej) => {
      if (window.google && google.accounts) return res();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.onload = res; s.onerror = () => rej(new Error('Google-Anmeldung konnte nicht geladen werden.'));
      document.head.append(s);
    });
  },
  async anmelden() {
    await this.laden();
    if (!this.client) {
      this.client = google.accounts.oauth2.initTokenClient({
        client_id: CFG.googleClientId, scope: SCOPE,
        callback: r => { const w = this.warten; this.warten = null; if (!w) return; r.error ? w.rej(new Error(r.error)) : (this.token = r.access_token, this.ablauf = Date.now() + (r.expires_in - 120) * 1000, w.res()); },
        error_callback: e => { const w = this.warten; this.warten = null; if (w) w.rej(new Error(e.type || 'abgebrochen')); }
      });
    }
    await new Promise((res, rej) => { this.warten = { res, rej }; this.client.requestAccessToken({ prompt: '' }); });
  },
  gueltig() { return this.token && Date.now() < this.ablauf; },
  async sicherToken() {
    if (this.gueltig()) return;
    // Neu verbinden braucht einen Tipp (sonst blockt der Browser das Google-Fenster)
    await neuVerbindenFenster();
  },
  abmelden() {
    if (this.token && window.google) google.accounts.oauth2.revoke(this.token, () => {});
    this.token = null; this.ablauf = 0;
  }
};
async function api(url, opt = {}, nochmal = true) {
  await Google.sicherToken();
  const r = await fetch(url, { ...opt, headers: { ...(opt.headers || {}), Authorization: 'Bearer ' + Google.token } });
  if (r.status === 401 && nochmal) { Google.token = null; return api(url, opt, false); }
  if (!r.ok) throw new Error('Google Drive meldet Fehler ' + r.status);
  return r;
}
const q = s => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
const DriveSpeicher = {
  name: 'drive', ordner: null, belegOrdner: null, datei: null,
  async suchen(query) {
    const r = await api(`${DRIVE}/files?q=${encodeURIComponent(query)}&fields=files(id,name)&spaces=drive&pageSize=10`);
    return (await r.json()).files || [];
  },
  async ordnerHolen(name, eltern) {
    const f = await this.suchen(`name='${q(name)}' and mimeType='application/vnd.google-apps.folder' and trashed=false and '${eltern}' in parents`);
    if (f.length) return f[0].id;
    const r = await api(`${DRIVE}/files?fields=id`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [eltern] }) });
    return (await r.json()).id;
  },
  async hochladen(meta, blob) {
    const f = new FormData();
    f.append('metadata', new Blob([JSON.stringify(meta)], { type: 'application/json' }));
    f.append('file', blob);
    const r = await api(`${UPLOAD}/files?uploadType=multipart&fields=id,name,mimeType`, { method: 'POST', body: f });
    return r.json();
  },
  async laden() {
    this.ordner = await this.ordnerHolen('Finanzbuch', 'root');
    this.belegOrdner = await this.ordnerHolen('Belege', this.ordner);
    const f = await this.suchen(`name='finanzbuch-daten.json' and '${this.ordner}' in parents and trashed=false`);
    if (!f.length) { const d = standardDaten(); await this.speichern(d); return d; }
    this.datei = f[0].id;
    const r = await api(`${DRIVE}/files/${this.datei}?alt=media`);
    return r.json();
  },
  async speichern(d) {
    const blob = new Blob([JSON.stringify(d)], { type: 'application/json' });
    if (!this.datei) {
      const r = await this.hochladen({ name: 'finanzbuch-daten.json', parents: [this.ordner], mimeType: 'application/json' }, blob);
      this.datei = r.id;
    } else {
      await api(`${UPLOAD}/files/${this.datei}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: blob });
    }
  },
  async belegAblegen(blob, name) {
    const r = await this.hochladen({ name, parents: [this.belegOrdner] }, blob);
    return { id: r.id, name: r.name, mime: r.mimeType || blob.type };
  },
  async belegHolen(id) { const r = await api(`${DRIVE}/files/${id}?alt=media`); return r.blob(); },
  // Nicht endgültig löschen: Beleg kommt in den Drive-Papierkorb.
  async belegLoeschen(id) { await api(`${DRIVE}/files/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
};

/* ================= Zustand ================= */
const jetzt = new Date();
const S = {
  speicher: null, daten: null, ansicht: 'monat',
  jahr: jetzt.getFullYear(), monat: jetzt.getMonth(),
  stat: { zeitraum: String(jetzt.getFullYear()), von: '', bis: '', typ: 'aus', kategorie: null },
  objekt: null, // gewähltes Objekt (id, 'allgemein' oder null = alles)
  speicherStatus: 'ok'
};
const belegCache = new Map();

let speicherKette = Promise.resolve();
function speichern() {
  S.speicherStatus = 'laeuft'; statusZeigen();
  const kopie = JSON.parse(JSON.stringify(S.daten));
  speicherKette = speicherKette.then(() => S.speicher.speichern(kopie))
    .then(() => { S.speicherStatus = 'ok'; statusZeigen(); })
    .catch(err => { S.speicherStatus = 'fehler'; statusZeigen(); toast('Speichern fehlgeschlagen: ' + err.message, 5000); });
  return speicherKette;
}

/* ================= Start / Anmeldung ================= */
function startBild(fehler) {
  const app = document.getElementById('app'); app.replaceChildren();
  const hatGoogle = !!CFG.googleClientId;
  // Demo nur beim Testen auf dem eigenen Rechner – in der Online-Version gibt es nur die Google-Anmeldung
  const lokal = ['localhost', '127.0.0.1'].includes(location.hostname) || location.protocol === 'file:';
  app.append(h('div', { class: 'start' }, h('div', { class: 'start-karte' },
    h('img', { src: 'icon-192.png', alt: '' }),
    h('h1', null, 'Mein Finanzbuch'),
    h('p', null, 'Einnahmen, Ausgaben und Belege – privat in deinem Google Drive.'),
    fehler ? h('p', { style: 'color:var(--rost)' }, fehler) : null,
    hatGoogle ? h('button', { class: 'btn', onclick: googleStart }, 'Mit Google anmelden') :
      h('p', { class: 'klein' }, 'Google-Anmeldung ist noch nicht eingerichtet.'),
    lokal ? h('button', { class: 'btn zweit', onclick: demoStart }, 'Demo ansehen (nur auf diesem Gerät)') : null,
    h('div', { class: 'klein' }, 'Nur du hast Zugriff. Die Daten liegen im Ordner „Finanzbuch“ in deinem Google Drive.')
  )));
}
async function googleStart() {
  try {
    await Google.anmelden();
    S.speicher = DriveSpeicher;
    ladeBild('Lade deine Daten aus Google Drive …');
    S.daten = migrieren(await DriveSpeicher.laden());
    localStorage.setItem('finanzbuch-modus', 'drive');
    await datenBereit();
    zeichnen();
    neuigkeitHinweis();
  } catch (e) { startBild('Anmeldung nicht geklappt: ' + e.message); }
}
async function demoStart() {
  S.speicher = DemoSpeicher;
  S.daten = migrieren(await DemoSpeicher.laden());
  await DemoSpeicher.speichern(S.daten);
  await datenBereit();
  zeichnen();
  neuigkeitHinweis();
}
function ladeBild(text) {
  document.getElementById('app').replaceChildren(h('div', { class: 'start' }, h('div', { class: 'start-karte' }, h('img', { src: 'icon-192.png', alt: '' }), h('p', null, text))));
}
function migrieren(d) {
  const std = standardDaten();
  d.einstellungen = { ...std.einstellungen, ...(d.einstellungen || {}) };
  d.eintraege = d.eintraege || [];
  d.serien = d.serien || [];
  d.garantien = d.garantien || [];
  d.unterlagen = d.unterlagen || [];
  d.einstellungen.objekte = d.einstellungen.objekte || [];
  d.einstellungen.waehrungen = d.einstellungen.waehrungen || [];
  return d;
}

/* ================= Währungen =================
   Euro ist Hauptwährung, Dinar ist fest dabei (einstellungen.kurs). Weitere legt man in den Einstellungen an:
   einstellungen.waehrungen = [{ code, kurs }], kurs = so viel ist 1 Euro wert. Jeder Eintrag merkt sich seinen Kurs. */
const waehrungsCodes = () => ['EUR', 'RSD', ...S.daten.einstellungen.waehrungen.map(w => w.code)];
function kursVon(code) {
  if (!fremd(code)) return 1;
  if (code === 'RSD') return S.daten.einstellungen.kurs;
  const w = S.daten.einstellungen.waehrungen.find(x => x.code === code);
  return w ? w.kurs : null;
}
const waehrungKurz = code => code === 'EUR' ? '€' : code;
function waehrungName(code) { try { return new Intl.DisplayNames(['de'], { type: 'currency' }).of(code); } catch (e) { return code; } }
// Angelegte Währungen, dazu die des Eintrags, falls sie inzwischen entfernt wurde
function codesMit(aktuell) { const l = waehrungsCodes(); if (aktuell && !l.includes(aktuell)) l.push(aktuell); return l; }
function waehrungSelect(aktuell) { return h('select', null, codesMit(aktuell).map(k => h('option', { value: k, selected: k === aktuell }, waehrungKurz(k)))); }
function waehrungFormular(w) {
  const E = S.daten.einstellungen;
  const haeufig = ['CHF', 'BAM', 'MKD', 'ALL', 'HUF', 'RON', 'BGN', 'TRY', 'USD', 'GBP', 'CZK', 'PLN', 'SEK', 'DKK', 'NOK'];
  let alle = []; try { alle = Intl.supportedValuesOf('currency'); } catch (e) { /* älterer Browser: nur die häufigen */ }
  const frei = k => !waehrungsCodes().includes(k);
  const opt = k => h('option', { value: k }, `${waehrungName(k)} (${k})`);
  const code = w ? null : h('select', null,
    h('optgroup', { label: 'Häufig' }, haeufig.filter(frei).map(opt)),
    h('optgroup', { label: 'Alle' }, alle.filter(k => frei(k) && !haeufig.includes(k)).sort((a, b) => waehrungName(a).localeCompare(waehrungName(b), 'de')).map(opt)));
  const kurs = h('input', { type: 'text', inputmode: 'decimal', value: w ? kursFmt.format(w.kurs).replace(/\./g, '') : '', placeholder: 'z. B. 0,94' });
  const einheit = h('span', null, w ? w.code : code.value);
  if (code) code.addEventListener('change', () => { einheit.textContent = code.value; });
  const zu = fenster([h('h2', null, w ? waehrungName(w.code) : 'Neue Währung'),
    h('form', { class: 'formular', onsubmit: ev => {
      ev.preventDefault();
      const k = parseKurs(kurs.value);
      if (!(k > 0)) { toast('Bitte einen gültigen Kurs eingeben'); kurs.focus(); return; }
      if (w) w.kurs = k; else E.waehrungen.push({ code: code.value, kurs: k });
      speichern(); zu(); zeichnen();
    } },
      code ? h('div', { class: 'feld' }, h('label', null, 'Währung'), code) : null,
      h('div', { class: 'feld' }, h('label', null, 'Kurs: 1 Euro ='), h('div', { class: 'betrag-feld' }, kurs, einheit),
        h('div', { class: 'umrechnung' }, 'Den aktuellen Kurs findest du zum Beispiel, wenn du nach „1 Euro in“ und der Währung suchst. Ein neuer Kurs gilt nur für neue Einträge.')),
      h('div', { class: 'fenster-fuss' }, h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), h('button', { class: 'btn', type: 'submit' }, 'Speichern'))))]);
}
function waehrungEntfernen(w) {
  const E = S.daten.einstellungen;
  // Laufende Buchungen brauchen den Kurs weiter
  const nutzt = [...S.daten.serien.filter(x => !x.ende).map(x => [x.waehrung, x.beschreibung || x.kategorie]), ...E.vorlagen.map(x => [x.waehrung, x.name])].find(([k]) => k === w.code);
  if (nutzt) return toast(`${w.code} wird noch gebraucht: „${nutzt[1]}“. Dort zuerst die Währung ändern oder die Buchung beenden.`, 6000);
  if (!confirm(`${waehrungName(w.code)} entfernen? Bestehende Einträge behalten ihren Betrag und Kurs.`)) return;
  E.waehrungen = E.waehrungen.filter(x => x !== w); speichern(); zeichnen();
}

/* ================= Objekte (z. B. Wohnung und Haus) =================
   Freiwillig: Ohne angelegte Objekte ist davon in der App nichts zu sehen.
   Einträge ohne objektId = „Allgemein“. */
const objekte = () => S.daten.einstellungen.objekte;
const objektVon = id => objekte().find(o => o.id === id) || null;
const objektName = id => { const o = objektVon(id); return o ? o.name : 'Allgemein'; };
// Passt ein Eintrag zum gewählten Filter?
function passtZuObjekt(e, wahl) {
  if (!wahl) return true;
  return wahl === 'allgemein' ? !objektVon(e.objektId) : e.objektId === wahl;
}
// Auswahlfeld für Formulare; null, wenn keine Objekte angelegt sind
function objektSelect(aktuell) {
  if (!objekte().length) return null;
  return h('select', null, h('option', { value: '' }, 'Allgemein'),
    objekte().map(o => h('option', { value: o.id, selected: o.id === aktuell }, o.name)));
}
function objektFeld(sel) { return sel ? h('div', { class: 'feld' }, h('label', null, 'Objekt'), sel) : null; }
function objektSetzen(ziel, sel) { if (!sel) return; if (sel.value) ziel.objektId = sel.value; else delete ziel.objektId; }
// Filter über Monat, Jahr und Statistik
function objektFilter() {
  if (!objekte().length) return null;
  const wahl = S.objekt || '';
  return h('div', { class: 'objekt-filter' },
    h('select', { 'aria-label': 'Objekt', onchange: ev => { S.objekt = ev.target.value || null; S.stat.kategorie = null; zeichnen(); } },
      h('option', { value: '' }, 'Alles zusammen'),
      objekte().map(o => h('option', { value: o.id, selected: wahl === o.id }, o.name)),
      h('option', { value: 'allgemein', selected: wahl === 'allgemein' }, 'Allgemein (ohne Objekt)')));
}
// Einnahmen, Ausgaben und Rest je Objekt (Monat, Jahr, Statistik).
function objektUebersicht(alle, zeitText) {
  if (!objekte().length || S.objekt) return null;
  const zeile = (name, liste, wahl) => {
    const ein = summe(liste, 'ein'), aus = summe(liste, 'aus'), rest = rund2(ein - aus);
    return h('button', { class: 'objekt-zeile', onclick: () => { S.objekt = wahl; S.stat.kategorie = null; zeichnen(); window.scrollTo(0, 0); } },
      h('span', { class: 'name' }, name),
      h('span', { class: 'rest' + (rest < 0 ? ' minus' : '') }, eur(rest)),
      h('span', { class: 'kat' }, `Ein ${eur(ein)} · Aus ${eur(aus)}`));
  };
  const reihen = objekte().map(o => zeile(o.name, alle.filter(e => e.objektId === o.id), o.id));
  const ohne = alle.filter(e => passtZuObjekt(e, 'allgemein'));
  if (ohne.length) reihen.push(zeile('Allgemein', ohne, 'allgemein'));
  return h('section', { class: 'abschnitt' },
    h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Nach Objekt'), h('span', { class: 'hinweis' }, zeitText + ' · was übrig bleibt')), reihen);
}
function objektFormular(o) {
  const name = h('input', { type: 'text', value: o ? o.name : '', placeholder: 'z. B. Wohnung Köln, Haus Serbien', maxlength: 60 });
  const zu = fenster([h('h2', null, o ? 'Objekt ändern' : 'Neues Objekt'),
    h('form', { class: 'formular', onsubmit: ev => {
      ev.preventDefault();
      const n = name.value.trim();
      if (!n) return toast('Bitte einen Namen eingeben');
      if (objekte().some(x => x !== o && x.name.toLowerCase() === n.toLowerCase())) return toast('Diesen Namen gibt es schon');
      if (o) o.name = n; else objekte().push({ id: uid(), name: n });
      speichern(); zu(); zeichnen();
    } },
      h('div', { class: 'feld' }, h('label', null, 'Name'), name),
      h('div', { class: 'fenster-fuss' }, h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), h('button', { class: 'btn', type: 'submit' }, 'Speichern'))))]);
  setTimeout(() => name.focus(), 50);
}
function objektEntfernen(o) {
  const n = S.daten.eintraege.filter(e => e.objektId === o.id).length;
  if (!confirm(`Objekt „${o.name}“ entfernen?` + (n ? ` ${n} Einträge bleiben erhalten, stehen danach aber unter „Allgemein“. Das lässt sich nicht rückgängig machen.` : ''))) return;
  [...S.daten.eintraege, ...S.daten.serien, ...S.daten.einstellungen.vorlagen].forEach(x => { if (x.objektId === o.id) delete x.objektId; });
  S.daten.einstellungen.objekte = objekte().filter(x => x !== o);
  if (S.objekt === o.id) S.objekt = null;
  speichern(); zeichnen();
}

/* ================= Wiederkehrende Buchungen ================= */
const INTERVALLE = { 1: 'monatlich', 3: 'vierteljährlich', 12: 'jährlich' };
// Datum n Monate nach dem Start, gleicher Tag (am Monatsende gekürzt, z. B. 31. -> 30.)
function datumPlusMonate(start, n) {
  const [j, m, t] = start.split('-').map(Number);
  const d = new Date(j, m - 1 + n, 1);
  const letzter = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(Math.min(t, letzter))}`;
}
// Trägt alle fälligen Beträge bis Ende des aktuellen Monats automatisch ein
function serienAusfuehren() {
  const grenze = monatsKey(jetzt.getFullYear(), jetzt.getMonth()) + '-31';
  let neu = 0;
  for (const se of S.daten.serien) {
    const kurs = kursVon(se.waehrung);
    if (!kurs) continue; // Währung nicht (mehr) angelegt: nichts Falsches eintragen
    for (let i = 0; i < 600; i++) {
      const datum = datumPlusMonate(se.start, i * se.intervall);
      if (datum > grenze || (se.ende && datum > se.ende)) break;
      if ((se.ausgelassen || []).includes(datum)) continue;
      if (S.daten.eintraege.some(e => e.serieId === se.id && e.datum === datum)) continue;
      S.daten.eintraege.push({ id: uid(), erstellt: Date.now(), datum, typ: se.typ, beschreibung: se.beschreibung, kategorie: se.kategorie,
        betrag: se.betrag, waehrung: se.waehrung, kurs, serieId: se.id, ...(se.objektId ? { objektId: se.objektId } : {}) });
      neu++;
    }
  }
  return neu;
}
async function datenBereit() {
  if (serienAusfuehren()) await speichern();
}

/* ================= Haupt-Rahmen ================= */
function zeichnen() {
  const app = document.getElementById('app'); app.replaceChildren();
  const reiter = [['monat', 'Monat'], ['jahr', 'Jahr'], ['statistik', 'Statistik'], ['garantien', 'Garantien'], ['unterlagen', 'Unterlagen'], ['einstellungen', 'Einstellungen']];
  const bald = garantienBald(); const baldU = unterlagenBald();
  app.append(
    h('header', { class: 'kopf' },
      h('div', { class: 'kopf-zeile' },
        h('h1', null, 'Mein Finanzbuch'),
        h('div', { class: 'status' },
          S.speicher.name === 'demo' ? h('span', { class: 'badge' }, 'DEMO') : null,
          h('span', { id: 'speicherstatus' }))),
      h('nav', { class: 'reiter' }, reiter.map(([k, t]) =>
        h('button', { class: S.ansicht === k ? 'aktiv' : '', onclick: () => { S.ansicht = k; zeichnen(); window.scrollTo(0, 0); } },
          k === 'einstellungen' ? [h('span', { class: 'lang' }, t), h('span', { class: 'kurz', 'aria-hidden': 'true' }, '⚙')] : t,
          k === 'garantien' && bald ? h('span', { class: 'zaehler', title: bald + ' Garantie(n) laufen bald ab' }, String(bald)) : null,
          k === 'unterlagen' && baldU ? h('span', { class: 'zaehler', title: baldU + ' Unterlage(n) laufen bald ab' }, String(baldU)) : null)))),
    h('main', null, ({ monat: monatAnsicht, jahr: jahrAnsicht, statistik: statistikAnsicht, garantien: garantienAnsicht, unterlagen: unterlagenAnsicht, einstellungen: einstellungenAnsicht })[S.ansicht]()),
    S.ansicht !== 'einstellungen' ? (() => { const t = { garantien: 'Neue Garantie', unterlagen: 'Neue Unterlage' }[S.ansicht] || 'Neuer Eintrag'; return h('button', { class: 'plus', title: t, 'aria-label': t, onclick: () => S.ansicht === 'garantien' ? garantieFormular() : S.ansicht === 'unterlagen' ? unterlageFormular() : formular() }, '+'); })() : null
  );
  statusZeigen();
}
function statusZeigen() {
  const el = document.getElementById('speicherstatus'); if (!el) return;
  el.textContent = { ok: S.speicher.name === 'drive' ? 'In Drive gespeichert ✓' : 'Nur auf diesem Gerät', laeuft: 'Speichert …', fehler: 'Nicht gespeichert!' }[S.speicherStatus];
}

/* ================= Summen ================= */
function eintraegeIm(praefix) { return S.daten.eintraege.filter(e => e.datum.startsWith(praefix) && passtZuObjekt(e, S.objekt)); }
function summe(liste, typ) { return rund2(liste.filter(e => e.typ === typ).reduce((s, e) => s + inEur(e), 0)); }
function summenKarten(liste) {
  const ein = summe(liste, 'ein'), aus = summe(liste, 'aus'), rest = rund2(ein - aus);
  return h('div', { class: 'summen' },
    h('div', { class: 'summe ein' }, h('div', { class: 'lbl' }, 'Einnahmen'), h('div', { class: 'wert' }, eur(ein))),
    h('div', { class: 'summe aus' }, h('div', { class: 'lbl' }, 'Ausgaben'), h('div', { class: 'wert' }, eur(aus))),
    h('div', { class: 'summe rest' }, h('div', { class: 'lbl' }, 'Übrig'), h('div', { class: 'wert' + (rest < 0 ? ' minus' : '') }, eur(rest))));
}

/* ================= Monatsansicht ================= */
function monatAnsicht() {
  const key = monatsKey(S.jahr, S.monat);
  const liste = eintraegeIm(key).sort((a, b) => a.datum.localeCompare(b.datum) || (a.erstellt || 0) - (b.erstellt || 0));
  const wechsel = d => { let m = S.monat + d, j = S.jahr; if (m < 0) { m = 11; j--; } if (m > 11) { m = 0; j++; } S.monat = m; S.jahr = j; zeichnen(); };
  const offen = S.daten.einstellungen.vorlagen.filter(v => passtZuObjekt(v, S.objekt) && !S.daten.eintraege.some(e => e.vorlageId === v.id && e.datum.startsWith(key)));
  return h('div', null,
    h('div', { class: 'nav' },
      h('button', { class: 'rund', onclick: () => wechsel(-1), 'aria-label': 'Vormonat' }, '‹'),
      h('h2', null, `${MONATE[S.monat]} ${S.jahr}`),
      h('button', { class: 'rund', onclick: () => wechsel(1), 'aria-label': 'Nächster Monat' }, '›')),
    objektFilter(),
    summenKarten(liste),
    objektUebersicht(liste, `${MONATE[S.monat]} ${S.jahr}`),
    listeAbschnitt('Einnahmen', liste.filter(e => e.typ === 'ein'), 'ein'),
    offen.length ? offenAbschnitt(offen, key) : null,
    listeAbschnitt('Ausgaben', liste.filter(e => e.typ === 'aus'), 'aus'));
}
function listeAbschnitt(titel, liste, typ, mitJahr) {
  return h('section', { class: 'abschnitt' },
    h('div', { class: 'abschnitt-kopf' }, h('h3', null, titel), h('span', { class: 'zwischensumme' }, eur(summe(liste, typ)))),
    liste.length ? [h('div', { class: 'spalten' }, h('span', null, 'Datum'), h('span', null, 'Beschreibung'), h('span'), h('span', { class: 'r' }, 'Betrag')),
      ...liste.map(e => eintragZeile(e, mitJahr))]
      : h('div', { class: 'leer' }, typ === 'ein' ? 'Noch keine Einnahmen eingetragen.' : 'Noch keine Ausgaben eingetragen.'));
}
function eintragZeile(e, mitJahr) {
  const [j, m, t] = e.datum.split('-');
  return h('div', { class: 'zeile ' + e.typ, role: 'button', tabindex: 0, onclick: () => formular(e), onkeydown: ev => { if (ev.key === 'Enter') formular(e); } },
    h('span', { class: 'datum' }, mitJahr ? `${t}.${m}.${j.slice(2)}` : `${t}.${m}.`),
    h('span', { class: 'text' }, h('div', { class: 'beschr' }, e.beschreibung || '–'), h('div', { class: 'kat' }, e.kategorie + (objektVon(e.objektId) ? ' · ' + objektName(e.objektId) : '') + (e.serieId ? ' · ↻ ' + serienText(e.serieId) : ''))),
    e.beleg ? h('button', { class: 'beleg-btn', title: 'Beleg ansehen', 'aria-label': 'Beleg ansehen', onclick: ev => { ev.stopPropagation(); belegZeigen(e.beleg); } }, '📎') : h('span'),
    h('span', { class: 'betrag' }, (e.typ === 'aus' ? '− ' : '+ ') + eur(inEur(e)), fremd(e.waehrung) ? h('span', { class: 'orig' }, geld(e.betrag, e.waehrung)) : null));
}
function serienText(id) { const se = S.daten.serien.find(x => x.id === id); return se ? INTERVALLE[se.intervall] : 'wiederkehrend'; }
function offenAbschnitt(offen, key) {
  return h('section', { class: 'abschnitt offen' },
    h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Noch offen'), h('span', { class: 'hinweis' }, 'Fixkosten & regelmäßige Posten')),
    offen.map(v => h('div', { class: 'zeile' },
      h('span', { class: 'datum' }, '–'),
      h('span', { class: 'text' }, h('div', { class: 'beschr' }, v.name), h('div', { class: 'kat' }, v.kategorie + (objektVon(v.objektId) ? ' · ' + objektName(v.objektId) : '') + (v.betrag ? ' · ' + geld(v.betrag, v.waehrung) : ' · Betrag jeden Monat neu'))),
      h('button', { class: 'klein-btn', onclick: () => formular(null, { vorlage: v, monatKey: key }) }, 'Eintragen'))));
}

/* ================= Jahresansicht ================= */
function jahrAnsicht() {
  const alle = eintraegeIm(String(S.jahr));
  const maxAus = Math.max(1, ...Array.from({ length: 12 }, (_, m) => summe(eintraegeIm(monatsKey(S.jahr, m)), 'aus')));
  return h('div', null,
    h('div', { class: 'nav' },
      h('button', { class: 'rund', onclick: () => { S.jahr--; zeichnen(); }, 'aria-label': 'Vorjahr' }, '‹'),
      h('h2', null, String(S.jahr)),
      h('button', { class: 'rund', onclick: () => { S.jahr++; zeichnen(); }, 'aria-label': 'Nächstes Jahr' }, '›')),
    objektFilter(),
    summenKarten(alle),
    objektUebersicht(alle, String(S.jahr)),
    h('div', { class: 'jahr-raster' }, MONATE.map((name, m) => {
      const l = eintraegeIm(monatsKey(S.jahr, m)); const ein = summe(l, 'ein'), aus = summe(l, 'aus'), rest = rund2(ein - aus);
      const istJetzt = S.jahr === jetzt.getFullYear() && m === jetzt.getMonth();
      return h('button', { class: 'monat-karte' + (istJetzt ? ' jetzt' : '') + (l.length ? '' : ' leer-monat'), onclick: () => { S.monat = m; S.ansicht = 'monat'; zeichnen(); window.scrollTo(0, 0); } },
        h('h3', null, name),
        h('div', { class: 'r' }, h('span', null, 'Ein'), h('span', null, eur(ein))),
        h('div', { class: 'r' }, h('span', null, 'Aus'), h('span', null, eur(aus))),
        h('div', { class: 'r rest' + (rest < 0 ? ' minus' : '') }, h('span', null, 'Übrig'), h('span', null, eur(rest))),
        h('div', { class: 'balken', title: 'Ausgaben im Vergleich' }, h('div', { style: `width:${Math.round(aus / maxAus * 100)}%` })));
    })));
}

/* ================= Statistik ================= */
function zeitraumGrenzen() {
  const st = S.stat;
  if (st.zeitraum === '12') {
    const ende = new Date(jetzt.getFullYear(), jetzt.getMonth(), 1); const anf = new Date(ende.getFullYear(), ende.getMonth() - 11, 1);
    return [monatsKey(anf.getFullYear(), anf.getMonth()), monatsKey(ende.getFullYear(), ende.getMonth())];
  }
  if (st.zeitraum === 'eigen') return [st.von || monatsKey(jetzt.getFullYear(), 0), st.bis || monatsKey(jetzt.getFullYear(), jetzt.getMonth())];
  return [st.zeitraum + '-01', st.zeitraum + '-12'];
}
function monateZwischen(von, bis) {
  const out = []; let [j, m] = von.split('-').map(Number); const [jb, mb] = bis.split('-').map(Number);
  while ((j < jb || (j === jb && m <= mb)) && out.length < 120) { out.push(`${j}-${pad(m)}`); m++; if (m > 12) { m = 1; j++; } }
  return out;
}
function statistikAnsicht() {
  const st = S.stat;
  const jahre = [...new Set([jetzt.getFullYear(), ...S.daten.eintraege.map(e => +e.datum.slice(0, 4))])].sort((a, b) => b - a);
  const [von, bis] = zeitraumGrenzen();
  const monate = monateZwischen(von, bis);
  const pool = S.daten.eintraege.filter(e => passtZuObjekt(e, S.objekt));
  const liste = pool.filter(e => e.typ === st.typ && e.datum.slice(0, 7) >= von && e.datum.slice(0, 7) <= bis);
  const gesamt = rund2(liste.reduce((s, e) => s + inEur(e), 0));
  // Durchschnitt nur über Monate, in denen überhaupt etwas eingetragen ist
  const aktiveMonate = Math.max(1, monate.filter(mk => pool.some(e => e.datum.startsWith(mk))).length);
  const rerender = () => zeichnen();

  const filter = h('div', { class: 'filter' },
    h('div', { class: 'feld' }, h('label', null, 'Zeitraum'),
      h('select', { onchange: ev => { st.zeitraum = ev.target.value; st.kategorie = null; rerender(); } },
        jahre.map(j => h('option', { value: String(j), selected: st.zeitraum === String(j) }, 'Jahr ' + j)),
        h('option', { value: '12', selected: st.zeitraum === '12' }, 'Letzte 12 Monate'),
        h('option', { value: 'eigen', selected: st.zeitraum === 'eigen' }, 'Eigener Zeitraum …'))),
    st.zeitraum === 'eigen' ? [
      h('div', { class: 'feld' }, h('label', null, 'Von'), h('input', { type: 'month', value: von, onchange: ev => { st.von = ev.target.value; rerender(); } })),
      h('div', { class: 'feld' }, h('label', null, 'Bis'), h('input', { type: 'month', value: bis, onchange: ev => { st.bis = ev.target.value; rerender(); } }))] : null,
    h('div', { class: 'feld' }, h('span', { class: 'lbl' }, 'Art'),
      h('div', { class: 'umschalter' },
        h('button', { class: st.typ === 'aus' ? 'aktiv' : '', onclick: () => { st.typ = 'aus'; st.kategorie = null; rerender(); } }, 'Ausgaben'),
        h('button', { class: st.typ === 'ein' ? 'aktiv' : '', onclick: () => { st.typ = 'ein'; st.kategorie = null; rerender(); } }, 'Einnahmen'))));

  const zeitText = st.zeitraum === '12' ? 'letzte 12 Monate' : st.zeitraum === 'eigen' ? `${von} bis ${bis}` : 'Jahr ' + st.zeitraum;

  if (st.kategorie) {
    const kl = liste.filter(e => e.kategorie === st.kategorie).sort((a, b) => a.datum.localeCompare(b.datum));
    const proMonat = monate.map(mk => rund2(kl.filter(e => e.datum.startsWith(mk)).reduce((s, e) => s + inEur(e), 0)));
    const max = Math.max(1, ...proMonat); const summeK = rund2(kl.reduce((s, e) => s + inEur(e), 0));
    return h('div', null, objektFilter(), filter,
      h('button', { class: 'zurueck', onclick: () => { st.kategorie = null; rerender(); } }, '‹ Alle Kategorien'),
      h('div', { class: 'summen' },
        h('div', { class: 'summe aus' }, h('div', { class: 'lbl' }, st.kategorie), h('div', { class: 'wert' }, eur(summeK))),
        h('div', { class: 'summe' }, h('div', { class: 'lbl' }, 'Ø pro Monat'), h('div', { class: 'wert' }, eur(summeK / aktiveMonate))),
        h('div', { class: 'summe' }, h('div', { class: 'lbl' }, 'Anteil'), h('div', { class: 'wert' }, gesamt ? Math.round(summeK / gesamt * 100) + ' %' : '–'))),
      h('section', { class: 'abschnitt' },
        h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Verlauf'), h('span', { class: 'hinweis' }, zeitText)),
        h('div', { class: 'saeulen' }, proMonat.map(w => h('div', { class: 'saeule' }, h('span', { class: 'w' }, w ? Math.round(w) + ' €' : ''), h('div', { class: 's', style: `height:${Math.round(w / max * 120)}px` })))),
        h('div', { class: 'saeulen-achse' }, monate.map(mk => h('span', null, MON_KURZ[+mk.slice(5) - 1])))),
      listeAbschnitt('Alle Einträge', kl, st.typ, true));
  }

  const proKat = {};
  liste.forEach(e => { proKat[e.kategorie] = (proKat[e.kategorie] || 0) + inEur(e); });
  const reihen = Object.entries(proKat).sort((a, b) => b[1] - a[1]);
  const max = reihen.length ? reihen[0][1] : 1;
  return h('div', null, objektFilter(), filter,
    h('div', { class: 'summen' },
      h('div', { class: 'summe ' + st.typ }, h('div', { class: 'lbl' }, st.typ === 'aus' ? 'Ausgaben gesamt' : 'Einnahmen gesamt'), h('div', { class: 'wert' }, eur(gesamt))),
      h('div', { class: 'summe' }, h('div', { class: 'lbl' }, 'Ø pro Monat'), h('div', { class: 'wert' }, eur(gesamt / aktiveMonate))),
      h('div', { class: 'summe' }, h('div', { class: 'lbl' }, 'Einträge'), h('div', { class: 'wert' }, String(liste.length)))),
    h('section', { class: 'abschnitt' },
      h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Nach Kategorie'), h('span', { class: 'hinweis' }, zeitText + ' · antippen für Details')),
      reihen.length ? h('div', { class: 'balken-liste' }, reihen.map(([k, w]) =>
        h('button', { class: 'balken-zeile', onclick: () => { st.kategorie = k; rerender(); } },
          h('span', { class: 'name' }, k),
          h('span', { class: 'spur' }, h('div', { style: `width:${Math.max(1, Math.round(w / max * 100))}%` })),
          h('span', { class: 'wert' }, eur(w), h('small', null, Math.round(w / gesamt * 100) + ' %')))))
        : h('div', { class: 'leer' }, 'Keine Einträge in diesem Zeitraum.')),
    objektUebersicht(pool.filter(e => e.datum.slice(0, 7) >= von && e.datum.slice(0, 7) <= bis), zeitText));
}

/* ================= Einstellungen ================= */
// Bereiche zum Aufklappen; geöffnete bleiben offen, auch wenn die Ansicht neu gezeichnet wird
const offeneAbschnitte = new Set();
function klapp(titel, inhalt, zusatz) {
  const d = h('details', { class: 'abschnitt klapp' }, h('summary', { class: 'abschnitt-kopf' }, h('h3', null, titel), zusatz || null), inhalt);
  d.open = offeneAbschnitte.has(titel);
  d.addEventListener('toggle', () => { if (d.open) offeneAbschnitte.add(titel); else offeneAbschnitte.delete(titel); });
  return d;
}
function einstellungenAnsicht() {
  const E = S.daten.einstellungen;
  const kursIn = h('input', { type: 'text', inputmode: 'decimal', value: zahlFmt.format(E.kurs), style: 'width:120px' });
  const katBlock = (titel, feld) => {
    const neu = h('input', { type: 'text', placeholder: 'Neue Kategorie', style: 'flex:1;min-width:160px' });
    const add = () => { const v = neu.value.trim(); if (!v || E[feld].includes(v)) return; E[feld].push(v); speichern(); zeichnen(); };
    neu.addEventListener('keydown', ev => { if (ev.key === 'Enter') add(); });
    return [h('h3', { style: 'font-size:19px;margin-top:6px' }, titel),
      h('div', { class: 'chips' }, E[feld].map(k => h('span', { class: 'chip' }, k,
        h('button', { title: 'Entfernen', 'aria-label': k + ' entfernen', onclick: () => { if (confirm(`Kategorie „${k}“ entfernen? Bestehende Einträge behalten sie.`)) { E[feld] = E[feld].filter(x => x !== k); speichern(); zeichnen(); } } }, '×')))),
      h('div', { class: 'reihe' }, neu, h('button', { class: 'btn zweit', onclick: add }, 'Hinzufügen'))];
  };
  return h('div', null,
    klapp('Währungen & Kurse',
      h('div', { class: 'einst' },
        h('p', null, 'Beträge in anderen Währungen werden mit deinem Kurs in Euro umgerechnet. Ein neuer Kurs gilt für neue Einträge; alte Einträge behalten ihren Kurs.'),
        h('div', { class: 'reihe' }, h('span', null, '1 € ='), kursIn, h('span', null, 'RSD'),
          h('button', { class: 'btn', onclick: () => { const k = parseKurs(kursIn.value); if (!(k > 0)) return toast('Bitte einen gültigen Kurs eingeben'); E.kurs = k; speichern(); toast('Kurs gespeichert'); } }, 'Speichern')),
        E.waehrungen.map(w => h('div', { class: 'vorlage', style: 'margin-top:8px' },
          h('div', null, h('div', null, waehrungName(w.code)), h('div', { class: 'kat' }, `1 € = ${kursFmt.format(w.kurs)} ${w.code}`)),
          h('button', { class: 'klein-btn', onclick: () => waehrungFormular(w) }, 'Ändern'),
          h('button', { class: 'klein-btn', onclick: () => waehrungEntfernen(w) }, 'Entfernen'))),
        h('div', { style: 'margin-top:12px' }, h('button', { class: 'btn zweit', onclick: () => waehrungFormular() }, '+ Währung hinzufügen')))),
    klapp('Fixkosten & regelmäßige Posten',
      h('div', { class: 'einst' },
        h('p', null, 'Diese Posten erscheinen jeden Monat unter „Noch offen“, bis du sie eingetragen hast. Ohne Betrag = Betrag jeden Monat neu (z. B. Strom).'),
        E.vorlagen.map(v => h('div', { class: 'vorlage' },
          h('div', null, h('div', null, v.name), h('div', { class: 'kat' }, (v.typ === 'ein' ? 'Einnahme · ' : 'Ausgabe · ') + v.kategorie + (objektVon(v.objektId) ? ' · ' + objektName(v.objektId) : '') + ' · ' + (v.betrag ? geld(v.betrag, v.waehrung) : 'Betrag variabel'))),
          h('button', { class: 'klein-btn', onclick: () => vorlageFormular(v) }, 'Ändern'),
          h('button', { class: 'klein-btn', onclick: () => { if (confirm(`„${v.name}“ entfernen? Bereits eingetragene Beträge bleiben.`)) { E.vorlagen = E.vorlagen.filter(x => x !== v); speichern(); zeichnen(); } } }, 'Entfernen'))),
        h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn zweit', onclick: () => vorlageFormular() }, '+ Posten hinzufügen')))),
    klapp('Wiederkehrende Buchungen',
      h('div', { class: 'einst' },
        h('p', null, 'Gleichbleibende Beträge wie Netflix oder Versicherungen. Sie werden automatisch eingetragen. Neu anlegen: beim Eintragen „Wiederholen“ wählen.'),
        S.daten.serien.length ? S.daten.serien.map(se => h('div', { class: 'vorlage' },
          h('div', null, h('div', null, se.beschreibung || se.kategorie),
            h('div', { class: 'kat' }, `${se.typ === 'ein' ? 'Einnahme' : 'Ausgabe'}${objektVon(se.objektId) ? ' · ' + objektName(se.objektId) : ''} · ${geld(se.betrag, se.waehrung)} · ${INTERVALLE[se.intervall]} · seit ${se.start.split('-').reverse().join('.')}` + (se.ende ? ` · beendet ${se.ende.split('-').reverse().join('.')}` : ''))),
          !se.ende ? h('button', { class: 'klein-btn', onclick: () => serieFormular(se) }, 'Ändern') : h('span'),
          !se.ende
            ? h('button', { class: 'klein-btn', onclick: async () => { if (confirm(`„${se.beschreibung}“ beenden? Ab heute wird nichts mehr eingetragen, bisherige Einträge bleiben.`)) { se.ende = heute(); await speichern(); zeichnen(); } } }, 'Beenden')
            : h('button', { class: 'klein-btn', onclick: async () => { if (confirm('Aus der Liste entfernen? Bisherige Einträge bleiben.')) { S.daten.serien = S.daten.serien.filter(x => x !== se); await speichern(); zeichnen(); } } }, 'Entfernen')))
          : h('p', { style: 'font-style:italic' }, 'Noch keine.'))),
    klapp('Objekte (Wohnungen, Häuser …)',
      h('div', { class: 'einst' },
        h('p', null, 'Nur nötig, wenn du Einnahmen und Ausgaben für mehrere Wohnungen oder Häuser trennen möchtest. Beim Eintragen wählst du dann das Objekt aus. Tipp für Vermieter: Lege Apartments oder Zimmer unter Kategorien › Einnahmen an, dann siehst du in der Statistik, was jedes einbringt.'),
        objekte().map(o => h('div', { class: 'vorlage' },
          h('div', null, o.name),
          h('button', { class: 'klein-btn', onclick: () => objektFormular(o) }, 'Ändern'),
          h('button', { class: 'klein-btn', onclick: () => objektEntfernen(o) }, 'Entfernen'))),
        h('div', { style: 'margin-top:10px' }, h('button', { class: 'btn zweit', onclick: () => objektFormular() }, '+ Objekt hinzufügen')))),
    klapp('Kategorien',
      h('div', { class: 'einst' }, katBlock('Ausgaben', 'katAus'), katBlock('Einnahmen', 'katEin'), katBlock('Unterlagen', 'katUnterlagen'))),
    klapp('Was ist neu?',
      h('div', { class: 'einst' }, NEUIGKEITEN.map(n => h('div', { class: 'neuigkeit' },
        h('div', { class: 'kat' }, n.datum.split('-').reverse().join('.')),
        h('ul', null, n.punkte.map(t => h('li', null, t)))))),
      h('span', { class: 'kat' }, 'zuletzt ' + NEUIGKEITEN[0].datum.split('-').reverse().join('.'))),
    h('section', { class: 'abschnitt' }, h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Daten & Konto')),
      h('div', { class: 'einst' },
        h('p', null, S.speicher.name === 'drive'
          ? 'Deine Daten liegen in Google Drive im Ordner „Finanzbuch“ (Datei finanzbuch-daten.json + Ordner Belege).'
          : 'Demo-Modus: Die Daten liegen nur in diesem Browser und sind nicht gesichert.'),
        h('div', { class: 'reihe' },
          h('button', { class: 'btn zweit', onclick: csvExport }, 'Als Tabelle exportieren (CSV)'),
          h('button', { class: 'btn zweit', onclick: jsonExport }, 'Sicherung herunterladen'),
          S.speicher.name === 'demo'
            ? h('button', { class: 'btn gefahr', onclick: async () => { if (confirm('Alle Demo-Daten löschen und neu beginnen?')) { await DemoSpeicher.zuruecksetzen(); belegCache.clear(); S.daten = migrieren(await DemoSpeicher.laden()); await DemoSpeicher.speichern(S.daten); zeichnen(); toast('Demo zurückgesetzt'); } } }, 'Demo zurücksetzen')
            : null,
          h('button', { class: 'btn', onclick: () => { if (S.speicher.name === 'drive') Google.abmelden(); localStorage.removeItem('finanzbuch-modus'); S.speicher = null; S.daten = null; S.objekt = null; belegCache.clear(); startBild(); } }, S.speicher.name === 'drive' ? 'Abmelden' : 'Demo beenden')),
        h('p', { class: 'hinweis', style: 'opacity:.6;font-size:12px' }, 'App-Version ' + APP_VERSION))));
}
function herunterladen(blob, name) {
  const a = h('a', { href: URL.createObjectURL(blob), download: name }); document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 3000);
}
function csvExport() {
  const zelle = v => { const s = String(v ?? ''); return /[;"\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const zahl = n => String(n).replace('.', ',');
  const zeilen = [['Datum', 'Art', 'Beschreibung', 'Kategorie', 'Betrag', 'Währung', 'Kurs', 'Betrag in EUR', 'Beleg', ...(objekte().length ? ['Objekt'] : [])]];
  [...S.daten.eintraege].sort((a, b) => a.datum.localeCompare(b.datum)).forEach(e =>
    zeilen.push([e.datum.split('-').reverse().join('.'), e.typ === 'ein' ? 'Einnahme' : 'Ausgabe', e.beschreibung, e.kategorie, zahl(e.betrag), e.waehrung, fremd(e.waehrung) ? zahl(e.kurs) : '', zahl(inEur(e)), e.beleg ? e.beleg.name : '',
      ...(objekte().length ? [objektName(e.objektId)] : [])]));
  herunterladen(new Blob(['﻿' + zeilen.map(z => z.map(zelle).join(';')).join('\r\n')], { type: 'text/csv' }), `finanzbuch-${heute()}.csv`);
}
function jsonExport() { herunterladen(new Blob([JSON.stringify(S.daten, null, 2)], { type: 'application/json' }), `finanzbuch-sicherung-${heute()}.json`); }

/* ================= Fenster ================= */
function fenster(inhalt, klasse = 'fenster') {
  const schleier = h('div', { class: 'schleier' });
  const box = h('div', { class: klasse, role: 'dialog', 'aria-modal': 'true' }, inhalt);
  const zu = () => { schleier.remove(); document.removeEventListener('keydown', esc); };
  const esc = ev => { if (ev.key === 'Escape') zu(); };
  schleier.addEventListener('mousedown', ev => { if (ev.target === schleier) zu(); });
  document.addEventListener('keydown', esc);
  schleier.append(box); document.body.append(schleier);
  return zu;
}

function neuVerbindenFenster() {
  return new Promise((res, rej) => {
    let zu;
    const knopf = h('button', { class: 'btn', onclick: async () => { try { await Google.anmelden(); zu(); res(); } catch (e) { toast('Verbinden fehlgeschlagen'); } } }, 'Neu verbinden');
    zu = fenster([h('h2', null, 'Kurz neu verbinden'), h('p', null, 'Aus Sicherheitsgründen läuft die Verbindung zu Google Drive nach einer Stunde ab.'), h('div', { class: 'fenster-fuss' }, h('button', { class: 'btn zweit', onclick: () => { zu(); rej(new Error('nicht verbunden')); } }, 'Abbrechen'), knopf)]);
  });
}

/* ---------- Eintrag-Formular ---------- */
function formular(eintrag, opt = {}) {
  const E = S.daten.einstellungen;
  const neu = !eintrag;
  const v = opt.vorlage;
  const istAktMonat = S.jahr === jetzt.getFullYear() && S.monat === jetzt.getMonth();
  const startDatum = eintrag ? eintrag.datum : (istAktMonat ? heute() : monatsKey(S.jahr, S.monat) + '-01');
  let typ = eintrag ? eintrag.typ : (v ? v.typ : 'aus');
  let waehrung = eintrag ? eintrag.waehrung : (v ? v.waehrung : 'EUR');
  let beleg = eintrag ? eintrag.beleg || null : null;
  let neueDatei = null; let belegEntfernt = false;
  const serie = eintrag && eintrag.serieId ? S.daten.serien.find(x => x.id === eintrag.serieId) : null;
  const wiederholSel = h('select', null,
    h('option', { value: '0' }, 'Nein, einmalig'),
    h('option', { value: '1' }, 'Monatlich'),
    h('option', { value: '3' }, 'Vierteljährlich'),
    h('option', { value: '12' }, 'Jährlich'));
  const wiederholFeld = serie
    ? h('div', { class: 'feld' }, h('label', null, 'Wiederholung'),
        h('div', { class: 'serie-info' },
          h('span', null, `↻ ${INTERVALLE[serie.intervall]} seit ${serie.start.split('-').reverse().join('.')}` + (serie.ende ? ' · beendet' : '')),
          !serie.ende ? h('button', { type: 'button', class: 'klein-btn', onclick: async () => {
            if (!confirm(`„${serie.beschreibung}“ ab jetzt nicht mehr automatisch eintragen? Bisherige Einträge bleiben.`)) return;
            serie.ende = eintrag.datum; await speichern(); zu(); zeichnen(); toast('Wiederholung beendet');
          } }, 'Wiederholung beenden') : null),
        h('div', { class: 'umrechnung' }, 'Änderungen hier gelten nur für diesen Monat. Betrag für alle künftigen Monate ändern: Einstellungen › Wiederkehrende Buchungen.'))
    : h('div', { class: 'feld' }, h('label', null, 'Wiederholen'), wiederholSel,
        h('div', { class: 'umrechnung' }, 'Wird dann automatisch jeden Monat / jedes Quartal / jedes Jahr eingetragen.'));

  const datumIn = h('input', { type: 'date', value: startDatum, required: true });
  const beschrIn = h('input', { type: 'text', value: eintrag ? eintrag.beschreibung : (v ? v.name : ''), placeholder: 'z. B. Lidl, Strom November …', maxlength: 120 });
  const katSel = h('select');
  const objSel = objektSelect(eintrag ? eintrag.objektId : (v ? v.objektId : S.objekt));
  const betragIn = h('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', value: eintrag ? zahlFmt.format(eintrag.betrag) : (v && v.betrag ? zahlFmt.format(v.betrag) : '') });
  const umrechnung = h('div', { class: 'umrechnung' });
  const typBtns = {}; const wBtns = {};

  const katFuellen = () => {
    const liste = typ === 'ein' ? E.katEin : E.katAus;
    const aktuell = eintrag ? eintrag.kategorie : (v ? v.kategorie : null);
    const opts = [...liste]; if (aktuell && !opts.includes(aktuell) && eintrag && eintrag.typ === typ) opts.push(aktuell);
    katSel.replaceChildren(...opts.map(k => h('option', { value: k, selected: k === aktuell }, k)));
  };
  // Bestehender Eintrag behält seinen Kurs, solange die Währung gleich bleibt
  const kursFuer = () => eintrag && eintrag.waehrung === waehrung && eintrag.kurs ? eintrag.kurs : kursVon(waehrung);
  const umrechnen = () => {
    const b = parseBetrag(betragIn.value);
    const kurs = kursFuer();
    umrechnung.textContent = fremd(waehrung) && b > 0 ? `= ${eur(b / kurs)} (Kurs 1 € = ${kursFmt.format(kurs)} ${waehrung})` : '';
  };
  const setTyp = t => { typ = t; Object.entries(typBtns).forEach(([k, b]) => b.classList.toggle('aktiv', k === t)); katFuellen(); };
  const setW = w => { waehrung = w; Object.entries(wBtns).forEach(([k, b]) => b.classList.toggle('aktiv', k === w)); umrechnen(); };
  typBtns.aus = h('button', { type: 'button', onclick: () => setTyp('aus') }, 'Ausgabe');
  typBtns.ein = h('button', { type: 'button', onclick: () => setTyp('ein') }, 'Einnahme');
  codesMit(waehrung).forEach(k => { wBtns[k] = h('button', { type: 'button', onclick: () => setW(k) }, waehrungKurz(k)); });
  betragIn.addEventListener('input', umrechnen);

  // Beleg
  const dateiIn = h('input', { type: 'file', accept: 'image/*,application/pdf', class: 'versteckt' });
  const belegBox = h('div', { class: 'beleg-box' });
  const belegZeichnen = () => {
    belegBox.replaceChildren();
    if (neueDatei) {
      const vorschau = neueDatei.type.startsWith('image/') ? h('img', { src: URL.createObjectURL(neueDatei), alt: 'Vorschau' }) : h('span', null, '📄');
      belegBox.append(vorschau, h('span', { class: 'name' }, neueDatei.name + ' (wird beim Speichern hochgeladen)'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { neueDatei = null; dateiIn.value = ''; belegZeichnen(); } }, 'Weg'));
    } else if (beleg && !belegEntfernt) {
      belegBox.append(h('span', null, '📎'), h('span', { class: 'name' }, beleg.name),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => belegZeigen(beleg) }, 'Ansehen'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => dateiIn.click() }, 'Ersetzen'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { belegEntfernt = true; belegZeichnen(); } }, 'Entfernen'));
    } else {
      belegBox.append(h('span', { class: 'name' }, 'Kein Beleg. Foto oder PDF anhängen (optional).'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => dateiIn.click() }, '📷 Beleg anhängen'));
    }
  };
  dateiIn.addEventListener('change', () => { if (dateiIn.files[0]) { neueDatei = dateiIn.files[0]; belegZeichnen(); } });

  const speichernBtn = h('button', { class: 'btn', type: 'submit' }, 'Speichern');
  const form = h('form', { class: 'formular', onsubmit: async ev => {
    ev.preventDefault();
    const betrag = parseBetrag(betragIn.value);
    if (!(betrag > 0)) { toast('Bitte einen Betrag eingeben'); betragIn.focus(); return; }
    if (!datumIn.value) { toast('Bitte ein Datum wählen'); return; }
    speichernBtn.disabled = true; speichernBtn.textContent = 'Speichert …';
    try {
      const ziel = eintrag || { id: uid(), erstellt: Date.now() };
      const kurs = kursFuer();
      // Serien-Eintrag auf anderes Datum verschoben: alten Termin nicht neu erzeugen
      if (serie && eintrag.datum !== datumIn.value) (serie.ausgelassen = serie.ausgelassen || []).push(eintrag.datum);
      Object.assign(ziel, { datum: datumIn.value, typ, beschreibung: beschrIn.value.trim(), kategorie: katSel.value, betrag: rund2(betrag), waehrung, kurs });
      if (v) ziel.vorlageId = v.id;
      objektSetzen(ziel, objSel);
      const intervall = Number(wiederholSel.value);
      if (!serie && intervall) {
        const se = { id: uid(), typ, beschreibung: ziel.beschreibung, kategorie: ziel.kategorie, betrag: ziel.betrag, waehrung, intervall, start: ziel.datum, ende: null, ausgelassen: [] };
        objektSetzen(se, objSel);
        S.daten.serien.push(se); ziel.serieId = se.id;
      }
      if ((belegEntfernt || neueDatei) && beleg) { belegWegwerfen(beleg); belegCache.delete(beleg.id); delete ziel.beleg; }
      if (neueDatei) {
        const blob = await bildVerkleinern(neueDatei);
        const endung = blob.type === 'image/jpeg' ? '.jpg' : (neueDatei.name.match(/\.[a-z0-9]+$/i) || [''])[0];
        const name = `${ziel.datum}_${(ziel.beschreibung || ziel.kategorie).replace(/[^\wäöüÄÖÜßčćšžđČĆŠŽĐ -]/g, '').slice(0, 40).trim()}${endung}`;
        ziel.beleg = await S.speicher.belegAblegen(blob, name);
      }
      if (neu) S.daten.eintraege.push(ziel);
      serienAusfuehren();
      await speichern();
      zu(); zeichnen(); toast(neu ? 'Eingetragen' : 'Geändert');
    } catch (err) {
      toast('Fehler: ' + err.message, 5000); speichernBtn.disabled = false; speichernBtn.textContent = 'Speichern';
    }
  } },
    h('div', { class: 'umschalter', style: 'justify-self:start' }, typBtns.aus, typBtns.ein),
    h('div', { class: 'zwei' },
      h('div', { class: 'feld' }, h('label', null, 'Datum'), datumIn),
      h('div', { class: 'feld' }, h('label', null, 'Kategorie'), katSel)),
    objektFeld(objSel),
    h('div', { class: 'feld' }, h('label', null, 'Beschreibung'), beschrIn),
    h('div', { class: 'feld' }, h('label', null, 'Betrag'),
      h('div', { class: 'betrag-feld' + (Object.keys(wBtns).length > 2 ? ' viele' : '') }, betragIn, h('div', { class: 'umschalter' }, Object.values(wBtns))), umrechnung),
    wiederholFeld,
    h('div', { class: 'feld' }, h('label', null, 'Beleg'), belegBox, dateiIn),
    h('div', { class: 'fenster-fuss' },
      !neu ? h('button', { type: 'button', class: 'btn gefahr', onclick: async () => {
        if (!confirm('Diesen Eintrag löschen?' + (beleg ? ' Der Beleg kommt in den Papierkorb.' : ''))) return;
        S.daten.eintraege = S.daten.eintraege.filter(x => x !== eintrag);
        // Gelöschter Serien-Monat soll nicht automatisch wiederkommen
        if (serie) (serie.ausgelassen = serie.ausgelassen || []).push(eintrag.datum);
        if (beleg) belegWegwerfen(beleg);
        await speichern(); zu(); zeichnen(); toast('Gelöscht');
      } }, 'Löschen') : null,
      h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), speichernBtn)));

  setTyp(typ); setW(waehrung); belegZeichnen();
  const zu = fenster([h('h2', null, neu ? (v ? v.name + ' eintragen' : 'Neuer Eintrag') : 'Eintrag ändern'), form]);
  setTimeout(() => (v || eintrag ? betragIn : beschrIn).focus(), 50);
}

/* ---------- Wiederkehrende Buchung ändern ---------- */
function serieFormular(se) {
  const E = S.daten.einstellungen;
  const beschr = h('input', { type: 'text', value: se.beschreibung });
  const kat = h('select', null, (se.typ === 'ein' ? E.katEin : E.katAus).concat((se.typ === 'ein' ? E.katEin : E.katAus).includes(se.kategorie) ? [] : [se.kategorie]).map(k => h('option', { value: k, selected: k === se.kategorie }, k)));
  const betrag = h('input', { type: 'text', inputmode: 'decimal', value: zahlFmt.format(se.betrag) });
  const waehr = waehrungSelect(se.waehrung);
  const intervall = h('select', null, Object.entries(INTERVALLE).map(([k, t]) => h('option', { value: k, selected: Number(k) === se.intervall }, t[0].toUpperCase() + t.slice(1))));
  const objSel = objektSelect(se.objektId);
  const zu = fenster([h('h2', null, 'Wiederkehrende Buchung'),
    h('form', { class: 'formular', onsubmit: async ev => {
      ev.preventDefault();
      const b = parseBetrag(betrag.value); if (!(b > 0)) return toast('Bitte einen Betrag eingeben');
      Object.assign(se, { beschreibung: beschr.value.trim(), kategorie: kat.value, betrag: rund2(b), waehrung: waehr.value, intervall: Number(intervall.value) });
      objektSetzen(se, objSel);
      await speichern(); zu(); zeichnen(); toast('Gilt ab dem nächsten fälligen Termin');
    } },
      h('div', { class: 'feld' }, h('label', null, 'Beschreibung'), beschr),
      h('div', { class: 'feld' }, h('label', null, 'Kategorie'), kat),
      objektFeld(objSel),
      h('div', { class: 'feld' }, h('label', null, 'Betrag'), h('div', { class: 'betrag-feld' }, betrag, waehr)),
      h('div', { class: 'feld' }, h('label', null, 'Wiederholen'), intervall),
      h('p', { class: 'umrechnung' }, 'Gilt für alle künftigen Einträge. Bereits eingetragene Monate bleiben, wie sie sind.'),
      h('div', { class: 'fenster-fuss' }, h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), h('button', { class: 'btn', type: 'submit' }, 'Speichern'))))]);
}

/* ---------- Fixkosten-Vorlage ---------- */
function vorlageFormular(v) {
  const E = S.daten.einstellungen;
  let typ = v ? v.typ : 'aus';
  const name = h('input', { type: 'text', value: v ? v.name : '', placeholder: 'z. B. Strom, Miete, Haupteinnahme' });
  const kat = h('select');
  const betrag = h('input', { type: 'text', inputmode: 'decimal', value: v && v.betrag ? zahlFmt.format(v.betrag) : '', placeholder: 'leer = jeden Monat neu' });
  const waehr = waehrungSelect(v ? v.waehrung : 'RSD');
  const tb = {};
  const setTyp = t => { typ = t; Object.entries(tb).forEach(([k, b]) => b.classList.toggle('aktiv', k === t)); const l = t === 'ein' ? E.katEin : E.katAus; kat.replaceChildren(...l.map(k => h('option', { value: k, selected: v && v.kategorie === k }, k))); };
  tb.aus = h('button', { type: 'button', onclick: () => setTyp('aus') }, 'Ausgabe');
  tb.ein = h('button', { type: 'button', onclick: () => setTyp('ein') }, 'Einnahme');
  setTyp(typ);
  const objSel = objektSelect(v ? v.objektId : null);
  const zu = fenster([h('h2', null, v ? 'Posten ändern' : 'Neuer regelmäßiger Posten'),
    h('form', { class: 'formular', onsubmit: ev => {
      ev.preventDefault();
      if (!name.value.trim()) return toast('Bitte einen Namen eingeben');
      const b = parseBetrag(betrag.value);
      const daten = { typ, name: name.value.trim(), kategorie: kat.value, betrag: b > 0 ? rund2(b) : null, waehrung: waehr.value };
      const ziel = v || { id: uid() };
      Object.assign(ziel, daten); objektSetzen(ziel, objSel);
      if (!v) E.vorlagen.push(ziel);
      speichern(); zu(); zeichnen();
    } },
      h('div', { class: 'umschalter', style: 'justify-self:start' }, tb.aus, tb.ein),
      h('div', { class: 'feld' }, h('label', null, 'Name'), name),
      h('div', { class: 'feld' }, h('label', null, 'Kategorie'), kat),
      objektFeld(objSel),
      h('div', { class: 'feld' }, h('label', null, 'Fester Betrag (optional)'), h('div', { class: 'betrag-feld' }, betrag, waehr)),
      h('div', { class: 'fenster-fuss' }, h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), h('button', { class: 'btn', type: 'submit' }, 'Speichern'))))]);
}

const APP_VERSION = '13 (27.12.2026)';

// Neuigkeiten: neueste oben. Bei jeder sichtbaren Änderung hier einen Eintrag ergänzen.
const NEUIGKEITEN = [
  { datum: '2026-12-27', punkte: [
    'Ab sofort kannst du weitere Währungen selbst anlegen, z. B. Franken oder Dollar: Einstellungen › Währungen & Kurse. Euro und Dinar sind immer dabei.',
    'Einnahmen und Ausgaben für mehrere Objekte trennen, z. B. Wohnung und Haus.',
    'Anlegen unter Einstellungen › Objekte. Danach siehst du in Monat, Jahr und Statistik alle Objekte auf einen Blick.',
    'Wer keine Objekte braucht: Es ändert sich nichts.',
    'Dinar-Beträge stehen jetzt größer und in Kobaltblau unter dem Euro-Betrag.'] },
  { datum: '2026-12-19', punkte: [
    'PDF-Belege werden jetzt auch am Handy angezeigt.',
    'Updates kommen sofort an. Die App-Version steht unten in den Einstellungen.',
    'Neu: „Was ist neu?“ in den Einstellungen.',
    'Die Bereiche in den Einstellungen sind jetzt zum Aufklappen, damit es übersichtlich bleibt.'] },
  { datum: '2026-12-16', punkte: [
    'Neuer Reiter „Unterlagen“: wichtige Dokumente (Versicherungen, Ausweise, Verträge …) mit „gültig bis“.',
    'Neuer Reiter „Garantien“: Geräte mit Rechnung, Garantiekarte und Ablaufdatum.'] },
  { datum: '2026-12-15', punkte: [
    'Wiederkehrende Buchungen: monatlich, vierteljährlich oder jährlich automatisch eintragen.',
    'Start der App: Monat, Jahr, Statistik, Euro + Dinar, Belege als Foto oder PDF.'] },
];
// Nach einem Update einmal kurz zeigen, was neu ist
function neuigkeitHinweis() {
  const n = NEUIGKEITEN[0], schluessel = 'finanzbuch-neu-gesehen';
  const stand = n.datum + '#' + n.punkte.length; // auch bei zwei Updates am selben Tag zeigen
  if (localStorage.getItem(schluessel) === stand) return;
  localStorage.setItem(schluessel, stand);
  toast('Neu: ' + n.punkte[0] + ' Mehr unter Einstellungen › Was ist neu?', 7000);
}

/* ---------- Beleg ansehen ---------- */
async function belegZeigen(b) {
  const inhalt = h('div', { class: 'inhalt' }, h('span', { style: 'color:var(--sand)' }, 'Beleg wird geladen …'));
  const zu = fenster([h('div', { class: 'leiste' }, h('span', null, '📎 ' + b.name),
    h('div', { class: 'reihe' },
      h('button', { class: 'klein-btn', style: 'border-color:var(--sand);color:var(--sand)', onclick: async () => { const blob = belegCache.get(b.id); if (blob) herunterladen(blob, b.name); } }, 'Speichern'),
      h('button', { class: 'klein-btn', style: 'border-color:var(--sand);color:var(--sand)', onclick: () => zu() }, 'Schließen'))), inhalt], 'beleg-ansicht');
  try {
    let blob = belegCache.get(b.id);
    if (!blob) { blob = await S.speicher.belegHolen(b.id); if (!blob) throw new Error('nicht gefunden'); belegCache.set(b.id, blob); }
    const url = URL.createObjectURL(blob);
    const mime = blob.type || b.mime || '';
    inhalt.replaceChildren(mime.startsWith('image/') ? h('img', { src: url, alt: b.name })
      : mime === 'application/pdf' ? h('span', { style: 'color:var(--sand)' }, 'PDF wird angezeigt …')
        : h('button', { class: 'btn', onclick: () => herunterladen(blob, b.name) }, 'Datei herunterladen'));
    if (mime === 'application/pdf') await pdfZeigen(blob, inhalt);
  } catch (e) { inhalt.replaceChildren(h('span', { style: 'color:var(--sand)' }, 'Beleg konnte nicht geladen werden: ' + e.message)); }
}

// PDFs selbst zeichnen (pdf.js), weil Chrome auf Android PDFs im eingebetteten Fenster nicht anzeigt
let pdfjsLaden = null;
function pdfjsHolen() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  if (!pdfjsLaden) pdfjsLaden = new Promise((ok, fehler) => {
    const s = document.createElement('script'); s.src = 'lib/pdf.min.js';
    s.onload = () => { window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'lib/pdf.worker.min.js'; ok(window.pdfjsLib); };
    s.onerror = () => { pdfjsLaden = null; fehler(new Error('PDF-Anzeige konnte nicht geladen werden')); };
    document.head.append(s);
  });
  return pdfjsLaden;
}
async function pdfZeigen(blob, inhalt) {
  const pdfjs = await pdfjsHolen();
  const pdf = await pdfjs.getDocument({ data: new Uint8Array(await blob.arrayBuffer()), isEvalSupported: false }).promise;
  const seiten = h('div', { class: 'pdf-seiten' });
  inhalt.replaceChildren(seiten);
  const breite = Math.max(200, seiten.clientWidth || inhalt.clientWidth - 16);
  const dpr = Math.min(window.devicePixelRatio || 1, 3);
  for (let i = 1; i <= pdf.numPages; i++) {
    const seite = await pdf.getPage(i);
    const v = seite.getViewport({ scale: breite / seite.getViewport({ scale: 1 }).width * dpr });
    const c = h('canvas', { class: 'pdf-seite' });
    c.width = Math.floor(v.width); c.height = Math.floor(v.height);
    seiten.append(c);
    await seite.render({ canvasContext: c.getContext('2d'), viewport: v }).promise;
  }
}

// Fotos vor dem Hochladen verkleinern (spart Platz, bleibt gut lesbar)
async function bildVerkleinern(datei) {
  if (!datei.type.startsWith('image/') || datei.type === 'image/gif') return datei;
  try {
    const bmp = await createImageBitmap(datei);
    const max = 2000; const f = Math.min(1, max / Math.max(bmp.width, bmp.height));
    if (f === 1 && datei.size < 900000) return datei;
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * f); c.height = Math.round(bmp.height * f);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || datei), 'image/jpeg', 0.85));
  } catch { return datei; }
}

/* ================= Garantien ================= */
// Ein Beleg wird nur weggeworfen, wenn ihn kein Eintrag und keine Garantie mehr braucht
function belegWegwerfen(b, ausser) {
  const genutzt = S.daten.eintraege.some(e => e !== ausser && e.beleg && e.beleg.id === b.id)
    || S.daten.garantien.some(g => g !== ausser && (g.belege || []).some(x => x.id === b.id))
    || S.daten.unterlagen.some(u => u !== ausser && (u.belege || []).some(x => x.id === b.id));
  if (!genutzt) { S.speicher.belegLoeschen(b.id).catch(() => {}); belegCache.delete(b.id); }
}
function garantieEnde(g) { return g.bis || datumPlusMonate(g.kaufdatum, g.monate || 24); }
function tageBis(datum) { const [j, m, t] = datum.split('-').map(Number); return Math.round((new Date(j, m - 1, t) - new Date(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate())) / 86400000); }
function garantienBald() { return S.daten ? S.daten.garantien.filter(g => { const t = tageBis(garantieEnde(g)); return t >= 0 && t <= 60; }).length : 0; }
const deDatum = d => d.split('-').reverse().join('.');
function restText(tage) {
  if (tage < 0) return 'abgelaufen';
  if (tage === 0) return 'läuft heute ab';
  if (tage <= 60) return `noch ${tage} Tag${tage === 1 ? '' : 'e'}`;
  const monate = Math.floor(tage / 30.44);
  return monate >= 24 ? `noch ${Math.floor(monate / 12)} Jahre` : `noch ${monate} Monate`;
}

function garantienAnsicht() {
  const st = S.garantieSuche || '';
  const passt = g => !st || [g.name, g.haendler, g.notiz, g.seriennummer].some(x => (x || '').toLowerCase().includes(st.toLowerCase()));
  const liste = S.daten.garantien.filter(passt).map(g => ({ g, ende: garantieEnde(g), tage: tageBis(garantieEnde(g)) }));
  const aktiv = liste.filter(x => x.tage >= 0).sort((a, b) => a.tage - b.tage);
  const abgelaufen = liste.filter(x => x.tage < 0).sort((a, b) => b.ende.localeCompare(a.ende));
  const suche = h('input', { type: 'text', placeholder: 'Suchen: Gerät, Geschäft, Seriennummer …', value: st, style: 'width:100%' });
  suche.addEventListener('input', () => { S.garantieSuche = suche.value; const pos = suche.selectionStart; zeichnen(); const neu = document.querySelector('.garantie-suche input'); neu.focus(); neu.setSelectionRange(pos, pos); });
  const karte = ({ g, ende, tage }) => h('div', { class: 'garantie' + (tage < 0 ? ' vorbei' : tage <= 60 ? ' bald' : ''), role: 'button', tabindex: 0, onclick: () => garantieFormular(g), onkeydown: ev => { if (ev.key === 'Enter') garantieFormular(g); } },
    h('div', { class: 'garantie-kopf' },
      h('div', { class: 'text' }, h('div', { class: 'beschr' }, g.name), h('div', { class: 'kat' }, [g.haendler, 'gekauft ' + deDatum(g.kaufdatum), g.preis ? geld(g.preis, g.waehrung) : null].filter(Boolean).join(' · '))),
      h('div', { class: 'garantie-status' }, h('span', { class: 'pille' }, restText(tage)), h('div', { class: 'kat' }, 'bis ' + deDatum(ende)))),
    (g.belege || []).length ? h('div', { class: 'garantie-belege' }, g.belege.map((b, i) =>
      h('button', { class: 'klein-btn', title: b.name, onclick: ev => { ev.stopPropagation(); belegZeigen(b); } }, '📎 ' + (b.titel || (g.belege.length > 1 ? 'Beleg ' + (i + 1) : 'Beleg ansehen'))))) : h('div', { class: 'kat', style: 'margin-top:6px;color:var(--rot)' }, 'Noch kein Beleg hinterlegt'));
  return h('div', null,
    h('div', { class: 'nav' }, h('h2', null, 'Garantien')),
    h('p', { class: 'hinweis-text' }, 'Rechnungen und Kassenbons für Geräte mit Garantie. Tipp: Kassenbons aus Thermopapier gleich nach dem Kauf fotografieren, sie verblassen.'),
    S.daten.garantien.length > 3 ? h('div', { class: 'garantie-suche' }, suche) : null,
    h('section', { class: 'abschnitt' },
      h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Laufende Garantien'), h('span', { class: 'hinweis' }, aktiv.length ? 'zuerst die, die bald ablaufen' : '')),
      aktiv.length ? h('div', { class: 'garantie-liste' }, aktiv.map(karte)) : h('div', { class: 'leer' }, st ? 'Nichts gefunden.' : 'Noch keine Garantie hinterlegt. Mit + legst du die erste an.')),
    abgelaufen.length ? h('section', { class: 'abschnitt' },
      h('div', { class: 'abschnitt-kopf' }, h('h3', null, 'Abgelaufen'), h('span', { class: 'hinweis' }, 'Belege bleiben gespeichert')),
      h('div', { class: 'garantie-liste' }, abgelaufen.map(karte))) : null);
}

function garantieFormular(g) {
  const E = S.daten.einstellungen;
  const neu = !g;
  let belege = g ? [...(g.belege || [])] : [];
  const neueDateien = []; const entfernt = [];
  const name = h('input', { type: 'text', value: g ? g.name : '', placeholder: 'z. B. Waschmaschine Gorenje, Handy, Kamera …', maxlength: 120 });
  const haendler = h('input', { type: 'text', value: g ? g.haendler || '' : '', placeholder: 'z. B. Gigatron, Tehnomanija, Amazon …', maxlength: 80 });
  const kauf = h('input', { type: 'date', value: g ? g.kaufdatum : heute(), required: true });
  // Ablaufdatum immer sichtbar; Schnellknöpfe rechnen es vom Kaufdatum aus
  const bisIn = h('input', { type: 'date', value: g ? garantieEnde(g) : datumPlusMonate(heute(), 24), required: true });
  const endeText = h('div', { class: 'umrechnung' });
  const endeZeigen = () => { endeText.textContent = bisIn.value ? restText(tageBis(bisIn.value)) : ''; };
  const schnell = h('div', { class: 'schnell' }, [[12, '1 Jahr'], [24, '2 Jahre'], [36, '3 Jahre'], [60, '5 Jahre']].map(([m, t]) =>
    h('button', { type: 'button', class: 'klein-btn', onclick: () => { if (!kauf.value) return toast('Erst das Kaufdatum wählen'); bisIn.value = datumPlusMonate(kauf.value, m); endeZeigen(); } }, t)));
  // Kaufdatum geändert und Garantie war ein glatter Zeitraum: Ablauf mitziehen
  let altKauf = kauf.value;
  kauf.addEventListener('change', () => {
    const m = [12, 24, 36, 60].find(x => altKauf && bisIn.value === datumPlusMonate(altKauf, x));
    if (m && kauf.value) bisIn.value = datumPlusMonate(kauf.value, m);
    altKauf = kauf.value; endeZeigen();
  });
  bisIn.addEventListener('change', endeZeigen);
  const preis = h('input', { type: 'text', inputmode: 'decimal', placeholder: 'optional', value: g && g.preis ? zahlFmt.format(g.preis) : '' });
  const waehr = waehrungSelect(g && g.waehrung ? g.waehrung : 'EUR');
  const serien = h('input', { type: 'text', value: g ? g.seriennummer || '' : '', placeholder: 'optional, steht meist hinten auf dem Gerät', maxlength: 80 });
  const notiz = h('input', { type: 'text', value: g ? g.notiz || '' : '', placeholder: 'optional, z. B. Garantiekarte liegt im Ordner', maxlength: 200 });

  // Als Ausgabe eintragen (nur beim Anlegen)
  const alsAusgabe = h('input', { type: 'checkbox', id: 'als-ausgabe' });
  const ausgabeKat = h('select', null, E.katAus.map(k => h('option', { value: k, selected: k === 'Haushalt' }, k)));
  const ausgabeObj = objektSelect(null);
  const ausgabeBox = neu ? h('div', { class: 'feld' },
    h('label', { class: 'check', for: 'als-ausgabe' }, alsAusgabe, ' Auch als Ausgabe ins Finanzbuch eintragen'),
    h('div', { class: 'versteckt', id: 'ausgabe-kat' }, ausgabeKat, ausgabeObj)) : null;
  alsAusgabe.addEventListener('change', () => ausgabeBox.querySelector('#ausgabe-kat').classList.toggle('versteckt', !alsAusgabe.checked));

  // Belege (mehrere)
  const dateiIn = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'versteckt' });
  const belegListe = h('div', { class: 'beleg-box', style: 'flex-direction:column;align-items:stretch' });
  const belegeZeichnen = () => {
    belegListe.replaceChildren(
      ...belege.map((b, i) => h('div', { class: 'reihe' }, h('span', { class: 'name' }, '📎 Beleg ' + (i + 1)),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => belegZeigen(b) }, 'Ansehen'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { belege = belege.filter(x => x !== b); entfernt.push(b); belegeZeichnen(); } }, 'Entfernen'))),
      ...neueDateien.map(f => h('div', { class: 'reihe' },
        f.type.startsWith('image/') ? h('img', { src: URL.createObjectURL(f), alt: '' }) : h('span', null, '📄'),
        h('span', { class: 'name' }, f.name + ' (wird beim Speichern hochgeladen)'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { neueDateien.splice(neueDateien.indexOf(f), 1); belegeZeichnen(); } }, 'Weg'))),
      h('div', { class: 'reihe' },
        h('span', { class: 'name' }, belege.length + neueDateien.length ? 'Weitere hinzufügen (z. B. Garantiekarte):' : 'Rechnung oder Kassenbon als Foto/PDF. Auch mehrere möglich.'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => dateiIn.click() }, '📷 Beleg hinzufügen')));
  };
  dateiIn.addEventListener('change', () => { neueDateien.push(...dateiIn.files); dateiIn.value = ''; belegeZeichnen(); });

  const speichernBtn = h('button', { class: 'btn', type: 'submit' }, 'Speichern');
  const form = h('form', { class: 'formular', onsubmit: async ev => {
    ev.preventDefault();
    if (!name.value.trim()) { toast('Bitte das Gerät eintragen'); name.focus(); return; }
    if (!kauf.value) { toast('Bitte das Kaufdatum wählen'); return; }
    if (!bisIn.value) { toast('Bitte das Ablaufdatum der Garantie wählen'); return; }
    const p = parseBetrag(preis.value);
    if (neu && alsAusgabe.checked && !(p > 0)) { toast('Für die Ausgabe bitte den Preis eintragen'); preis.focus(); return; }
    speichernBtn.disabled = true; speichernBtn.textContent = 'Speichert …';
    try {
      const ziel = g || { id: uid(), erstellt: Date.now() };
      Object.assign(ziel, { name: name.value.trim(), haendler: haendler.value.trim(), kaufdatum: kauf.value,
        monate: null, bis: bisIn.value,
        preis: p > 0 ? rund2(p) : null, waehrung: waehr.value, seriennummer: serien.value.trim(), notiz: notiz.value.trim() });
      for (const f of neueDateien) {
        const blob = await bildVerkleinern(f);
        const endung = blob.type === 'image/jpeg' ? '.jpg' : (f.name.match(/\.[a-z0-9]+$/i) || [''])[0];
        const dname = `Garantie_${ziel.kaufdatum}_${ziel.name.replace(/[^\wäöüÄÖÜßčćšžđČĆŠŽĐ -]/g, '').slice(0, 40).trim()}_${belege.length + 1}${endung}`;
        belege.push(await S.speicher.belegAblegen(blob, dname));
      }
      ziel.belege = belege;
      if (neu) S.daten.garantien.push(ziel);
      entfernt.forEach(b => belegWegwerfen(b));
      if (neu && alsAusgabe.checked) {
        S.daten.eintraege.push({ id: uid(), erstellt: Date.now(), datum: ziel.kaufdatum, typ: 'aus', beschreibung: ziel.name + (ziel.haendler ? ' (' + ziel.haendler + ')' : ''),
          kategorie: ausgabeKat.value, betrag: ziel.preis, waehrung: ziel.waehrung, kurs: kursVon(ziel.waehrung), beleg: belege[0] || undefined, garantieId: ziel.id, ...(ausgabeObj && ausgabeObj.value ? { objektId: ausgabeObj.value } : {}) });
      }
      await speichern();
      zu(); zeichnen(); toast(neu ? 'Garantie gespeichert' : 'Geändert');
    } catch (err) { toast('Fehler: ' + err.message, 5000); speichernBtn.disabled = false; speichernBtn.textContent = 'Speichern'; }
  } },
    h('div', { class: 'feld' }, h('label', null, 'Gerät / Produkt'), name),
    h('div', { class: 'zwei' },
      h('div', { class: 'feld' }, h('label', null, 'Gekauft am'), kauf),
      h('div', { class: 'feld' }, h('label', null, 'Gekauft bei'), haendler)),
    h('div', { class: 'feld' }, h('label', null, 'Garantie bis'),
      h('div', { class: 'betrag-feld' }, bisIn, endeText), schnell),
    h('div', { class: 'feld' }, h('label', null, 'Belege'), belegListe, dateiIn),
    h('div', { class: 'feld' }, h('label', null, 'Preis'), h('div', { class: 'betrag-feld' }, preis, waehr)),
    ausgabeBox,
    h('div', { class: 'feld' }, h('label', null, 'Seriennummer'), serien),
    h('div', { class: 'feld' }, h('label', null, 'Notiz'), notiz),
    h('div', { class: 'fenster-fuss' },
      !neu ? h('button', { type: 'button', class: 'btn gefahr', onclick: async () => {
        if (!confirm(`Garantie „${g.name}“ löschen?` + ((g.belege || []).length ? ' Die Belege kommen in den Drive-Papierkorb (außer sie hängen noch an einer Ausgabe).' : ''))) return;
        S.daten.garantien = S.daten.garantien.filter(x => x !== g);
        (g.belege || []).forEach(b => belegWegwerfen(b, g));
        await speichern(); zu(); zeichnen(); toast('Gelöscht');
      } }, 'Löschen') : null,
      h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), speichernBtn)));
  endeZeigen(); belegeZeichnen();
  const zu = fenster([h('h2', null, neu ? 'Neue Garantie' : g.name), form]);
  if (neu) setTimeout(() => name.focus(), 50);
}

/* ================= Wichtige Unterlagen ================= */
function unterlagenBald() { return S.daten ? S.daten.unterlagen.filter(u => u.gueltigBis && (t => t >= 0 && t <= 90)(tageBis(u.gueltigBis))).length : 0; }

function unterlagenAnsicht() {
  const E = S.daten.einstellungen;
  const st = (S.unterlagenSuche || '').toLowerCase();
  const passt = u => !st || [u.titel, u.kategorie, u.nummer, u.notiz, u.firma].some(x => (x || '').toLowerCase().includes(st));
  const liste = S.daten.unterlagen.filter(passt);
  const suche = h('input', { type: 'text', placeholder: 'Suchen: Titel, Nummer, Firma …', value: S.unterlagenSuche || '', style: 'width:100%' });
  suche.addEventListener('input', () => { S.unterlagenSuche = suche.value; const pos = suche.selectionStart; zeichnen(); const neu = document.querySelector('.garantie-suche input'); neu.focus(); neu.setSelectionRange(pos, pos); });
  const karte = u => {
    const tage = u.gueltigBis ? tageBis(u.gueltigBis) : null;
    const klasse = tage === null ? '' : tage < 0 ? ' bald' : tage <= 90 ? ' bald' : '';
    return h('div', { class: 'garantie' + klasse, role: 'button', tabindex: 0, onclick: () => unterlageFormular(u), onkeydown: ev => { if (ev.key === 'Enter') unterlageFormular(u); } },
      h('div', { class: 'garantie-kopf' },
        h('div', { class: 'text' }, h('div', { class: 'beschr' }, u.titel), h('div', { class: 'kat' }, [u.firma, u.nummer ? 'Nr. ' + u.nummer : null].filter(Boolean).join(' · '))),
        u.gueltigBis ? h('div', { class: 'garantie-status' }, h('span', { class: 'pille' }, tage < 0 ? 'abgelaufen' : restText(tage)), h('div', { class: 'kat' }, 'gültig bis ' + deDatum(u.gueltigBis))) : null),
      u.notiz ? h('div', { class: 'kat', style: 'margin-top:4px' }, u.notiz) : null,
      (u.belege || []).length ? h('div', { class: 'garantie-belege' }, u.belege.map((b, i) =>
        h('button', { class: 'klein-btn', title: b.name, onclick: ev => { ev.stopPropagation(); belegZeigen(b); } }, '📎 ' + (u.belege.length > 1 ? 'Seite ' + (i + 1) : 'Ansehen'))))
        : h('div', { class: 'kat', style: 'margin-top:6px;color:var(--rot)' }, 'Noch kein Scan hinterlegt'));
  };
  const kats = [...E.katUnterlagen, ...new Set(liste.map(u => u.kategorie).filter(k => !E.katUnterlagen.includes(k)))];
  const gruppen = kats.map(k => [k, liste.filter(u => u.kategorie === k).sort((a, b) => a.titel.localeCompare(b.titel, 'de'))]).filter(([, l]) => l.length);
  return h('div', null,
    h('div', { class: 'nav' }, h('h2', null, 'Wichtige Unterlagen')),
    h('p', { class: 'hinweis-text' }, 'Kopien von Policen, Ausweisen, Urkunden und Verträgen. Für den Notfall, wenn das Original weg ist.'),
    S.daten.unterlagen.length > 5 ? h('div', { class: 'garantie-suche' }, suche) : null,
    gruppen.length ? gruppen.map(([k, l]) => h('section', { class: 'abschnitt' },
      h('div', { class: 'abschnitt-kopf' }, h('h3', null, k), h('span', { class: 'hinweis' }, String(l.length))),
      h('div', { class: 'garantie-liste' }, l.map(karte))))
      : h('section', { class: 'abschnitt' }, h('div', { class: 'leer' }, st ? 'Nichts gefunden.' : 'Noch keine Unterlagen. Mit + legst du die erste an, z. B. deine Krankenversicherung oder den Reisepass.')));
}

function unterlageFormular(u) {
  const E = S.daten.einstellungen;
  const neu = !u;
  let belege = u ? [...(u.belege || [])] : [];
  const neueDateien = []; const entfernt = [];
  const titel = h('input', { type: 'text', value: u ? u.titel : '', placeholder: 'z. B. Reisepass, Hausratversicherung, Stammbuch …', maxlength: 120 });
  const kat = h('select', null, [...E.katUnterlagen, ...(u && !E.katUnterlagen.includes(u.kategorie) ? [u.kategorie] : [])].map(k => h('option', { value: k, selected: u ? k === u.kategorie : k === 'Versicherungen' }, k)));
  const firma = h('input', { type: 'text', value: u ? u.firma || '' : '', placeholder: 'optional, z. B. Allianz, Stadt …, Bank …', maxlength: 80 });
  const nummer = h('input', { type: 'text', value: u ? u.nummer || '' : '', placeholder: 'optional: Policen-, Ausweis- oder Vertragsnummer', maxlength: 80 });
  const bis = h('input', { type: 'date', value: u ? u.gueltigBis || '' : '' });
  const notiz = h('input', { type: 'text', value: u ? u.notiz || '' : '', placeholder: 'optional, z. B. Original liegt im blauen Ordner', maxlength: 200 });

  const dateiIn = h('input', { type: 'file', accept: 'image/*,application/pdf', multiple: true, class: 'versteckt' });
  const belegListe = h('div', { class: 'beleg-box', style: 'flex-direction:column;align-items:stretch' });
  const belegeZeichnen = () => {
    belegListe.replaceChildren(
      ...belege.map((b, i) => h('div', { class: 'reihe' }, h('span', { class: 'name' }, '📎 Seite ' + (i + 1)),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => belegZeigen(b) }, 'Ansehen'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { belege = belege.filter(x => x !== b); entfernt.push(b); belegeZeichnen(); } }, 'Entfernen'))),
      ...neueDateien.map(f => h('div', { class: 'reihe' },
        f.type.startsWith('image/') ? h('img', { src: URL.createObjectURL(f), alt: '' }) : h('span', null, '📄'),
        h('span', { class: 'name' }, f.name + ' (wird beim Speichern hochgeladen)'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => { neueDateien.splice(neueDateien.indexOf(f), 1); belegeZeichnen(); } }, 'Weg'))),
      h('div', { class: 'reihe' },
        h('span', { class: 'name' }, belege.length + neueDateien.length ? 'Weitere Seite hinzufügen (z. B. Rückseite):' : 'Foto oder PDF. Mehrere Seiten möglich (Vorder- und Rückseite).'),
        h('button', { type: 'button', class: 'klein-btn', onclick: () => dateiIn.click() }, '📷 Scan hinzufügen')));
  };
  dateiIn.addEventListener('change', () => { neueDateien.push(...dateiIn.files); dateiIn.value = ''; belegeZeichnen(); });

  const speichernBtn = h('button', { class: 'btn', type: 'submit' }, 'Speichern');
  const form = h('form', { class: 'formular', onsubmit: async ev => {
    ev.preventDefault();
    if (!titel.value.trim()) { toast('Bitte einen Titel eintragen'); titel.focus(); return; }
    speichernBtn.disabled = true; speichernBtn.textContent = 'Speichert …';
    try {
      const ziel = u || { id: uid(), erstellt: Date.now() };
      Object.assign(ziel, { titel: titel.value.trim(), kategorie: kat.value, firma: firma.value.trim(), nummer: nummer.value.trim(), gueltigBis: bis.value || null, notiz: notiz.value.trim() });
      for (const f of neueDateien) {
        const blob = await bildVerkleinern(f);
        const endung = blob.type === 'image/jpeg' ? '.jpg' : (f.name.match(/\.[a-z0-9]+$/i) || [''])[0];
        const dname = `Unterlage_${ziel.titel.replace(/[^\wäöüÄÖÜßčćšžđČĆŠŽĐ -]/g, '').slice(0, 40).trim()}_${belege.length + 1}${endung}`;
        belege.push(await S.speicher.belegAblegen(blob, dname));
      }
      ziel.belege = belege;
      if (neu) S.daten.unterlagen.push(ziel);
      entfernt.forEach(b => belegWegwerfen(b));
      await speichern();
      zu(); zeichnen(); toast(neu ? 'Gespeichert' : 'Geändert');
    } catch (err) { toast('Fehler: ' + err.message, 5000); speichernBtn.disabled = false; speichernBtn.textContent = 'Speichern'; }
  } },
    h('div', { class: 'feld' }, h('label', null, 'Titel'), titel),
    h('div', { class: 'feld' }, h('label', null, 'Kategorie'), kat),
    h('div', { class: 'feld' }, h('label', null, 'Scans'), belegListe, dateiIn),
    h('div', { class: 'zwei' },
      h('div', { class: 'feld' }, h('label', null, 'Firma / Behörde'), firma),
      h('div', { class: 'feld' }, h('label', null, 'Gültig bis'), bis)),
    h('div', { class: 'feld' }, h('label', null, 'Nummer'), nummer),
    h('div', { class: 'feld' }, h('label', null, 'Notiz'), notiz),
    h('p', { class: 'umrechnung' }, '„Gültig bis“ z. B. beim Pass: 90 Tage vorher wird er orange markiert.'),
    h('div', { class: 'fenster-fuss' },
      !neu ? h('button', { type: 'button', class: 'btn gefahr', onclick: async () => {
        if (!confirm(`„${u.titel}“ löschen?` + ((u.belege || []).length ? ' Die Scans kommen in den Drive-Papierkorb.' : ''))) return;
        S.daten.unterlagen = S.daten.unterlagen.filter(x => x !== u);
        (u.belege || []).forEach(b => belegWegwerfen(b, u));
        await speichern(); zu(); zeichnen(); toast('Gelöscht');
      } }, 'Löschen') : null,
      h('div', { class: 'rechts' }, h('button', { type: 'button', class: 'btn zweit', onclick: () => zu() }, 'Abbrechen'), speichernBtn)));
  belegeZeichnen();
  const zu = fenster([h('h2', null, neu ? 'Neue Unterlage' : u.titel), form]);
  if (neu) setTimeout(() => titel.focus(), 50);
}

/* ================= Los geht's ================= */
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
startBild();
