export const SGK_VARSAYILAN_ID = 'sgk'

const guvenliId = deger => String(deger || '').trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60)

export function sgkTuruMu(tur) {
  return tur === SGK_VARSAYILAN_ID || String(tur || '').startsWith('sgk_')
}

export function sgkIsyerleriniGetir(client = {}) {
  const luca = client.lucaBilgileri || {}
  const kayitli = Array.isArray(client.sgkHesaplar) ? client.sgkHesaplar : luca.sgkHesaplar
  const hesaplar = Array.isArray(kayitli) && kayitli.length ? kayitli : [{
    kullanici: client.sgkUser || client.sgkUsername || '',
    isyeriKodu: client.sgkIsyeriKodu || client.sgkWorkplaceCode || '',
    sistemSifresi: client.sgkSistemSifre || client.sgkSystemPassword || '',
    isyeriSifresi: client.sgkIsyeriSifre || client.sgkWorkplacePassword || '',
  }]
  const kullanilanIdler = new Set()
  return hesaplar.map((hesap, indeks) => {
    const kod = String(hesap.isyeriKodu || hesap.isyeri || '').trim()
    const kayitId = guvenliId(hesap.id || hesap.beyanId || kod || indeks + 1)
    let id = indeks === 0 ? SGK_VARSAYILAN_ID : (String(hesap.id || '').startsWith('sgk_') ? guvenliId(hesap.id) : `sgk_${kayitId}`)
    while (kullanilanIdler.has(id)) id = `${id}_${indeks + 1}`
    kullanilanIdler.add(id)
    return {
      ...hesap,
      id,
      isyeriKodu: kod,
      kisaAd: String(hesap.kisaAd || hesap.kisa_ad || (indeks === 0 ? 'Merkez' : kod ? `İşyeri ${kod}` : `İşyeri ${indeks + 1}`)).trim().slice(0, 40),
    }
  })
}

export function sgkBeyanTipleri(client = {}, kayitliIsyerleri) {
  const tumIsyerleri = Array.isArray(kayitliIsyerleri) ? kayitliIsyerleri : sgkIsyerleriniGetir(client)
  const isyerleri = tumIsyerleri.filter(isyeri => !isyeri.listeyeDahilEtme)
  return isyerleri.map(isyeri => ({
    id: isyeri.id,
    label: isyerleri.length > 1 ? `SGK · ${isyeri.kisaAd}` : 'SGK',
    icon: '🏥',
    color: 'orange',
    kisaAd: isyeri.kisaAd,
  }))
}

export function sgkBeyanHesabiGetir(client = {}, tur = SGK_VARSAYILAN_ID) {
  return sgkIsyerleriniGetir(client).find(isyeri => isyeri.id === tur) || null
}

export function sgkProfiliniNormalizeEt(profile = {}, client = {}) {
  const sonuc = { ...profile }
  const varsayilan = sonuc.sgk || Object.fromEntries(Array.from({ length: 12 }, (_, ay) => [ay, { period: 'aylik', active: true }]))
  for (const isyeri of sgkIsyerleriniGetir(client)) {
    if (!sonuc[isyeri.id] || typeof sonuc[isyeri.id] !== 'object') {
      sonuc[isyeri.id] = JSON.parse(JSON.stringify(varsayilan))
    }
  }
  return sonuc
}

export function sgkHesaplariniKaydet(isyerleri = []) {
  return isyerleri.map(isyeri => ({
    ...isyeri,
    id: isyeri.id,
    kisaAd: String(isyeri.kisaAd || '').trim().slice(0, 40),
  }))
}

export function yeniSgkIsyeri(isyerleri = []) {
  let id
  do { id = `sgk_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}` } while (isyerleri.some(isyeri => isyeri.id === id))
  return { id, kisaAd: `İşyeri ${isyerleri.length + 1}`, isyeriKodu: '', kullanici: '', sistemSifresi: '', isyeriSifresi: '' }
}
