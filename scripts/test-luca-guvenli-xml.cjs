const assert = require('node:assert/strict')
const crypto = require('node:crypto')
const AdmZip = require('../gib-yardimci-sunucu/node_modules/adm-zip')
const { arsivdenGuvenliXmlAl } = require('../gib-yardimci-sunucu/luca-guvenli-xml')

const customer = '1234567890'
const hash = crypto.createHash('sha256').update(customer).digest('hex')
const uuid1 = '11111111-2222-3333-4444-555555555555'
const uuid2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee'
const records = [{ no: 'A', ettn: `${uuid1}#${customer}` }, { no: 'B', ettn: uuid2 }]
const options = { musteriHash: hash, baslangic: '2026-11-01', bitis: '2026-11-30' }
const invoice = (no, uuid, identity = customer, date = '2026-11-01') => Buffer.from(`<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"><cbc:ID>${no}</cbc:ID><cbc:UUID>${uuid}</cbc:UUID><cbc:IssueDate>${date}</cbc:IssueDate><cac:AccountingCustomerParty><cac:Party><cac:PartyIdentification><cbc:ID schemeID="VKN">${identity}</cbc:ID></cac:PartyIdentification></cac:Party></cac:AccountingCustomerParty></Invoice>`)
const zip = files => { const archive = new AdmZip(); for (const [name, data] of files) archive.addFile(name, data); return archive.toBuffer() }
const first = invoice('A', uuid1), second = invoice('B', uuid2)
const good = zip([['../../A.xml', first], ['nested.zip', zip([['B.xml', second], ['ignored.pdf', Buffer.from('other')]])]])
const result = arsivdenGuvenliXmlAl(good, records, options)
assert.deepEqual(result.map(item => item.ad), [`${uuid1}.xml`, `${uuid2}.xml`])
assert.deepEqual(result.map(item => item.veri), [first, second])
for (const files of [
  [['A.xml', first]],
  [['A.xml', first], ['B.xml', invoice('B', uuid2, '0000000000')]],
  [['A.xml', first], ['B.xml', invoice('B', uuid2, customer, '2026-12-01')]],
  [['A.xml', first], ['B.xml', invoice('B', uuid2, customer, '2026-11-31')]],
  [['A.xml', first], ['B.xml', invoice('B', uuid1)]],
  [['A.xml', first], ['B.xml', second], ['extra.xml', invoice('C', uuid2)]],
  [['A.xml', first], ['B.xml', second], ['duplicate.xml', first]],
  [['A.xml', first], ['B.xml', Buffer.from('<broken>')]],
  [['A.xml', first], ['B.xml', Buffer.from(second.toString().replace('Invoice-2', 'different'))]],
]) assert.throws(() => arsivdenGuvenliXmlAl(zip(files), records, options))
assert.throws(() => arsivdenGuvenliXmlAl(Buffer.from('bad'), records, options))
assert.throws(() => arsivdenGuvenliXmlAl(good, records, { ...options, musteriHash: '' }))
assert.throws(() => arsivdenGuvenliXmlAl(good, records, { ...options, baslangic: '2026-11-31' }))
assert.throws(() => arsivdenGuvenliXmlAl(good, [records[0], records[0]], options))
assert.throws(() => arsivdenGuvenliXmlAl(good, [records[0], { no: 'B', ettn: uuid1 }], options))
assert.throws(() => arsivdenGuvenliXmlAl(good, [records[0], { no: 'B', ettn: 'invalid' }], options))
console.log('PASS: Fatura XML arşivi müşteri, dönem, kimlik, tekillik ve kapsam doğrulaması.')
