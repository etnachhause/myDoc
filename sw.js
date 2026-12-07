<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN" "http://www.w3.org/TR/html4/strict.dtd">
<html>
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8">
  <meta http-equiv="Content-Style-Type" content="text/css">
  <title></title>
  <meta name="Generator" content="Cocoa HTML Writer">
  <meta name="CocoaVersion" content="2775.1">
  <style type="text/css">
    p.p1 {margin: 0.0px 0.0px 0.0px 0.0px; font: 14.0px Menlo; -webkit-text-stroke: #000000}
    span.s1 {font-kerning: none}
  </style>
</head>
<body>
<p class="p1"><span class="s1">const CACHE_NAME = 'mydoc-cache-v3'; const ASSETS = [ './', './index.html', './style.css','./app.js', './manifest.json' ]; // 1. Installieren: Dateien in den Offline-Cache ladenself.addEventListener('install', event =&gt; { event.waitUntil( caches.open(CACHE_NAME).then(cache =&gt; { return cache.addAll(ASSETS); }).then(() =&gt; self.skipWaiting()) ); }); // 2. Aktivieren: Alte Cache-Versionen aufräumenself.addEventListener('activate', event =&gt; { event.waitUntil( caches.keys().then(keys =&gt; {return Promise.all( keys.map(key =&gt; { if (key !== CACHE_NAME) { return caches.delete(key); } }) ); }).then(() =&gt; self.clients.claim()) ); }); // 3. Strategie: Cache-First (Schnelles Laden ohne Internet) self.addEventListener('fetch', event =&gt; { event.respondWith( caches.match(event.request).then(cachedResponse =&gt; { return cachedResponse || fetch(event.request); }) ); }); // 4. Hintergrund-Uhr für die lokalen Medikamenten-Erinnerungen let activeMeds = []; self.addEventListener('message', event =&gt; { if (event.data &amp;&amp; event.data.type === 'SYNC_REMINDERS') { activeMeds = event.data.meds; } }); // Prüft jede Minute die Uhrzeit im Hintergrund des iPhones setInterval(() =&gt; { if (activeMeds.length === 0) return; const now = new Date(); const currentTime = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`; activeMeds.forEach(med =&gt; { if (med.time === currentTime) { self.registration.showNotification('💊 myDoc Einnahme-Erinnerung', { body: `Zeit für dein Medikament: ${med.title}\nDosis: ${med.amount} Stk.`, tag: `med-${med.title}-${med.time}`, // Verhindert doppelte Pushs in derselben Minute requireInteraction: true }); } }); }, 60000);</span></p>
</body>
</html>
