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

// --- 3. ECHTER PASSKEY-SCHUTZ (ROTES SCHLOSS -> GRÜNES SCHLOSS) ---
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
// --- 4. REITER / TABS ---
let currentTab = 'medikamente';
function switchTab(tab) {
  currentTab = tab;
  document.getElementById('tab-medikamente').classList.toggle('active', tab === 'medikamente');
  document.getElementById('tab-impfpass').classList.toggle('active', tab === 'impfpass');
  document.getElementById('medikamente-only-fields').style.display = (tab === 'medikamente') ? 'flex' : 'none';
  document.getElementById('storage-title').innerText = tab === 'medikamente' ? 'Medikamente' : 'Impfpass';
  renderDocuments();
}

function updateFileLabel() {
  const fi = document.getElementById('doc-file');
  document.getElementById('file-chosen').innerText = fi.files.length > 0 ? fi.files[0].name : "Keine Datei ausgewählt";
}

// --- 5. DOKUMENTE SPEICHERN & RENDERN ---
function saveDocument() {
  const file = document.getElementById('doc-file').files[0];
  if (currentTab === 'impfpass' && !file) return alert("Bitte Foto/PDF des Impfpasses wählen!");
  if (currentTab === 'medikamente' && !file && !document.getElementById('med-name').value) return alert("Name eingeben oder Bild wählen!");

  if (file) {
    const reader = new FileReader();
    reader.onload = (e) => executeSave(e.target.result, file.type, file.name);
    reader.readAsDataURL(file);
  } else {
    executeSave(null, null, null);
  }
}

function executeSave(fileData, fileType, fileName) {
  const title = document.getElementById('med-name').value || (currentTab === 'impfpass' ? 'Impfschutznachweis' : 'Unbenannt');

  const newDoc = {
    category: currentTab,
    title,
    fileData,
    fileType,
    fileName,
    notes: currentTab === 'medikamente' ? document.getElementById('med-notes').value : '',
    time: currentTab === 'medikamente' ? document.getElementById('med-time').value : '',
    amount: currentTab === 'medikamente' ? document.getElementById('med-amount').value : '',
    dateAdded: new Date().toLocaleDateString('de-DE')
  };

  const tx = db.transaction(["documents"], "readwrite");
  tx.objectStore("documents").add(newDoc);
  tx.oncomplete = () => {
    ['doc-file', 'med-name', 'med-notes', 'med-time', 'med-amount'].forEach(id => {
      if (document.getElementById(id)) document.getElementById(id).value = '';
    });
    document.getElementById('file-chosen').innerText = 'Keine Datei ausgewählt';
    renderDocuments();
  };
}

function renderDocuments() {
  const container = document.getElementById('document-list');
  if (!container || !db) return;
  container.innerHTML = "";

  db.transaction(["documents"], "readonly").objectStore("documents").getAll().onsuccess = (e) => {
    const docs = e.target.result.filter(d => d.category === currentTab);
    if (docs.length === 0) {
      container.innerHTML = `<p class="status-text text-center" style="padding:14px 0;">Keine Einträge vorhanden. Tippe rechts auf +.</p>`;
      return;
    }

    docs.forEach(doc => {
      const card = document.createElement('div');
      card.className = 'doc-card';
      let mediaHTML = doc.fileData
        ? (doc.fileType.includes('image')
            ? `<img src="${doc.fileData}">`
            : `<div class="pdf-placeholder" onclick="openPDF('${doc.fileData}')">PDF öffnen</div>`)
        : '';
      let remHTML = (doc.category === 'medikamente' && doc.time)
        ? `<div class="fach-pill" style="margin-top:4px; display:inline-block;">${doc.time} Uhr • ${doc.amount || 1} Stk.</div>`
        : '';

      card.innerHTML = `
        <div class="doc-card-header">
          <div>
            <h3>${doc.title}</h3>
            <small style="opacity:0.65;">${doc.dateAdded}</small><br>
            ${remHTML}
          </div>
          <button class="btn-delete" onclick="deleteDocument(${doc.id}, '${doc.title.replace(/'/g, "\\'")}')">✕</button>
        </div>
        ${doc.notes ? `<p style="margin-top:8px; font-size:14px; opacity:0.85;">${doc.notes}</p>` : ''}
        ${mediaHTML}
      `;
      container.appendChild(card);
    });
  };
}

function deleteDocument(id, title) {
  if (confirm(`"${title}" löschen?`)) {
    db.transaction(["documents"], "readwrite").objectStore("documents").delete(id).onsuccess = () => renderDocuments();
  }
}

function openPDF(base64) {
  const w = window.open();
  if (w) w.document.write(`<iframe src="${base64}" width="100%" height="100%" style="border:0;"></iframe>`);
}

// --- 6. TIMELINE & TERMINE ---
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
  if (confirm("Termin löschen?")) {
    db.transaction(["appointments"], "readwrite").objectStore("appointments").delete(id).onsuccess = () => renderTimeline();
  }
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

      const item = document.createElement('div');
      item.className = 'timeline-item';
      const dateFormatted = new Date(app.date).toLocaleDateString('de-DE');

      item.innerHTML = `
        <div class="timeline-content-wrapper" style="width:100%;">
          <div>
            <h3>${app.praxis}</h3>
            <div style="font-size:13px; opacity:0.75; margin-top:2px;">${dateFormatted} • ${app.time} Uhr</div>
            ${app.notes ? `<div style="font-size:13px; margin-top:4px;">${app.notes}</div>` : ''}
          </div>
          <button class="btn-timeline-delete" onclick="deleteAppointment(${app.id})">✕</button>
        </div>
      `;
      container.appendChild(item);
    });
  };
}
