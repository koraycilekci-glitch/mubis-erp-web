import { supabase } from '../lib/supabase'

async function dogrulamaIstek(isId, islem, { kod, signal } = {}) {
  if (typeof isId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(isId)) throw new Error('Doğrulama işlemi geçersiz.')
  const { data, error } = await supabase.auth.getSession()
  if (error || !data?.session?.access_token) throw new Error('Oturum doğrulanamadı. Yeniden giriş yapın.')
  const cevap = await fetch('/api/ehaciz-dogrulama', {
    method: 'POST', cache: 'no-store', signal,
    headers: { Authorization: `Bearer ${data.session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isId, islem, ...(islem === 'yanit' ? { kod } : {}) })
  })
  if (!cevap.ok) throw new Error(cevap.status === 503 ? 'Doğrulama hizmetine ulaşılamadı. İşlemi yeniden başlatın.' : 'Doğrulama süresi dolmuş veya yetkiniz değişmiş olabilir.')
  if (islem !== 'gorsel') {
    if (cevap.status !== 204) throw new Error('Doğrulama yanıtı doğrulanamadı.')
    return
  }
  const sonTarih = Number(cevap.headers.get('x-dogrulama-son-tarih'))
  if (cevap.status !== 200 || cevap.headers.get('content-type') !== 'image/png' || !Number.isSafeInteger(sonTarih) || sonTarih <= Date.now() || sonTarih > Date.now() + 300000) throw new Error('Doğrulama görseli doğrulanamadı.')
  const gorsel = await cevap.blob()
  if (gorsel.type !== 'image/png' || gorsel.size < 8 || gorsel.size > 300000) throw new Error('Doğrulama görseli doğrulanamadı.')
  return { gorsel, sonTarih }
}

export const ehacizDogrulamaGorseli = (isId, signal) => dogrulamaIstek(isId, 'gorsel', { signal })
export const ehacizDogrulamaYanitla = (isId, kod, signal) => {
  if (typeof kod !== 'string' || !/^[A-Za-z0-9]{1,32}$/.test(kod)) throw new Error('Görseldeki kodu girin.')
  return dogrulamaIstek(isId, 'yanit', { kod, signal })
}
export const ehacizDogrulamaIptal = (isId, signal) => dogrulamaIstek(isId, 'iptal', { signal })
