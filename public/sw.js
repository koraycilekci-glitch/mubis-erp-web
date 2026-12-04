// MUBiS ERP — PWA Service Worker (TOMBSTONE / kendini kaldiran surum)
// 2.8.391: Uygulama artik service worker KULLANMIYOR.
//
// NEDEN: Eski surum statik dosyalari "cache-first" sunuyordu ve her acilista
// yeniden kaydediliyordu. Yeni yayin yapildiginda tarayici ESKI JS parcalarini
// onbellekten servis etmeye devam ediyor, kullanici eski hata mesajlarini
// goruyordu (or. kaldirilmis "WhatsApp gonderim izni yok").
//
// Bu dosya yalnizca eski kurulumlari temizlemek icin sunucuda durur:
// yuklendiginde TUM cache'leri siler ve kendi kaydini kaldirir.
// Yeni bir fetch handler YOK — boylece hicbir istegi araya girmez.

self.addEventListener('install', () => {
  self.skipWaiting()
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const keys = await caches.keys()
        await Promise.all(keys.map((k) => caches.delete(k)))
      } catch { /* yoksay */ }
      try {
        await self.registration.unregister()
      } catch { /* yoksay */ }
    })()
  )
})

// Fetch'e KARISMA: respondWith yok, istekler dogrudan aga gider.
