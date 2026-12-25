// 2.8.484: Var olmayan /assets/* istegi icin SPA fallback'in index.html'i 200
// ile dondurmesi, tarayicinin bu HTML'i "/assets/* immutable" basligiyla yillar
// boyu onbelleklemesine ve "Failed to fetch dynamically imported module"
// hatasinin kalici olmasina yol aciyordu. Bu yakalayici once gercek statik
// dosyayi dener (env.ASSETS); dosya yoksa SPA fallback'e dusmeden 404 +
// no-store doner.
export async function onRequest(context) {
  const { request, env } = context
  try {
    if (env?.ASSETS?.fetch) {
      const yanit = await env.ASSETS.fetch(request)
      const tip = (yanit?.headers?.get('content-type') || '').toLowerCase()
      // Yalnizca gercek dosyalari gecir; SPA fallback'in dondurdugu index.html'i gecirme
      if (yanit && yanit.status === 200 && !tip.includes('text/html')) return yanit
    }
  } catch { /* asagida 404 */ }
  return new Response('// bulunamadi\n', {
    status: 404,
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  })
}
