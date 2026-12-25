import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { temaDepoListesi, temaAyarlariniYukle, temaDepoAktif, temaOfisId } from '../../utils/temaDeposu'
import { TEMA_TONLARI, konfetiGunuMu, aktifTemayiBul, VARSAYILAN_TEMALAR } from '../../config/temalar'
import KarYagisi from './KarYagisi'
import Konfeti from './Konfeti'

// MUBiS ERP — Özel Günler Tema Sistemi
// Uygulamanın kökünde (App.jsx) bir kez sarılır. Ayar app_settings'ten
// okunur (ofis bazlı), hiçbir tema kodda kalıcı olarak açık değildir.
// Sağladığı bağlam: aktif tema kaydı, renk paleti ve efekt bayrakları.

const TemaContext = createContext(null)

const BOS_TEMA = {
  aktif: false,
  id: '',
  k: null,
  ayar: null,
  ton: TEMA_TONLARI.altin,
  yil: null,
  efektler: {},
  konfetiAktif: false,
  karAktif: false
}

export function useTema() {
  return useContext(TemaContext) || BOS_TEMA
}

export default function TemaSarmalayici({ children }) {
  const { user, office } = useAuth()
  const ofisId = user?.officeId || user?.office_id || office?.id || null
  const [liste, setListe] = useState(() => temaDepoListesi())
  const [simdi, setSimdi] = useState(() => new Date())

  const yenile = useCallback(async () => {
    try {
      await temaAyarlariniYukle(ofisId || undefined)
    } catch { /* ayar okunamazsa tüm temalar kapalı kalır */ }
    setListe(temaDepoListesi())
    setSimdi(new Date())
  }, [ofisId])

  // Ofis / oturum değişince ve ilk açılışta ayarı sunucudan tazele
  useEffect(() => {
    temaOfisId(ofisId || undefined)
    yenile()
  }, [ofisId, yenile])

  // Yönetim panelinden kaydedilince anında uygula (aynı sekme + diğer sekmeler)
  useEffect(() => {
    const ayniSekme = (e) => {
      const l = e?.detail?.liste
      setListe(Array.isArray(l) ? l : temaDepoListesi())
      setSimdi(new Date())
    }
    const digerSekme = (e) => {
      if (e?.key === 'mubis_tema_ayar_v1') yenile()
    }
    window.addEventListener('mubis-tema-degisti', ayniSekme)
    window.addEventListener('storage', digerSekme)
    return () => {
      window.removeEventListener('mubis-tema-degisti', ayniSekme)
      window.removeEventListener('storage', digerSekme)
    }
  }, [yenile])

  // Gece yarısı geçişlerinde (31 Aralık -> 1 Ocak, tema penceresi başlangıcı)
  // tema kendiliğinden açılıp kapansın diye dakikada bir tarih tazelenir.
  useEffect(() => {
    const iv = setInterval(() => setSimdi(new Date()), 60 * 1000)
    return () => clearInterval(iv)
  }, [])

  const tema = useMemo(() => {
    if (!liste.length) return null
    return aktifTemayiBul(liste, simdi)
  }, [liste, simdi])

  const deger = useMemo(() => {
    if (!tema) return BOS_TEMA
    const k = VARSAYILAN_TEMALAR.find(t => t.id === tema.id) || null
    const efektler = tema.efektler || {}
    // Konfeti yalnızca 31 Aralık ve 1 Ocak günlerinde çalışır
    const konfetiAktif = Boolean(efektler.konfeti) && konfetiGunuMu(simdi)
    return {
      aktif: true,
      id: tema.id,
      k,
      ayar: tema,
      ton: TEMA_TONLARI[tema.ton] || TEMA_TONLARI.altin,
      tonAdi: tema.ton || 'altin',
      yil: tema.yil ?? k?.yil ?? null,
      efektler,
      konfetiAktif,
      karAktif: Boolean(efektler.kar)
    }
  }, [tema, simdi])

  // CSS kancası: html[data-tema="yilbasi"] (isteğe bağlı özel stiller için)
  useEffect(() => {
    try {
      if (deger.aktif) document.documentElement.setAttribute('data-tema', deger.id)
      else document.documentElement.removeAttribute('data-tema')
    } catch { /* yoksay */ }
  }, [deger.aktif, deger.id])

  return (
    <TemaContext.Provider value={deger}>
      {deger.karAktif && <KarYagisi adet={deger.id === 'yilbasi' ? 56 : 34} />}
      {deger.konfetiAktif && <Konfeti ton={deger.tonAdi} />}
      {children}
    </TemaContext.Provider>
  )
}

// Test / hata ayıklama için: belirli bir tarihte aktif temayı döndürür
export function temaAktifMi(liste, tarih) {
  return temaDepoAktif(tarih)
}
