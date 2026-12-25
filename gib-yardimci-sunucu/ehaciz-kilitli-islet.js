'use strict'

const { randomUUID } = require('node:crypto')
const { ehacizIslet } = require('./ehaciz-islet')

async function ehacizKilitliIslet({ surucu, kimlik, clientId, supabase, durduruldu = () => false }) {
  const adlar = ['baslat', 'kimlikOku', 'internetVergiDairesiAc', 'turAc', 'listeOku', 'detayOku', 'kapat']
  if (!Number.isSafeInteger(clientId) || clientId <= 0 || !supabase || typeof supabase.rpc !== 'function' || !surucu || adlar.some(ad => typeof surucu[ad] !== 'function') || typeof durduruldu !== 'function') throw new Error('Güvenli GİB sorgusu hazır değil.')
  if (durduruldu()) throw new Error('e-Haciz sorgusu durduruldu.')
  const kilitId = randomUUID()
  let alindi
  try { alindi = await supabase.rpc('gib_oturum_kilidi_al', { p_client_id: clientId, p_kilit_id: kilitId }) } catch { throw new Error('GİB oturum kilidi doğrulanamadı; yeni sorgu başlatılmadı.') }
  if (alindi?.error || typeof alindi?.data !== 'boolean') throw new Error('GİB oturum kilidi doğrulanamadı; yeni sorgu başlatılmadı.')
  if (!alindi.data) throw new Error('Bu müşteri için başka bir GİB oturumu devam ediyor veya önceki oturumun kapanması doğrulanmadı.')
  let baslatildi = false
  let kapandi = false
  const korunanSurucu = Object.fromEntries(adlar.map(ad => [ad, async (...args) => {
    if (ad === 'baslat') baslatildi = true
    const sonuc = await surucu[ad](...args)
    if (ad === 'kapat') kapandi = true
    return sonuc
  }]))
  let sonuc
  let hata
  let hataVar = false
  try { sonuc = await ehacizIslet({ surucu: korunanSurucu, kimlik, clientId, supabase, durduruldu }) } catch (error) { hataVar = true; hata = error }
  if (baslatildi && !kapandi) throw new Error('GİB oturumu güvenli biçimde kapatılamadı; müşteri kilidi korundu.')
  let birakildi
  try { birakildi = await supabase.rpc('gib_oturum_kilidi_birak', { p_client_id: clientId, p_kilit_id: kilitId }) } catch { throw new Error('GİB oturum kilidi güvenli biçimde kaldırılamadı.') }
  if (birakildi?.error || birakildi?.data !== true) throw new Error('GİB oturum kilidi güvenli biçimde kaldırılamadı.')
  if (hataVar) throw hata
  return sonuc
}

module.exports = { ehacizKilitliIslet }
