// --- 1. SERVICE WORKER REGISTRIEREN ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.error('SW Fehler', err));
  });
}

// --- 2. INDEXEDDB INITIALISIEREN (V3) ---
let db;
const dbRequest = indexedDB.open("myDocDatabase", 3);

dbRequest.onupgradeneeded = (e) => {
  db = e.target.result;
  ["appointments", "documents", "doctors"].forEach(name => {
    if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
  });
};

dbRequest.onsuccess = (e) => {
  db = e.target.result;
  if (localStorage.getItem('myDoc_security_enabled') === 'true') {
    lockAppVisuals(); autoTriggerAuth();
  } else { loadAllData(); }
};

function loadAllData() { renderTimeline(); renderDocuments(); renderDoctors(); }

// --- 3. BIOMETRIE-SCHUTZ (MIT SCHLOSS-ICON OBEN RECHTS) ---
let isUnlocked = false;

function updateHeaderLockIcon(unlocked) {
  const btn = document.getElementById('header-lock-btn');
  const closedSvg = document.getElementById('lock-closed');
  const openSvg = document.getElementById('lock-open');
  if (!btn || !closedSvg || !openSvg) return;

  if (unlocked) {
    btn.classList.remove('state-locked');
    btn.classList.add('state-unlocked');
    closedSvg.classList.add('hidden');
    openSvg.classList.remove('hidden');
  } else {
    btn.classList.remove('state-unlocked');
    btn.classList.add('state-locked');
    openSvg.classList.add('hidden');
    closedSvg.classList.remove('hidden');
  }
}

function lockAppVisuals() {
  isUnlocked = false;
  updateHeaderLockIcon(false);
}

function unlockAppVisuals() {
  isUnlocked = true;
  localStorage.setItem('myDoc_security_enabled', 'true');
  updateHeaderLockIcon(true);
  loadAllData();
}

async function autoTriggerAuth() {
  // Wenn bereits entsperrt, per Klick wieder sperren
  if (isUnlocked) {
    lockAppVisuals();
    return;
  }

  if (!window.PublicKeyCredential) {
    unlockAppVisuals();
    return;
  }

  try {
    const challenge = new Uint8Array(32);
    window.crypto.getRandomValues(challenge);

    const credential = await navigator.credentials.create({
      publicKey: {
        challenge,
        rp: { name: "myDoc App" },
        user: {
          id: new Uint8Array([1, 2, 3, 4]),
          name: "user@mydoc",
          displayName: "myDoc Nutzer"
        },
        pubKeyCredParams: [
          { type: "public-key", alg: -7 },
          { type: "public-key", alg: -257 }
        ],
        authenticatorSelection: {
          authenticatorAttachment: "platform",
          userVerification: "required"
        },
        timeout: 60000
      }
    });

    if (credential) {
      unlockAppVisuals();
    }
  } catch (err) {
    console.error("Biometrie fehlgeschlagen:", err);
  }
}

// Verbindet das Schloss oben rechts direkt mit FaceID / TouchID
document.addEventListener('DOMContentLoaded', () => {
  const lockBtn = document.getElementById('header-lock-btn');
  if (lockBtn) {
    lockBtn.onclick = autoTriggerAuth;
  }
});
// --- 4. REITER / TABS ---
let currentTab = 'medikamente';
function switchTab(tab) {
  currentTab = tab;
  document.getElementById('tab-medikamente').classList.toggle('active', tab === 'medikamente');
  document.getElementById('tab-impfpass').classList.toggle('active', tab === 'impfpass');
  document.getElementById('medikamente-only-fields').style.display = (tab === 'medikamente') ? 'block' : 'none';
  document.getElementById('storage-title').innerText = tab === 'medikamente' ? 'Gespeicherte Medikamente' : 'Gespeicherter Impfpass';
  renderDocuments();
}

function updateFileLabel() {
  const fi = document.getElementById('doc-file');
  document.getElementById('file-chosen').innerText = fi.files.length > 0 ? fi.files[0].name : "Keine Datei ausgewählt";
}
if ('Notification' in window) Notification.requestPermission();

// --- 5. DOKUMENTE SPEICHERN & RENDERN ---
function saveDocument() {
  const file = document.getElementById('doc-file').files[0];
  if (currentTab === 'impfpass' && !file) return alert("Bitte Foto/PDF des Impfpasses wählen!");
  if (currentTab === 'medikamente' && !file && !document.getElementById('med-name').value) return alert("Name eingeben oder Bild wählen!");

  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => executeSave(e.target.result, file.type, file.name);
    reader.readAsDataURL(file);
  } else { executeSave(null, null, null); }
}

function executeSave(fileData, fileType, fileName) {
  const title = document.getElementById('med-name').value || (currentTab === 'impfpass' ? 'Impfschutznachweis' : 'Unbenannt');
  if (!confirm(`"${title}" speichern?`)) return;

  const newDoc = {
    category: currentTab, title, fileData, fileType, fileName,
    notes: currentTab === 'medikamente' ? document.getElementById('med-notes').value : '',
    time: currentTab === 'medikamente' ? document.getElementById('med-time').value : '',
    amount: currentTab === 'medikamente' ? document.getElementById('med-amount').value : '',
    dateAdded: new Date().toLocaleDateString('de-DE')
  };

  const tx = db.transaction(["documents"], "readwrite");
  tx.objectStore("documents").add(newDoc);
  tx.oncomplete = () => {
    ['doc-file', 'med-name', 'med-notes', 'med-time', 'med-amount'].forEach(id => { if(document.getElementById(id)) document.getElementById(id).value = ''; });
    document.getElementById('file-chosen').innerText = 'Keine Datei ausgewählt';
    renderDocuments(); planLocalNotifications();
  };
}

function renderDocuments() {
  const container = document.getElementById('document-list'); if (!container || !db) return; container.innerHTML = "";
  db.transaction(["documents"], "readonly").objectStore("documents").getAll().onsuccess = (e) => {
    const docs = e.target.result.filter(d => d.category === currentTab);
    if (docs.length === 0) { container.innerHTML = `<p style="text-align:center;padding:20px;">Keine Einträge.</p>`; return; }

    docs.forEach(doc => {
      const card = document.createElement('div'); card.className = 'doc-card';
      let mediaHTML = doc.fileData ? (doc.fileType.includes('image') ? `<img src="${doc.fileData}" style="max-width:100%;margin-top:10px;">` : `<div class="pdf-placeholder" onclick="openPDF('${doc.fileData}')">📄 PDF öffnen</div>`) : '';
      let remHTML = (doc.category === 'medikamente' && doc.time) ? `<div class="med-reminder-badge">⏰ ${doc.time} Uhr • ${doc.amount || 1} Stk.</div>` : '';

      card.innerHTML = `<div class="doc-card-header"><div><h3>${doc.title}</h3><small>${doc.dateAdded}</small>${remHTML}</div><button class="btn-delete" onclick="deleteDocument(${doc.id}, '${doc.title}')">✕</button></div>${doc.notes ? `<p>${doc.notes}</p>` : ''}${mediaHTML}`;
      container.appendChild(card);
    });
  };
}
function deleteDocument(id, title) { if (confirm(`"${title}" löschen?`)) db.transaction(["documents"], "readwrite").objectStore("documents").delete(id).onsuccess = () => { renderDocuments(); planLocalNotifications(); }; }
function openPDF(base64) { const w = window.open(); if (w) w.document.write(`<iframe src="${base64}" width="100%" height="100%" style="border:0;"></iframe>`); }
// --- 6. TIMELINE & TERMINE ---
function isSameQuarterAndYear(dateStr) {
  if (!dateStr) return false;
  const d = new Date(dateStr), t = new Date();
  return d.getFullYear() === t.getFullYear() && Math.floor(d.getMonth() / 3) === Math.floor(t.getMonth() / 3);
}

function confirmAndSaveEvent() {
  const praxis = document.getElementById('event-praxis').value, date = document.getElementById('event-date').value;
  if (!praxis || !date) return alert("Praxis und Datum eingeben!");
  if (!confirm(`Termin bei "${praxis}" am ${new Date(date).toLocaleDateString('de-DE')} speichern?`)) return;

  const newApp = { praxis, date, time: document.getElementById('event-time').value || "00:00", notes: document.getElementById('event-notes').value, lastCardRead: null, timestamp: new Date(`${date}T${document.getElementById('event-time').value || "00:00"}`).getTime() };
  db.transaction(["appointments"], "readwrite").objectStore("appointments").add(newApp).onsuccess = () => {
    ['event-praxis', 'event-date', 'event-time', 'event-notes'].forEach(id => document.getElementById(id).value = '');
    renderTimeline();
  };
}

function renderTimeline() {
  const container = document.getElementById('timeline-list'); if (!container || !db) return; container.innerHTML = "";
  db.transaction(["appointments"], "readonly").objectStore("appointments").getAll().onsuccess = (e) => {
    let apps = e.target.result.sort((a,b) => a.timestamp - b.timestamp);
    const today = new Date(new Date().toISOString().split('T')[0]).getTime();
    let linePlaced = false;

    if (apps.length === 0) { container.innerHTML = `<p style="text-align:center;padding:20px;">Keine Termine.</p>`; return; }
    apps.forEach(app => {
      const isPast = app.timestamp < today;
      if (!isPast && !linePlaced) { container.appendChild(createTodayLine()); linePlaced = true; }

      const item = document.createElement('div'); item.className = 'timeline-card';
      let cardBtn = isSameQuarterAndYear(app.date) ? (app.lastCardRead ? `<small style="color:green;">🪪 Karte eingelesen</small>` : `<button class="glass-button" style="padding:2px 6px;font-size:11px;" onclick="updateCardStatus(${app.id})">🪪 Karte eingelesen?</button>`) : '';

      item.innerHTML = `<div style="display:flex;justify-content:space-between;"><div><strong>${app.praxis}</strong><br><small>📅 ${new Date(app.date).toLocaleDateString('de-DE')} - ${app.time}</small>${cardBtn}</div><div style="display:flex;gap:5px;"><button onclick="openCalendar('${app.date}','${app.time}','${app.praxis}')">🗓️ ICS</button><button style="color:red;" onclick="deleteApp(${app.id})">✕</button></div></div>`;
      container.appendChild(item);
    });
  };
}
function createTodayLine() { const d = document.createElement('div'); d.className = 'today-line'; d.innerHTML = '<span>Heute</span>'; return d; }
function updateCardStatus(id) { db.transaction(["appointments"], "readwrite").objectStore("appointments").get(id).onsuccess = (e) => { const d = e.target.result; d.lastCardRead = new Date().toISOString().split('T')[0]; db.transaction(["appointments"], "readwrite").objectStore("appointments").put(d).onsuccess = () => renderTimeline(); }; }
function deleteApp(id) { if (confirm("Termin löschen?")) db.transaction(["appointments"], "readwrite").objectStore("appointments").delete(id).onsuccess = () => renderTimeline(); }

// --- 7. CONTACT & CALENDAR EXPORT ---
function openCalendar(dateStr, timeStr, praxis) {
  const d = dateStr.replace(/-/g, ''), t = timeStr.replace(/:/g, '') + '00';
  const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([`BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:Arzt: ${praxis}\nDTSTART:${d}T${t}\nDURATION:PT1H\nEND:VEVENT\nEND:VCALENDAR`], {type:'text/calendar'}));
  link.setAttribute('download', `termin.ics`); link.click();
}

// --- 8. ARZTPRAXEN VERWALTUNG ---
const btnSavePraxis = document.getElementById('btn-save-praxis');
if (btnSavePraxis) {
  btnSavePraxis.addEventListener('click', () => {
    const name = document.getElementById('praxis-name').value; if (!name) return alert("Name fehlt!");
    db.transaction(["doctors"], "readwrite").objectStore("doctors").add({ name, fach: document.getElementById('praxis-fach').value || 'Allgemein', tel: document.getElementById('praxis-tel').value }).onsuccess = () => {
      ['praxis-name', 'praxis-fach', 'praxis-tel'].forEach(id => document.getElementById(id).value = '');
      renderDoctors();
    };
  });
}

function renderDoctors() {
  const container = document.getElementById('praxis-list'); if (!container || !db) return; container.innerHTML = "";
  db.transaction(["doctors"], "readonly").objectStore("doctors").getAll().onsuccess = (e) => {
    e.target.result.forEach(doc => {
      const card = document.createElement('div'); card.className = 'praxis-card';
      card.innerHTML = `<div><h3>${doc.name}</h3><small>📂 ${doc.fach} ${doc.tel ? `• 📞 ${doc.tel}` : ''}</small></div><button style="color:red;" onclick="deleteDoc(${doc.id})">✕</button>`;
      container.appendChild(card);
    });
  };
}
function deleteDoc(id) { if (confirm("Praxis löschen?")) db.transaction(["doctors"], "readwrite").objectStore("doctors").delete(id).onsuccess = () => renderDoctors(); }

// --- 9. WECKER-SYNCHRONISATION FÜR SERVICE WORKER ---
function planLocalNotifications() {
  if (!('serviceWorker' in navigator) || Notification.permission !== 'granted') return;
  db.transaction(["documents"], "readonly").objectStore("documents").getAll().onsuccess = (e) => {
    const meds = e.target.result.filter(d => d.category === 'medikamente' && d.time);
    navigator.serviceWorker.ready.then(reg => {
      if (reg.active) reg.active.postMessage({ type: 'SYNC_REMINDERS', meds: meds.map(m => ({ title: m.title, time: m.time, amount: m.amount })) });
    });
  };
}
