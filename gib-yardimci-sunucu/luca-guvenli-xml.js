const crypto = require('node:crypto')
const AdmZip = require('adm-zip')
const { DOMParser } = require('@xmldom/xmldom')

const INVOICE_NS = 'urn:oasis:names:specification:ubl:schema:xsd:Invoice-2'
const CBC_NS = 'urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2'
const CAC_NS = 'urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2'
const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

function normalizeUuid(value) {
  return String(value || '').trim().toLowerCase().replace(/^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})#\d{10,11}$/, '$1')
}

function dateValid(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value
}

function arsivdenGuvenliXmlAl(bytes, records, { musteriHash, baslangic, bitis } = {}) {
  if (!Buffer.isBuffer(bytes) || bytes.length > 100 * 1024 * 1024) throw new Error('Arşiv boyutu doğrulanamadı.')
  if (!Array.isArray(records) || !records.length || !/^[a-f0-9]{64}$/.test(String(musteriHash || '')) || !dateValid(baslangic) || !dateValid(bitis) || baslangic > bitis) throw new Error('Müşteri veya dönem doğrulanamadı.')
  const expected = new Map(), expectedUuids = new Set()
  for (const record of records) {
    const no = String(record?.no || '').trim().toUpperCase(), uuid = normalizeUuid(record?.ettn)
    if (!no || !UUID_PATTERN.test(uuid) || expected.has(no) || expectedUuids.has(uuid)) throw new Error('Beklenen fatura kimlikleri eksik veya tekrarlı.')
    expected.set(no, uuid)
    expectedUuids.add(uuid)
  }
  const direct = (parent, name, namespace) => Array.from(parent.childNodes).filter(node => node.nodeType === 1 && node.localName === name && node.namespaceURI === namespace)
  const descendants = (parent, name, namespace) => Array.from(parent.getElementsByTagNameNS(namespace, name))
  let totalSize = 0, totalEntries = 0
  const found = new Set(), output = []
  const visit = (data, depth) => {
    if (depth > 4) throw new Error('Arşiv iç içe geçme sınırını aştı.')
    let end = -1
    for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
      if (data.readUInt32LE(offset) === 0x06054b50 && offset + 22 + data.readUInt16LE(offset + 20) === data.length) { end = offset; break }
    }
    if (end < 0) throw new Error('Arşiv sonu doğrulanamadı.')
    const entries = new AdmZip(data).getEntries()
    totalEntries += entries.length
    if (totalEntries > 2500) throw new Error('Arşiv dosya sayısı sınırını aştı.')
    for (const entry of entries) {
      if (entry.isDirectory || !/\.(xml|zip)$/i.test(entry.entryName)) continue
      if (entry.header.size > 50 * 1024 * 1024) throw new Error('Arşiv dosyası boyut sınırını aştı.')
      const content = entry.getData()
      if (content.length !== entry.header.size) throw new Error('Arşiv dosyası boyutu doğrulanamadı.')
      totalSize += content.length
      if (totalSize > 300 * 1024 * 1024) throw new Error('Arşiv açılmış boyut sınırını aştı.')
      if (/\.zip$/i.test(entry.entryName)) { visit(content, depth + 1); continue }
      let invalid = false
      const doc = new DOMParser({ onError: () => { invalid = true } }).parseFromString(content.toString('utf8'), 'text/xml')
      const root = doc?.documentElement
      if (invalid || root?.localName !== 'Invoice' || root.namespaceURI !== INVOICE_NS) throw new Error('Fatura XML biçimi doğrulanamadı.')
      const ids = direct(root, 'ID', CBC_NS), uuids = direct(root, 'UUID', CBC_NS), dates = direct(root, 'IssueDate', CBC_NS), parties = direct(root, 'AccountingCustomerParty', CAC_NS)
      if (ids.length !== 1 || uuids.length !== 1 || dates.length !== 1 || parties.length !== 1) throw new Error('Fatura kimliği, tarihi veya alıcısı doğrulanamadı.')
      const no = ids[0].textContent.trim().toUpperCase(), uuid = normalizeUuid(uuids[0].textContent), date = dates[0].textContent.trim()
      if (!expected.has(no) || expected.get(no) !== uuid || found.has(no)) throw new Error('Arşivde beklenmeyen veya tekrarlı fatura var.')
      if (!dateValid(date) || date < baslangic || date > bitis) throw new Error('Fatura tarihi seçili dönem dışında.')
      const identities = descendants(parties[0], 'PartyIdentification', CAC_NS).flatMap(party => direct(party, 'ID', CBC_NS)).filter(node => /^(VKN|TCKN)$/i.test(node.getAttribute('schemeID') || '')).map(node => node.textContent.trim())
      if (!identities.length || identities.some(value => !/^\d{10,11}$/.test(value) || crypto.createHash('sha256').update(value).digest('hex') !== musteriHash)) throw new Error('Fatura alıcısı seçili müşteriyle eşleşmedi.')
      found.add(no)
      output.push({ ad: `${uuid}.xml`, veri: content })
    }
  }
  visit(bytes, 0)
  if (found.size !== expected.size) throw new Error('Arşivde beklenen bütün XML faturalar bulunamadı.')
  return output
}

function guvenliXmlToplayici(records, options) {
  if (!Array.isArray(records) || !records.length) throw new Error('Beklenen fatura kapsamı doğrulanamadı.')
  const expected = new Map(), uuids = new Set()
  for (const record of records) {
    const no = String(record?.no || '').trim().toUpperCase(), uuid = normalizeUuid(record?.ettn)
    if (!no || !UUID_PATTERN.test(uuid) || expected.has(no) || uuids.has(uuid)) throw new Error('Beklenen fatura kimlikleri eksik veya tekrarlı.')
    expected.set(no, uuid)
    uuids.add(uuid)
  }
  const dogrulamaSecenekleri = { ...options }
  let durum = 'acik', boyut = 0
  const bulunan = new Map()
  const iptal = () => { durum = 'iptal'; bulunan.clear(); boyut = 0 }
  return {
    ekle(bytes, batch) {
      if (durum !== 'acik') throw new Error('Fatura toplama işlemi açık değil.')
      try {
        if (!Array.isArray(batch) || !batch.length) throw new Error('Fatura paketi doğrulanamadı.')
        for (const record of batch) {
          const no = String(record?.no || '').trim().toUpperCase(), uuid = normalizeUuid(record?.ettn)
          if (!expected.has(no) || expected.get(no) !== uuid || bulunan.has(no)) throw new Error('Fatura paketi kapsamı değişti veya tekrarlandı.')
        }
        const dosyalar = arsivdenGuvenliXmlAl(bytes, batch, dogrulamaSecenekleri)
        for (const dosya of dosyalar) {
          boyut += dosya.veri.length
          if (boyut > 300 * 1024 * 1024) throw new Error('Toplanan fatura boyutu sınırı aşıldı.')
        }
        const adlar = new Map(batch.map(record => [normalizeUuid(record.ettn) + '.xml', String(record.no).trim().toUpperCase()]))
        for (const dosya of dosyalar) bulunan.set(adlar.get(dosya.ad), dosya)
      } catch (error) {
        iptal()
        throw error
      }
    },
    tamamla() {
      if (durum !== 'acik') throw new Error('Fatura toplama işlemi açık değil.')
      if (bulunan.size !== expected.size) { iptal(); throw new Error('Tüm fatura paketleri doğrulanmadı.') }
      durum = 'tamamlandi'
      return Array.from(bulunan.values())
    },
    iptal
  }
}

module.exports = { arsivdenGuvenliXmlAl, guvenliXmlToplayici }
