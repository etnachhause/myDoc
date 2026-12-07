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
    if (!db.objectStoreNames.contains(name)) {
      db.createObjectStore(name, { keyPath: "id", autoIncrement: true });
    }
  });
};

dbRequest.onsuccess = (e) => {
  db = e.target.result;
  if (localStorage.getItem('myDoc_passkey_id')) {
    lockAppVisuals();
  } else {
    loadAllData();
  }
};

function loadAllData() {
  if (typeof renderTimeline === 'function') renderTimeline();
  if (typeof renderDocuments === 'function') renderDocuments();
}

// --- 3. PASSKEY-SCHUTZ (SCHLOSS DIREKT RECHTS NEBEN myDoc) ---
let isUnlocked = false;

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
}

function unlockAppVisuals() {
  isUnlocked = true;
  updateLockIcon(true);
  loadAllData();
}

async function handlePasskeyTap() {
  if (isUnlocked) {
    lockAppVisuals();
    return;
  }

  if (!window.PublicKeyCredential) {
    alert("Passkeys werden von diesem Browser nicht unterstützt.");
    return;
  }

  const challenge = new Uint8Array(32);
  window.crypto.getRandomValues(challenge);
  const savedCredId = localStorage.getItem('myDoc_passkey_id');

  try {
    if (!savedCredId) {
      const credential = await navigator.credentials.create({
        publicKey: {
          challenge,
          rp: { name: "myDoc" },
          user: {
            id: new Uint8Array([1, 2, 3, 4]),
            name: "mydoc-user",
            displayName: "myDoc"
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
        localStorage.setItem('myDoc_passkey_id', bufferToBase64(credential.rawId));
        unlockAppVisuals();
      }
    } else {
      const assertion = await navigator.credentials.get({
        publicKey: {
          challenge,
          allowCredentials: [{
            id: base64ToBuffer(savedCredId),
            type: "public-key"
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
    console.warn("Passkey-Vorgang:", err);
  }
}

document.addEventListener('DOMContentLoaded', () => {
  const lockBtn = document.getElementById('header-lock-btn');
  if (lockBtn) {
    lockBtn.addEventListener('click', handlePasskeyTap);
  }
});
// --- 4. DATEI-LABEL HELFER ---
function updateFileLabel(inputId, labelId) {
  const fi = document.getElementById(inputId);
  const lbl = document.getElementById(labelId);
  if (fi && lbl) {
    lbl.innerText = fi.files.length > 0 ? fi.files[0].name : "Keine Datei ausgewählt";
  }
}

// --- 5. MEDIKAMENTE & IMPFPASS SPEICHERN UND RENDERN (MIT SWIPE-TO-DELETE) ---
function saveCategoryDoc(category) {
  const isMed = category === 'medikamente';
  const fileInput = document.getElementById(isMed ? 'med-file' : 'impf-file');
  const nameInput = document.getElementById(isMed ? 'med-name' : 'impf-name');
  const file = fileInput ? fileInput.files[0] : null;

  if (!isMed && !file && !nameInput.value.trim()) {
    return alert("Bitte Foto/PDF wählen oder Bezeichnung eingeben!");
  }
  if (isMed && !file && !nameInput.value.trim()) {
    return alert("Bitte Name eingeben oder Foto wählen!");
  }

  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => executeCategorySave(category, e.target.result, file.type, file.name);
    reader.readAsDataURL(file);
  } else {
    executeCategorySave(category, null, null, null);
  }
}

function executeCategorySave(category, fileData, fileType, fileName) {
  const isMed = category === 'medikamente';
  const nameInput = document.getElementById(isMed ? 'med-name' : 'impf-name');
  const title = nameInput.value.trim() || (isMed ? 'Medikament' : 'Impfnachweis');

  const newDoc = {
    category,
    title,
    fileData,
    fileType,
    fileName,
    notes: isMed ? document.getElementById('med-notes').value.trim() : '',
    time: isMed ? document.getElementById('med-time').value : '',
    amount: isMed ? document.getElementById('med-amount').value : '',
    dateAdded: new Date().toLocaleDateString('de-DE')
  };

  const tx = db.transaction(["documents"], "readwrite");
  tx.objectStore("documents").add(newDoc);
  tx.oncomplete = () => {
    if (isMed) {
      ['med-file', 'med-name', 'med-notes', 'med-time', 'med-amount'].forEach(id => {
        if (document.getElementById(id)) document.getElementById(id).value = '';
      });
      document.getElementById('med-file-chosen').innerText = 'Keine Datei ausgewählt';
      toggleForm('form-meds');
    } else {
      ['impf-file', 'impf-name'].forEach(id => {
        if (document.getElementById(id)) document.getElementById(id).value = '';
      });
      document.getElementById('impf-file-chosen').innerText = 'Keine Datei ausgewählt';
      toggleForm('form-impfpass');
    }
    renderDocuments();
  };
}

function renderDocuments() {
  if (!db) return;
  db.transaction(["documents"], "readonly").objectStore("documents").getAll().onsuccess = (e) => {
    const allDocs = e.target.result;
    renderDocListToContainer(allDocs.filter(d => d.category === 'medikamente'), 'medikamente-list', 'medikamente');
    renderDocListToContainer(allDocs.filter(d => d.category === 'impfpass'), 'impfpass-list', 'impfpass');
  };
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

    let mediaHTML = '';
    if (doc.fileData) {
      mediaHTML = doc.fileType && doc.fileType.includes('image')
        ? `<img src="${doc.fileData}" class="doc-thumb">`
        : `<button type="button" class="liquid-btn" style="margin-top:8px; padding:10px;" onclick="openPDF('${doc.fileData}')">PDF öffnen</button>`;
    }

    const remHTML = (category === 'medikamente' && doc.time)
      ? `<div class="fach-pill" style="margin-top:6px; display:inline-block;">${doc.time} Uhr • ${doc.amount || 1} Stk.</div>`
      : '';

    wrapper.innerHTML = `
      <div class="swipe-delete-action" onclick="deleteDocument(${doc.id})">Löschen</div>
      <div class="swipe-content doc-card">
        <div>
          <h3>${doc.title}</h3>
          <small style="opacity:0.65;">${doc.dateAdded}</small><br>
          ${remHTML}
          ${doc.notes ? `<p style="margin-top:8px; font-size:14px; opacity:0.85;">${doc.notes}</p>` : ''}
          ${mediaHTML}
        </div>
      </div>
    `;

    container.appendChild(wrapper);
    if (typeof attachSwipeGesture === 'function') {
      attachSwipeGesture(wrapper.querySelector('.swipe-content'));
    }
  });
}

function deleteDocument(id) {
  db.transaction(["documents"], "readwrite").objectStore("documents").delete(id).onsuccess = () => renderDocuments();
}

function openPDF(base64) {
  const w = window.open();
  if (w) w.document.write(`<iframe src="${base64}" width="100%" height="100%" style="border:0;"></iframe>`);
}

// --- 6. TERMINE: NUR DATUM & ARZT IN DER LISTE, POPUP BEIM DRAUFKLICKEN, SWIPE ZUM LÖSCHEN ---
function confirmAndSaveEvent() {
  const praxis = document.getElementById('event-praxis').value.trim();
  const date = document.getElementById('event-date').value;
  if (!praxis || !date) return alert("Bitte Praxis und Datum eingeben!");

  const timeVal = document.getElementById('event-time').value || "00:00";
  const newApp = {
    praxis,
    date,
    time: timeVal,
    notes: document.getElementById('event-notes').value.trim(),
    timestamp: new Date(`${date}T${timeVal}`).getTime()
  };

  db.transaction(["appointments"], "readwrite").objectStore("appointments").add(newApp).onsuccess = () => {
    ['event-praxis', 'event-date', 'event-time', 'event-notes'].forEach(id => document.getElementById(id).value = '');
    renderTimeline();
  };
}

function deleteAppointment(id) {
  db.transaction(["appointments"], "readwrite").objectStore("appointments").delete(id).onsuccess = () => renderTimeline();
}

function renderTimeline() {
  const container = document.getElementById('timeline-list');
  if (!container || !db) return;
  container.innerHTML = "";

  db.transaction(["appointments"], "readonly").objectStore("appointments").getAll().onsuccess = (e) => {
    const apps = e.target.result.sort((a, b) => a.timestamp - b.timestamp);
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

      const dateFormatted = new Date(app.date).toLocaleDateString('de-DE');
      const wrapper = document.createElement('div');
      wrapper.className = 'swipe-item-wrapper';

      wrapper.innerHTML = `
        <div class="swipe-delete-action" onclick="deleteAppointment(${app.id})">Löschen</div>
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
          <div class="modal-info-row"><strong>Datum:</strong> ${dateFormatted}</div>
          <div class="modal-info-row"><strong>Uhrzeit:</strong> ${app.time} Uhr</div>
          <div class="modal-info-row"><strong>Vorbereitung / Notiz:</strong> ${app.notes || 'Keine Notizen hinterlegt'}</div>
        `;
        openDetailModal(app.praxis, html);
      });

      container.appendChild(wrapper);
      if (typeof attachSwipeGesture === 'function') {
        attachSwipeGesture(cardEl);
      }
    });
  };
}
