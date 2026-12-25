const UUID_PATTERN = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/

function onayliKayitlariSec({ metin, records, onayliFaturaNo, tamamlandi, etkinIstek }) {
  if (tamamlandi !== true || etkinIstek !== 0) throw new Error('Luca iptal/itiraz sorgusunun tamamlandığı doğrulanmadı.')
  if (!Array.isArray(records) || !records.length || !String(onayliFaturaNo || '').trim()) throw new Error('Fatura kapsamı doğrulanamadı.')
  const expected = new Map(), uuids = new Set()
  for (const record of records) {
    const no = String(record?.no || '').trim().toUpperCase()
    const uuid = String(record?.ettn || '').trim().toLowerCase().replace(/^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})#\d{10,11}$/, '$1')
    if (!no || !record?.key || !UUID_PATTERN.test(uuid) || expected.has(no) || uuids.has(uuid)) throw new Error('Fatura kimlikleri tekil olarak doğrulanamadı.')
    expected.set(no, record)
    uuids.add(uuid)
  }
  const rows = [...String(metin || '').matchAll(/\[(\d+)\s*\/\s*(\d+)\]\s*([^\s:]+)\s*:\s*([^\r\n\[]+)/g)]
  if (rows.length !== records.length) throw new Error('Luca sonuç sayısı fatura listesiyle eşleşmedi.')
  const seen = new Set(), indices = new Set(), gecerli = [], iptal = [], istisna = []
  for (const row of rows) {
    const index = Number(row[1]), total = Number(row[2]), no = row[3].trim().toUpperCase()
    const status = row[4].trim().toLocaleLowerCase('tr')
    if (total !== records.length || index < 1 || index > total || indices.has(index) || seen.has(no) || !expected.has(no)) throw new Error('Luca sonuç kimliği eşleşmedi.')
    indices.add(index)
    seen.add(no)
    const record = expected.get(no)
    if (/^fatura\s+var\s*\/\s*geçerli[.!]?$/.test(status)) gecerli.push(record)
    else if (/^ticari\s+fatura\s+iptal\s+red[.!]?$/.test(status)) iptal.push(record)
    else if (no === String(onayliFaturaNo).trim().toUpperCase() && /^fatura\s+yok[.!]?$/.test(status)) istisna.push(record)
    else throw new Error('Onaylanmamış veya tanınmayan fatura durumu var.')
  }
  if (istisna.length !== 1) throw new Error('Onaylanan tek istisna doğrulanamadı.')
  return { gecerli, iptal, istisna }
}

module.exports = { onayliKayitlariSec }
