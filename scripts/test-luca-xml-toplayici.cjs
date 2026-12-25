const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const AdmZip = require('../gib-yardimci-sunucu/node_modules/adm-zip')
const { guvenliXmlToplayici } = require('../gib-yardimci-sunucu/luca-guvenli-xml')

const identity = '1234567890'
const options = { musteriHash: crypto.createHash('sha256').update(identity).digest('hex'), baslangic: '2026-11-01', bitis: '2026-11-30' }
const records = [
  { no: 'A', ettn: '11111111-2222-3333-4444-555555555555' },
  { no: 'B', ettn: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee' }
]
const zip = (record, customer = identity) => {
  const archive = new AdmZip()
  archive.addFile('invoice.xml', Buffer.from(`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"><cbc:ID>${record.no}</cbc:ID><cbc:UUID>${record.ettn}</cbc:UUID><cbc:IssueDate>2026-11-01</cbc:IssueDate><cac:AccountingCustomerParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">${customer}</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingCustomerParty></Invoice>`))
  return archive.toBuffer()
}

const complete = guvenliXmlToplayici(records, options)
complete.ekle(zip(records[0]), [records[0]])
complete.ekle(zip(records[1]), [records[1]])
assert.deepEqual(complete.tamamla().map(file => file.ad), records.map(record => `${record.ettn}.xml`))
assert.throws(() => complete.tamamla())
assert.throws(() => complete.ekle(zip(records[0]), [records[0]]))

const incomplete = guvenliXmlToplayici(records, options)
incomplete.ekle(zip(records[0]), [records[0]])
assert.throws(() => incomplete.tamamla(), /Tüm fatura paketleri/)
assert.throws(() => incomplete.ekle(zip(records[1]), [records[1]]))

for (const operation of [
  stage => stage.ekle(zip(records[0]), [records[0]]),
  stage => stage.ekle(zip(records[1], '0000000000'), [records[1]]),
  stage => stage.ekle(zip(records[1]), [{ ...records[1], ettn: records[0].ettn }]),
  stage => stage.ekle(Buffer.from('invalid'), [records[1]])
]) {
  const stage = guvenliXmlToplayici(records, options)
  stage.ekle(zip(records[0]), [records[0]])
  assert.throws(() => operation(stage))
  assert.throws(() => stage.tamamla())
}
const cancelled = guvenliXmlToplayici(records, options)
cancelled.iptal()
assert.throws(() => cancelled.tamamla())
assert.throws(() => guvenliXmlToplayici([records[0], records[0]], options))
console.log('PASS: Fatura paketleri yalnız tamamı doğrulandığında teslim edilir; hata ve iptalde sonuç kapatılır.')
