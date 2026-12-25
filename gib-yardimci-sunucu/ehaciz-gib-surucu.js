'use strict'

const { ehacizOturumuOlustur } = require('./ehaciz-oturum')
const { ehacizDvsGirisYap } = require('./ehaciz-dvs-giris')
const { ehacizDvsManuelGirisYap } = require('./ehaciz-dvs-manuel-giris')
const { ehacizTurAc, ehacizListeOku } = require('./ehaciz-gib-menu')

function ehacizGibSurucuOlustur({ launch, executablePath, kullanici, parola, kimlikOku, detayOku, iptalKontrol, bekle, dogrulamaIste, signal }) {
  if (typeof kullanici !== 'string' || !kullanici.trim() || typeof parola !== 'string' || !parola || typeof kimlikOku !== 'function' || typeof detayOku !== 'function' || (dogrulamaIste !== undefined && typeof dogrulamaIste !== 'function')) throw new Error('e-Haciz sürücüsünün güvenli giriş, kimlik ve detay adaptörleri hazır değil.')
  let bilgiler = { kullanici, parola }
  return ehacizOturumuOlustur({
    launch,
    executablePath,
    kimlikOku,
    detayOku,
    iptalKontrol,
    bekle,
    async girisYap(page) {
      if (!bilgiler) throw new Error('e-Haciz girişi tekrar başlatılamaz.')
      try {
        if (dogrulamaIste) await ehacizDvsManuelGirisYap({ page, ...bilgiler, dogrulamaIste, signal })
        else await ehacizDvsGirisYap({ page, ...bilgiler })
      } finally { bilgiler = null }
    },
    turAc: ({ sayfa, tur }) => ehacizTurAc({ sayfa, tur, bekle }),
    listeOku: ({ sayfa, tur }) => ehacizListeOku({ sayfa, tur, bekle })
  })
}

module.exports = { ehacizGibSurucuOlustur }
