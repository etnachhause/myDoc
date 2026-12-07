// --- 1. SERVICE WORKER REGISTRIEREN ---
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('sw.js').catch(err => console.error('SW Fehler', err));
  });
}

// --- 2. APP-START & DATEN LADEN ---
let isUnlocked = false;

window.addEventListener('DOMContentLoaded', () => {
  const lockBtn = document.getElementById('header-lock-btn');
  if (lockBtn) {
    lockBtn.addEventListener('click', handleBiometricTap);
  }

  // Wenn Biometrie schon eingerichtet ist -> gesperrt starten, sonst Daten direkt anzeigen
  if (localStorage.getItem('myDoc_bio_id')) {
    lockAppVisuals();
  } else {
    isUnlocked = true;
    loadAllData();
  }
});

function loadAllData() {
  if (typeof renderTimeline === 'function') renderTimeline();
  if (typeof renderDocuments === 'function') renderDocuments();
  if (typeof renderModernPraxen === 'function') renderModernPraxen();
}

// --- 3. FACEID / TOUCHID SCHUTZ (ROTES SCHLOSS -> GRÜNES SCHLOSS) ---
function bufferToBase64(buffer) {
  return btoa(String.fromCharCode(...new Uint8Array(buffer)));
}

function base64ToBuffer(base64) {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes.buffer;
}

function updateLockIcon(unlocked) {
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
  updateLockIcon(false);
  const mainEl = document.querySelector('main');
  if (mainEl) mainEl.style.visibility = 'hidden';
}

function unlockAppVisuals() {
  isUnlocked = true;
  updateLockIcon(true);
  const mainEl = document.querySelector('main');
  if (mainEl) mainEl.style.visibility = 'visible';
  loadAllData();
}

async function handleBiometricTap() {
  // Wenn bereits entsperrt -> per Tipp wieder sperren
  if (isUnlocked && localStorage.getItem('myDoc_bio_id')) {
    lockAppVisuals();
    return;
  }

  if (!window.PublicKeyCredential) {
    unlockAppVisuals();
    return;
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);
  const savedBioId = localStorage.getItem('myDoc_bio_id');

  try {
    if (!savedBioId) {
      // Lokale Geräte-Biometrie (FaceID / TouchID) ohne iCloud-Passkey-Dialog einrichten
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: {
            name: "myDoc",
            id: window.location.hostname
          },
          user: {
            id: new Uint8Array([1, 2, 3, 4]),
            name: "local-device-user",
            displayName: "myDoc"
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 },
            { type: "public-key", alg: -257 }
          ],
          authenticatorSelection: {
            authenticatorAttachment: "platform",
            residentKey: "discouraged",
            requireResidentKey: false,
            userVerification: "required"
          },
          timeout: 60000
        }
      });

      if (credential) {
        localStorage.setItem('myDoc_bio_id', bufferToBase64(credential.rawId));
        unlockAppVisuals();
      }
    } else {
      // Mit FaceID / Fingerabdruck entsperren
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          rpId: window.location.hostname,
          allowCredentials: [{
            id: base64ToBuffer(savedBioId),
            type: "public-key",
            transports: ["internal"]
          }],
          userVerification: "required",
          timeout: 60000
        }
      });

      if (assertion) {
        unlockAppVisuals();
      }
    }
  } catch (err) {
    console.warn("Biometrie-Abbruch oder Fehler:", err);
  }
}

// --- 4. DATEI-LABEL & BILDKOMPRIMIERUNG ---
function updateFileLabel(inputId, labelId) {
  const fi = document.getElementById(inputId);
  const lbl = document.getElementById(labelId);
  if (fi && lbl) {
    lbl.innerText = fi.files.length > 0 ? fi.files[0].name : "Keine Datei ausgewählt";
  }
}

function compressImageIfNeeded(file, callback) {
  if (!file.type.includes('image')) {
    const reader = new FileReader();
    reader.onload = (e) => callback(e.target.result, file.type, file.name);
    reader.readAsDataURL(file);
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    const img = new Image();
    img.onload = () => {
      const maxDim = 1000;
      let w = img.width;
      let h = img.height;
      if (w > maxDim || h > maxDim) {
        if (w > h) {
          h = Math.round((h * maxDim) / w);
          w = maxDim;
        } else {
          w = Math.round((w * maxDim) / h);
          h = maxDim;
        }
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const compressedDataUrl = canvas.toDataURL('image/jpeg', 0.75);
      callback(compressedDataUrl, 'image/jpeg', file.name);
    };
    img.src = e.target.result;
  };
  reader.readAsDataURL(file);
}

// --- 5. MEDIKAMENTE & IMPFPASS (ZUVERLÄSSIG IM LOCALSTORAGE) ---
let editingDocId = null;

function getDocsStorage() {
  return JSON.parse(localStorage.getItem('mydoc_documents') || '[]');
}

function saveDocsStorage(list) {
  try {
    localStorage.setItem('mydoc_documents', JSON.stringify(list));
  } catch (e) {
    alert("Speicher voll – bitte ein kleineres Bild wählen oder alte Einträge löschen.");
  }
}

function saveCategoryDoc(category) {
  const isMed = category === 'medikamente';
  const fileInput = document.getElementById(isMed ? 'med-file' : 'impf-file');
  const nameInput = document.getElementById(isMed ? 'med-name' : 'impf-name');
  const file = fileInput ? fileInput.files[0] : null;

  if (!editingDocId && !file && !nameInput.value.trim()) {
    return alert("Bitte Name eingeben oder Foto/PDF wählen!");
  }

  if (file) {
    compressImageIfNeeded(file, (fileData, fileType, fileName) => {
      executeCategorySave(category, fileData, fileType, fileName);
    });
  } else {
    executeCategorySave(category, null, null, null);
  }
}

function executeCategorySave(category, fileData, fileType, fileName) {
  const isMed = category === 'medikamente';
  const nameInput = document.getElementById(isMed ? 'med-name' : 'impf-name');
  const title = nameInput.value.trim() || (isMed ? 'Medikament' : 'Impfnachweis');
  const list = getDocsStorage();

  if (editingDocId) {
    const idx = list.findIndex(d => String(d.id) === String(editingDocId));
    if (idx > -1) {
      const existing = list[idx];
      list[idx] = {
        ...existing,
        category,
        title,
        fileData: fileData || existing.fileData || null,
        fileType: fileType || existing.fileType || null,
        fileName: fileName || existing.fileName || null,
        notes: isMed ? document.getElementById('med-notes').value.trim() : '',
        time: isMed ? document.getElementById('med-time').value : '',
        amount: isMed ? document.getElementById('med-amount').value : ''
      };
    }
  } else {
    list.push({
      id: Date.now().toString(),
      category,
      title,
      fileData,
      fileType,
      fileName,
      notes: isMed ? document.getElementById('med-notes').value.trim() : '',
      time: isMed ? document.getElementById('med-time').value : '',
      amount: isMed ? document.getElementById('med-amount').value : '',
      dateAdded: new Date().toLocaleDateString('de-DE')
    });
  }

  saveDocsStorage(list);
  editingDocId = null;

  if (isMed) {
    ['med-file', 'med-name', 'med-notes', 'med-time', 'med-amount'].forEach(id => {
      if (document.getElementById(id)) document.getElementById(id).value = '';
    });
    document.getElementById('med-file-chosen').innerText = 'Keine Datei ausgewählt';
    document.getElementById('form-meds').classList.add('hidden');
  } else {
    ['impf-file', 'impf-name'].forEach(id => {
      if (document.getElementById(id)) document.getElementById(id).value = '';
    });
    document.getElementById('impf-file-chosen').innerText = 'Keine Datei ausgewählt';
    document.getElementById('form-impfpass').classList.add('hidden');
  }

  renderDocuments();
}

function editDocumentById(id) {
  const doc = getDocsStorage().find(d => String(d.id) === String(id));
  if (!doc) return;
  editingDocId = doc.id;

  if (doc.category === 'medikamente') {
    document.getElementById('med-name').value = doc.title || '';
    document.getElementById('med-time').value = doc.time || '';
    document.getElementById('med-amount').value = doc.amount || '';
    document.getElementById('med-notes').value = doc.notes || '';
    document.getElementById('form-meds').classList.remove('hidden');
  } else {
    document.getElementById('impf-name').value = doc.title || '';
    document.getElementById('form-impfpass').classList.remove('hidden');
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderDocuments() {
  const allDocs = getDocsStorage();
  renderDocListToContainer(allDocs.filter(d => d.category === 'medikamente'), 'medikamente-list', 'medikamente');
  renderDocListToContainer(allDocs.filter(d => d.category === 'impfpass'), 'impfpass-list', 'impfpass');
}

function renderDocListToContainer(docs, containerId, category) {
  const container = document.getElementById(containerId);
  if (!container) return;
  container.innerHTML = "";

  if (docs.length === 0) {
    container.innerHTML = `<p class="status-text text-center" style="padding:14px 0;">Keine Einträge vorhanden. Tippe rechts auf +.</p>`;
    return;
  }

  docs.forEach(doc => {
    const wrapper = document.createElement('div');
    wrapper.className = 'swipe-item-wrapper';

    const timeBadge = (category === 'medikamente' && doc.time)
      ? `<span class="fach-pill">${doc.time} Uhr</span>`
      : '';

    wrapper.innerHTML = `
      <div class="swipe-actions-bg">
        <button type="button" class="swipe-btn-edit" onclick="editDocumentById('${doc.id}')">Bearbeiten</button>
        <button type="button" class="swipe-btn-delete" onclick="deleteDocument('${doc.id}')">Löschen</button>
      </div>
      <div class="swipe-content compact-list-card">
        <div class="compact-card-left">
          <h3>${doc.title}</h3>
          ${timeBadge}
        </div>
        <div class="compact-card-right">
          <span class="chevron-icon">›</span>
        </div>
      </div>
    `;

    const cardEl = wrapper.querySelector('.swipe-content');
    cardEl.addEventListener('click', () => {
      if (cardEl.dataset.swiped === 'true') return;
      openDocDetailPopup(doc);
    });

    container.appendChild(wrapper);
    if (typeof attachSwipeGesture === 'function') {
      attachSwipeGesture(cardEl);
    }
  });
}

function openDocDetailPopup(doc) {
  let mediaHTML = '';
  if (doc.fileData) {
    mediaHTML = (doc.fileType && doc.fileType.includes('image'))
      ? `<img src="${doc.fileData}" class="doc-thumb" style="margin-top:12px;">`
      : `<button type="button" class="liquid-btn primary" style="margin-top:12px;" onclick="openPDF('${doc.fileData}')">PDF Dokument öffnen</button>`;
  }

  const isMed = doc.category === 'medikamente';
  const html = `
    <div class="ios-detail-group">
      <div class="ios-detail-row"><span>Hinzugefügt am</span><strong>${doc.dateAdded}</strong></div>
      ${isMed && doc.time ? `<div class="ios-detail-row"><span>Einnahmezeit</span><strong>${doc.time} Uhr</strong></div>` : ''}
      ${isMed && doc.amount ? `<div class="ios-detail-row"><span>Menge / Dosis</span><strong>${doc.amount}</strong></div>` : ''}
      ${doc.notes ? `<div class="ios-detail-note"><span>Notizen</span><p>${doc.notes}</p></div>` : ''}
    </div>
    ${mediaHTML}
  `;
  openDetailModal(doc.title, html);
}

function deleteDocument(id) {
  const updated = getDocsStorage().filter(d => String(d.id) !== String(id));
  saveDocsStorage(updated);
  renderDocuments();
}

function openPDF(base64) {
  const w = window.open();
  if (w) w.document.write(`<iframe src="${base64}" width="100%" height="100%" style="border:0;"></iframe>`);
}
// --- 6. TERMINE (DAUERHAFT IM LOCALSTORAGE, KOMPAKTE LISTE, POPUP & BEARBEITEN) ---
let editingEventId = null;

function getEventsStorage() {
  return JSON.parse(localStorage.getItem('mydoc_appointments') || '[]');
}

function saveEventsStorage(list) {
  localStorage.setItem('mydoc_appointments', JSON.stringify(list));
}

function confirmAndSaveEvent() {
  const praxis = document.getElementById('event-praxis').value.trim();
  const date = document.getElementById('event-date').value;
  if (!praxis || !date) return alert("Bitte Praxis und Datum eingeben!");

  const timeVal = document.getElementById('event-time').value || "00:00";
  const notesVal = document.getElementById('event-notes').value.trim();
  const timestamp = new Date(`${date}T${timeVal}`).getTime();
  const list = getEventsStorage();

  if (editingEventId) {
    const idx = list.findIndex(a => String(a.id) === String(editingEventId));
    if (idx > -1) {
      list[idx] = { id: editingEventId, praxis, date, time: timeVal, notes: notesVal, timestamp };
    }
  } else {
    list.push({
      id: Date.now().toString(),
      praxis,
      date,
      time: timeVal,
      notes: notesVal,
      timestamp
    });
  }

  saveEventsStorage(list);
  editingEventId = null;
  ['event-praxis', 'event-date', 'event-time', 'event-notes'].forEach(id => {
    if (document.getElementById(id)) document.getElementById(id).value = '';
  });
  renderTimeline();
}

function editAppointmentById(id) {
  const app = getEventsStorage().find(a => String(a.id) === String(id));
  if (!app) return;
  editingEventId = app.id;
  document.getElementById('event-praxis').value = app.praxis || '';
  document.getElementById('event-date').value = app.date || '';
  document.getElementById('event-time').value = app.time || '';
  document.getElementById('event-notes').value = app.notes || '';
  document.getElementById('form-termine').classList.remove('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function deleteAppointment(id) {
  const updated = getEventsStorage().filter(a => String(a.id) !== String(id));
  saveEventsStorage(updated);
  renderTimeline();
}

function renderTimeline() {
  const container = document.getElementById('timeline-list');
  if (!container) return;
  container.innerHTML = "";

  const apps = getEventsStorage().sort((a, b) => a.timestamp - b.timestamp);
  if (apps.length === 0) {
    container.innerHTML = `<p class="status-text text-center" style="padding:14px 0;">Keine Termine eingetragen. Tippe rechts auf +.</p>`;
    return;
  }

  const todayStart = new Date(new Date().toISOString().split('T')[0]).getTime();
  let linePlaced = false;

  apps.forEach(app => {
    if (app.timestamp >= todayStart && !linePlaced) {
      const line = document.createElement('div');
      line.className = 'today-line';
      line.innerHTML = '<span>Heute</span>';
      container.appendChild(line);
      linePlaced = true;
    }

    const parts = (app.date || '').split('-');
    const dateFormatted = parts.length === 3 ? `${parts[2]}.${parts[1]}.${parts[0]}` : app.date;

    const wrapper = document.createElement('div');
    wrapper.className = 'swipe-item-wrapper';

    wrapper.innerHTML = `
      <div class="swipe-actions-bg">
        <button type="button" class="swipe-btn-edit" onclick="editAppointmentById('${app.id}')">Bearbeiten</button>
        <button type="button" class="swipe-btn-delete" onclick="deleteAppointment('${app.id}')">Löschen</button>
      </div>
      <div class="swipe-content compact-list-card">
        <div class="compact-card-left">
          <span class="fach-pill">${dateFormatted}</span>
          <h3>${app.praxis}</h3>
        </div>
        <div class="compact-card-right">
          <span class="chevron-icon">›</span>
        </div>
      </div>
    `;

    const cardEl = wrapper.querySelector('.swipe-content');
    cardEl.addEventListener('click', () => {
      if (cardEl.dataset.swiped === 'true') return;
      const html = `
        <div class="ios-detail-group">
          <div class="ios-detail-row"><span>Datum</span><strong>${dateFormatted}</strong></div>
          <div class="ios-detail-row"><span>Uhrzeit</span><strong>${app.time} Uhr</strong></div>
          ${app.notes ? `<div class="ios-detail-note"><span>Vorbereitung / Notiz</span><p>${app.notes}</p></div>` : ''}
        </div>
      `;
      openDetailModal(app.praxis, html);
    });

    container.appendChild(wrapper);
    if (typeof attachSwipeGesture === 'function') {
      attachSwipeGesture(cardEl);
    }
  });
}

// Initiales Laden sicherstellen
renderDocuments();
renderTimeline();
