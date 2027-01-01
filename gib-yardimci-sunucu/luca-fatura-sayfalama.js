const path = require("path");
const AdmZip = require("adm-zip");
const { DOMParser } = require("@xmldom/xmldom");

function faturaSayfaEylemi({ menu, bas, bit, eylem = "oku", kimlikler = [], durumDogrula = false, onayOku = false }) {
  if (window.menu_tur !== menu) throw new Error("Luca fatura ekranının belge türü değişti.");
  const temizle = (value) => String(value ?? "").replace(/\s+/g, " ").trim();
  const gorunur = (element) => element && element.getClientRects().length > 0;
  const tarih = (value) => {
    const match = temizle(value).match(/^(\d{2})[/.](\d{2})[/.](\d{4})$/);
    return match ? `${match[3]}-${match[2]}-${match[1]}` : "";
  };
  const satirAnahtari = (invoice, cells) => {
    const no = temizle(invoice.belge_numarasi || invoice.belgeNumarasi || invoice.evrak_no).toUpperCase();
    const ettn = temizle(invoice.ettn || invoice.uuid).toLowerCase();
    return ettn ? JSON.stringify(["ettn", no, ettn]) : JSON.stringify(["row", Object.keys(invoice).sort().map((key) => [key, invoice[key]]), cells.map(temizle)]);
  };
  const kutular = Array.from(document.querySelectorAll(".sec")).filter((box) => box.closest("tr")?.getAttribute("fatura"));
  const satirlar = kutular.map((box) => {
    const row = box.closest("tr");
    const invoice = JSON.parse(row.getAttribute("fatura"));
    const cells = Array.from(row.cells).map((cell) => cell.innerText || "");
    const no = temizle(invoice.belge_numarasi || invoice.belgeNumarasi || invoice.evrak_no);
    if (!no) throw new Error("Luca fatura satırının belge numarası okunamadı.");
    return { box, invoice, cells, no, key: satirAnahtari(invoice, cells) };
  });
  const controls = Array.from(document.querySelectorAll('a,button,input[type="button"],input[type="image"]')).filter(gorunur);
  const find = (direction) => {
    const words = direction === "next" ? /^(sonraki(?: sayfa)?|ileri|next(?: page)?|[>›»])$/i : /^(önceki(?: sayfa)?|geri|previous(?: page)?|prev|[<‹«])$/i;
    const matches = controls.filter((el) => {
      const image = el.querySelector("img");
      const values = [el.getAttribute("aria-label"), el.title, el.innerText, el.value, el.getAttribute("rel"), image?.alt, image?.title].map(temizle);
      for (const value of values) if (words.test(value)) return true;
      const src = image?.getAttribute("src") || (el.type === "image" ? el.getAttribute("src") : "") || "";
      return (direction === "next" ? /(?:^|[/_-])next(?:[_.-]|$)/i : /(?:^|[/_-])(?:prev|previous)(?:[_.-]|$)/i).test(src);
    });
    if (matches.length > 1) throw new Error("Luca sayfalama düğmesi tekil değil.");
    return matches[0];
  };
  const next = find("next"), previous = find("previous");
  const disabled = (el) => !el || el.disabled || el.getAttribute("aria-disabled") === "true" || /(?:^|\s)(?:disabled|inactive)(?:\s|$)/i.test(el.className || "");
  const pager = { nextKnown: !!next, hasNext: !disabled(next), hasPrevious: !disabled(previous) };
  const messages = Array.from(document.querySelectorAll("div,span")).map((el) => temizle(el.innerText || el.textContent));
  const info = messages.map((text) => text.match(/^(\d+)\s+adet fatura bulundu\.\s*\(Sayfa\s*No:\s*(\d+)\)$/i)).filter(Boolean).pop();
  const identities = satirlar.map((row) => row.key);
  const filtre = window.__mubisFaturaIndirmeKapsami;
  const sayfaAlanlari = Array.from(document.querySelectorAll('#arama-window-div [name="sayfaNo"]'));
  const filtreAlanlari = Object.fromEntries(["baslangic", "bitis", "muhasebelesmis", "belgeTuru", "vkn", "belgeNo", "unvan"].map((ad) => [ad, Array.from(document.querySelectorAll(`#arama-window-div [name="${ad}"]`))]));
  const filtreDogrulandi = filtre?.tamam === true && filtre.menu === menu && filtre.bas === bas && filtre.bit === bit && filtre.adet === identities.length && Number.isInteger(filtre.sayfaNo) && filtre.sayfaNo > 0 && sayfaAlanlari.length === 1 && Number(sayfaAlanlari[0].value) === filtre.sayfaNo && Object.values(filtreAlanlari).every((alan) => alan.length === 1) && filtreAlanlari.baslangic[0].value === bas && filtreAlanlari.bitis[0].value === bit && filtreAlanlari.muhasebelesmis[0].value === "-1" && ["belgeTuru", "vkn", "belgeNo", "unvan"].every((ad) => !filtreAlanlari[ad][0].value);
  const tabloSatirSayisi = document.querySelectorAll(".tab-1 .data-table tr").length;
  if (filtreDogrulandi && tabloSatirSayisi === identities.length) {
    pager.pageNumber = filtre.sayfaNo;
    pager.hasPrevious = filtre.sayfaNo > 1;
    pager.hasNext = tabloSatirSayisi >= 500;
    pager.nextKnown = true;
  } else if (info && Number(info[1]) === identities.length) {
    pager.pageNumber = Number(info[2]);
    if (pager.pageNumber === 1) pager.hasPrevious = false;
    if (Number(info[1]) < 500) { pager.hasNext = false; pager.nextKnown = true; }
  }
  const fingerprint = JSON.stringify([menu, identities]);
  if (identities.length && pager.pageNumber) window.__mubisFaturaPager = { fingerprint, pager: { ...pager } };
  else if (identities.length && window.__mubisFaturaPager?.fingerprint === fingerprint) Object.assign(pager, window.__mubisFaturaPager.pager);
  if (eylem === "next" || eylem === "previous") {
    const target = eylem === "next" ? next : previous;
    if (disabled(target) || eylem === "previous" && pager.pageNumber === 1) throw new Error("Luca sayfa geçişi doğrulanamadı.");
    target.click();
    return { clicked: true };
  }
  if (eylem === "refresh") {
    const matches = controls.filter((el) => {
      for (const value of [el.innerText, el.value, el.title, el.getAttribute("aria-label")]) if (temizle(value) === "Yenile") return true;
      return false;
    });
    if (matches.length !== 1 || disabled(matches[0])) throw new Error("Luca Yenile düğmesi doğrulanamadı.");
    window.__mubisListeYenileme?.observer?.disconnect();
    const takip = { degisti: false };
    const tablo = satirlar[0]?.box.closest("table");
    if (!tablo?.parentElement) throw new Error("Luca fatura tablosu doğrulanamadı; yenileme başlatılmadı.");
    takip.observer = new MutationObserver((mutations) => {
      if (mutations.some((mutation) => mutation.target === tablo || tablo.contains(mutation.target) || [...mutation.removedNodes].some((node) => node === tablo || node.contains?.(tablo)))) takip.degisti = true;
    });
    takip.observer.observe(tablo.parentElement, { childList: true, subtree: true, characterData: true });
    window.__mubisListeYenileme = takip;
    delete window.__mubisFaturaPager;
    matches[0].click();
    return { clicked: true };
  }
  if (eylem === "iptal-sorgula") {
    if (!kimlikler.length || satirlar.filter((row) => row.box.checked).length !== kimlikler.length || kimlikler.some((key) => !satirlar.some((row) => row.key === key && row.box.checked))) throw new Error("İptal/itiraz sorgusu için fatura seçimi doğrulanamadı.");
    const matches = controls.filter((el) => [el.innerText, el.value, el.title, el.getAttribute("aria-label")].some((value) => temizle(value).toLocaleLowerCase("tr") === "seçilenleri iptal/itiraz sorgula"));
    if (matches.length !== 1 || disabled(matches[0])) throw new Error("Luca iptal/itiraz sorgulama düğmesi doğrulanamadı; indirme başlatılmadı.");
    matches[0].click();
    return { clicked: true };
  }
  if (eylem === "sec") {
    if (!kimlikler.length || new Set(kimlikler).size !== kimlikler.length) throw new Error("İndirilecek fatura kimlikleri doğrulanamadı.");
    for (const key of kimlikler) if (satirlar.filter((row) => row.key === key).length !== 1) throw new Error("İndirilecek fatura satırı tekil olarak doğrulanamadı.");
    const wanted = new Set(kimlikler);
    for (const row of satirlar) {
      const selected = wanted.has(row.key);
      if (!!row.box.checked !== selected) row.box.click();
    }
    for (const row of satirlar) if (!!row.box.checked !== wanted.has(row.key)) throw new Error("Luca fatura seçimi doğrulanamadı.");
    return { secili: kimlikler.length };
  }
  if (document.readyState !== "complete") return { pending: true, pendingReason: "sayfa-yukleniyor" };
  // DİKKAT: Luca "Alış" ekranında arka planda hiç bitmeyen bir AJAX isteği
  // kalabiliyor (jQuery.active > 0 sonsuza kadar). Bu durumda listeyi sonsuza
  // kadar "hazır değil" saymak, 307 faturalı alış sorgusunu 30 sn sonra
  // başarısız kılıyordu. Etkin AJAX artık YUMUŞAK sinyal: liste kapsamı
  // doğrulanmışsa (filtre tamam + satır sayısı eşleşiyor) liste okunur.
  const etkinAjax = typeof window.jQuery?.active === "number" && window.jQuery.active > 0;
  if (filtre && (!filtreDogrulandi || tabloSatirSayisi !== identities.length)) return { pending: true, pendingReason: "liste-kapsami-dogrulanmadi", etkinAjax };
  if (durumDogrula && !window.__mubisListeYenileme?.degisti) return { pending: true, pendingReason: "yenileme-dogrulanmadi" };
  let dateIndex = -1, statusIndex = -1;
  for (const row of document.querySelectorAll("tr")) {
    const cells = Array.from(row.cells);
    const date = cells.findIndex((cell) => temizle(cell.innerText) === "Belge Tarihi");
    const status = cells.findIndex((cell) => temizle(cell.innerText) === "Onay Durumu");
    if (date >= 0) dateIndex = date;
    if (status >= 0) statusIndex = status;
    if (dateIndex >= 0 && (!(durumDogrula || onayOku) || statusIndex >= 0)) break;
  }
  if ((durumDogrula || onayOku) && satirlar.length && statusIndex < 0) throw new Error("Luca Onay Durumu sütunu doğrulanamadı; indirme başlatılmadı.");
  const first = tarih(bas), last = tarih(bit);
  if (!first || !last || first > last) throw new Error("Fatura dönemi doğrulanamadı.");
  const records = [];
  for (const row of satirlar) {
    const date = dateIndex >= 0 ? tarih(row.cells[dateIndex]) : "";
    if (!date) throw new Error("Luca fatura satırının belge tarihi okunamadı; indirme başlatılmadı.");
    if (date >= first && date <= last) records.push({ no: row.no, ettn: temizle(row.invoice.ettn || row.invoice.uuid), key: row.key, ham: row.invoice, ...(durumDogrula || onayOku ? { durum: temizle(row.cells[statusIndex]) } : {}) });
  }
  const text = document.body?.innerText || "";
  const count = text.match(/(\d+)\s+adet fatura bulundu/i);
  const empty = /her\s*hangi\s+bir\s+fatura\s+bulunamad[ıi]/i.test(text) || !!count && Number(count[1]) === 0 || filtre?.tamam === true && filtre.menu === menu && filtre.bas === bas && filtre.bit === bit && filtre.adet === 0;
  if (!satirlar.length && !empty) return { pending: true, pendingReason: "liste-bos-dogrulanmadi" };
  if (!satirlar.length && empty) Object.assign(pager, { hasPrevious: false, hasNext: false, nextKnown: true });
  return { identities, records, pager, total: pager.pageNumber ? null : count ? Number(count[1]) : null, etkinAjax };
}

function arsiviDogrula(bytes, records) {
  const validateZip = (data) => {
    const tail = data.subarray(Math.max(0, data.length - 16384)).toString("utf8");
    for (const match of tail.matchAll(/\{\s*"error"\s*:/g)) {
      try {
        const result = JSON.parse(tail.slice(match.index).trim());
        if (typeof result.error === "string" && result.error) throw new Error(`Luca toplu indirme servisi: ${result.error}`);
      } catch (error) {
        if (/^Luca toplu indirme servisi:/.test(error.message)) throw error;
      }
    }
    let end = -1;
    for (let offset = data.length - 22; offset >= Math.max(0, data.length - 65557); offset--) {
      if (data.readUInt32LE(offset) === 0x06054b50 && offset + 22 + data.readUInt16LE(offset + 20) === data.length) { end = offset; break; }
    }
    if (end < 0) throw new Error("Luca ZIP dosyası eksik; arşiv sonu bulunamadı.");
  };
  const leaves = [];
  const visit = (data, depth) => {
    if (depth > 5) throw new Error("Luca ZIP iç içe arşiv sınırı aşıldı.");
    validateZip(data);
    const zip = new AdmZip(data);
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      const content = entry.getData();
      if (/\.zip$/i.test(entry.entryName)) visit(content, depth + 1);
      else leaves.push({ name: entry.entryName, content });
    }
  };
  try { visit(bytes, 0); } catch (error) { throw new Error(`Luca ZIP içeriği doğrulanamadı: ${error.message}`); }
  const comparable = (value) => String(value || "").trim().toLowerCase().replace(/^([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})#\d{10,11}$/, "$1");
  const candidates = [];
  for (const leaf of leaves) {
    if (/\.xml$/i.test(leaf.name)) {
      let invalid = false, doc;
      try { doc = new DOMParser({ onError: () => { invalid = true; } }).parseFromString(leaf.content.toString("utf8"), "text/xml"); } catch { continue; }
      if (invalid || !doc.documentElement) continue;
      let no = "", ettn = "";
      for (let node = doc.documentElement.firstChild; node; node = node.nextSibling) {
        if (node.nodeType !== 1) continue;
        if (node.localName === "ID" && !no) no = String(node.textContent || "").trim().toUpperCase();
        if (node.localName === "UUID" && !ettn) ettn = String(node.textContent || "").trim();
      }
      if (no) candidates.push({ no, ettn });
    } else if (/\.pdf$/i.test(leaf.name) && leaf.content.length >= 2000 && leaf.content.subarray(0, 5).toString() === "%PDF-" || /\.html?$/i.test(leaf.name) && leaf.content.toString("utf8").trim()) {
      candidates.push({ stem: path.basename(leaf.name.replace(/\\/g, "/"), path.extname(leaf.name)).toUpperCase() });
    }
  }
  // performans: arsiv eşleştirmesini O(kayıt × aday) yerine O(kayıt + aday)
  // yapar; 1000+ faturalı Luca ZIP'lerinde lineer taramayı önler (sonuç aynı).
  const xmlByNo = new Map(), stemByNo = new Map(), byEttn = new Map(), noCounts = new Map();
  const ekle = (map, anahtar, aday) => {
    if (!anahtar) return;
    const liste = map.get(anahtar);
    if (liste) liste.push(aday); else map.set(anahtar, [aday]);
  };
  for (const candidate of candidates) {
    if (candidate.stem) {
      ekle(stemByNo, candidate.stem, candidate);
      ekle(byEttn, comparable(candidate.stem), candidate);
    } else {
      ekle(xmlByNo, candidate.no, candidate);
      ekle(byEttn, comparable(candidate.ettn || candidate.stem), candidate);
    }
  }
  for (const record of records) {
    const no = record.no.toUpperCase();
    noCounts.set(no, (noCounts.get(no) || 0) + 1);
  }
  const tani = { dosya: leaves.length, xml: leaves.filter((leaf) => /\.xml$/i.test(leaf.name)).length, aday: candidates.length, numaraUyusmazligi: 0, uuidUyusmazligi: 0, adayBulunamadi: 0 };
  const missing = records.filter((record) => {
    const no = record.no.toUpperCase();
    const recordEttn = record.ettn ? comparable(record.ettn) : "";
    const xmls = xmlByNo.get(no) || [];
    const matches = xmls.some((candidate) => !(candidate.ettn && record.ettn) || comparable(candidate.ettn) === comparable(record.ettn))
      || (stemByNo.get(no) && noCounts.get(no) === 1)
      || Boolean(recordEttn && (byEttn.get(recordEttn) || []).some((candidate) => candidate.stem && comparable(candidate.stem) === recordEttn));
    if (matches) return false;
    if (xmls.length) tani.uuidUyusmazligi++;
    else if (recordEttn && (byEttn.get(recordEttn) || []).length) tani.numaraUyusmazligi++;
    else tani.adayBulunamadi++;
    return true;
  });
  if (missing.length) {
    const error = new Error(`Luca ZIP içinde ${missing.length}/${records.length} fatura kimliği doğrulanamadı; indirme tamamlanmadı.`);
    error.code = "LUCA_ARCHIVE_INCOMPLETE";
    error.tani = tani;
    // 2.8.462: Eksik fatura numaralari (paketi yeniden indirmeden ayirmak icin).
    error.missingNos = missing.map((record) => String(record.no || "").toUpperCase());
    throw error;
  }
  return true;
}

function kurtarilabilirArsivHatasi(error) {
  const message = String(error?.message || "");
  return error?.code === "LUCA_ARCHIVE_INCOMPLETE"
    || /Veri alınamadı veya veri boyutu çok küçük/i.test(message)
    || /^Luca toplu ZIP hatasi:/i.test(message.trim())
    || /^Luca toplu indirme servisi:/i.test(message.trim())
    || /fatura indirilirken hata oluştu/i.test(message);
}

function iptalTakipEkrani(eylem) {
  const panel = document.querySelector("#luca-board");
  if (!panel || !panel.getClientRects().length || getComputedStyle(panel).display === "none" || getComputedStyle(panel).visibility === "hidden") return null;
  const metin = String(panel.innerText || "");
  if (!/işlem\s*takip/.test(metin.toLocaleLowerCase("tr"))) return null;
  if (eylem === "kapat") {
    const buttons = [...panel.querySelectorAll("button, input, a, [onclick]")].filter((el) => el.getClientRects().length && String(el.innerText || el.textContent || el.value || "").trim().toLocaleLowerCase("tr") === "kapat");
    if (buttons.length !== 1) throw new Error("Luca işlem takip penceresi kapatılamadı.");
    buttons[0].click();
  }
  return metin;
}

function iptalTakipSonucunuOku(metin, records, ilerleme, log) {
  const expected = new Set(records.map((record) => record.no.toUpperCase()));
  if (expected.size !== records.length) throw new Error("Aynı fatura numarası birden fazla kez listelendi; iptal/itiraz sonucu eşleştirilemedi.");
  const ham = String(metin || "");
  const matches = [...ham.matchAll(/\[(\d+)\s*\/\s*(\d+)\]\s*([^\s:]+)\s*:\s*([^\r\n\[]+)/g)];
  if (!matches.length) {
    log?.("iptal/itiraz paneli okunamadi: " + ham.replace(/\s+/g, " ").slice(0, 600));
    return null;
  }
  const found = new Map(), indexes = new Set();
  for (const match of matches) {
    const index = Number(match[1]), total = Number(match[2]), no = match[3].trim().toUpperCase(), status = match[4].trim();
    if (total !== records.length || index < 1 || index > total || indexes.has(index) || !expected.has(no) || found.has(no)) {
      log?.("iptal/itiraz satir uyusmadi: " + ham.replace(/\s+/g, " ").slice(0, 600));
      throw new Error("Luca iptal/itiraz takip satırları seçilen faturalarla eşleşmedi.");
    }
    indexes.add(index);
    const normalized = status.toLocaleLowerCase("tr");
    if (/hata|başarısız|basarisiz|sorgulanamad|zaman\s*aşım/.test(normalized)) {
      // 2.8.404: GİB doğrulama servisi (EARSVDOGRULAMA) bazı e-Arşiv
      // belgelerinde kalıcı "Parametre hatası" döndürüyor. Bu, belgenin
      // iptal edildiği anlamına gelmez ve tekrar denemek de düzeltmez;
      // bu belge "bilinmiyor" olarak işaretlenir ve indirme kararı
      // Luca listesindeki güncel onay durumuna göre verilir.
      if (/parametre\s*hatas|EARSVDOGRULAMA|doğrulama\s*servisi/i.test(status)) {
        log?.(`iptal/itiraz GIB dogrulama hatasi (bilinmiyor) [${index}/${total}] ${no}: ${status.slice(0, 200)}`);
        found.set(no, "bilinmiyor");
        continue;
      }
      log?.(`iptal/itiraz hata satiri [${index}/${total}] ${no}: ${status.slice(0, 300)}`);
      throw new Error("Luca iptal/itiraz sorgusunda hata bildirdi; indirme başlatılmadı.");
    }
    if (/^fatura\s+yok[.!]?$/.test(normalized)) found.set(no, "bulunamadi");
    else if (/iptal|itiraz|\bred\b|redded/.test(normalized)) found.set(no, "iptal");
    else if (/^fatura\s+var\s*\/\s*geçerli[.!]?$/.test(normalized)) found.set(no, "gecerli");
    else {
      log?.(`iptal/itiraz taninmayan durum [${index}/${total}] ${no}: ${status.slice(0, 300)}`);
      throw new Error("Luca iptal/itiraz sonucu tanınmadı; indirme başlatılmadı.");
    }
  }
  ilerleme?.(found.size, records.length);
  if (found.size !== records.length) return null;
  return found;
}

async function iptalItirazSorgula({ frame, menu, bas, bit, records, iptal, log, ilerleme }) {
  if (!records.length) return [];
  if (new Set(records.map((record) => record.no.toUpperCase())).size !== records.length) throw new Error("Fatura numaraları tekil değil; iptal/itiraz sorgusu başlatılmadı.");
  const frames = () => frame.page().frames();
  for (const candidate of frames()) {
    if (await candidate.evaluate(iptalTakipEkrani).catch(() => null)) throw new Error("Luca işlem takip penceresi açık; önceki işlemin tamamlandığını doğrulayın.");
  }
  const kimlikler = records.map((record) => record.key);
  await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "sec", kimlikler });
  log(`${records.length} fatura için iptal/itiraz sorgulanıyor`);
  await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "iptal-sorgula", kimlikler });
  const deadline = Date.now() + 20 * 60 * 1000;
  let result = null, takipFrame = null, sonIlerleme = 0;
  const ilerlemeyiBildir = (sayi, toplam) => {
    if (sayi > sonIlerleme) { sonIlerleme = sayi; ilerleme?.(sayi, toplam); }
  };
  while (Date.now() < deadline) {
    iptal();
    for (const candidate of frames()) {
      const metin = await candidate.evaluate(iptalTakipEkrani).catch(() => null);
      if (!metin) continue;
      const parsed = iptalTakipSonucunuOku(metin, records, ilerlemeyiBildir, log);
      if (parsed) { result = parsed; takipFrame = candidate; break; }
    }
    if (result) break;
    // performans: 1 sn -> 2 sn aralik (20 dk ust sinir ve tüm sonuçların
    // okunması korunur; gereksiz frame evaluate sayısı yarıya iner).
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  if (!result) throw new Error("Luca iptal/itiraz sorgusunun tüm faturalar için tamamlandığı doğrulanamadı; indirme başlatılmadı.");
  await takipFrame.evaluate(iptalTakipEkrani, "kapat");
  await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "refresh" });
  const refreshDeadline = Date.now() + 30000;
  let refreshed = null;
  while (Date.now() < refreshDeadline) {
    iptal();
    const current = await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, durumDogrula: true });
    if (!current.pending) { refreshed = current; break; }
    await new Promise((resolve) => setTimeout(resolve, 350));
  }
  if (!refreshed) throw new Error("Luca fatura listesi yenilenemedi; indirme başlatılmadı.");
  const yeniler = new Map(refreshed.records.map((record) => [record.no.toUpperCase(), record]));
  if (yeniler.size !== records.length || refreshed.records.length !== records.length) throw new Error("Luca yenilemesinde fatura listesi değişti; indirme başlatılmadı.");
  const allowed = [], sonuclar = [];
  let bilinmeyenSayisi = 0;
  for (const original of records) {
    const key = original.no.toUpperCase(), updated = yeniler.get(key);
    if (!updated || String(original.ettn || "").toLowerCase() !== String(updated.ettn || "").toLowerCase()) throw new Error("Luca yenilemesinde fatura kimliği değişti; indirme başlatılmadı.");
    const status = updated.durum.toLocaleLowerCase("tr");
    const cancelled = /iptal|itiraz|redded|\bred\b/i.test(status);
    if (result.get(key) === "iptal" && !cancelled) throw new Error("Luca iptal sonucu yenilenen listede doğrulanamadı; indirme başlatılmadı.");
    if (!cancelled && !/^onaylandı[.!]?$/i.test(status)) throw new Error("Luca fatura onay durumu doğrulanamadı; indirme başlatılmadı.");
    const sonuc = cancelled ? "iptal" : result.get(key) === "bulunamadi" ? "bulunamadi" : result.get(key) === "bilinmiyor" ? "bilinmiyor" : "gecerli";
    sonuclar.push({ no: original.no, ettn: original.ettn, sonuc, lucaDurumu: updated.durum });
    if (sonuc === "bilinmiyor" || sonuc === "bulunamadi") bilinmeyenSayisi++;
    if (!cancelled) allowed.push(updated);
  }
  log(`İptal/itiraz sorgusu tamamlandı: ${records.length - allowed.length} geçersiz fatura indirmeden çıkarıldı` + (bilinmeyenSayisi ? `; ${bilinmeyenSayisi} fatura GİB doğrulaması yapılamadı, Luca onay durumuna göre işlendi` : ""));
  return { records: allowed, page: refreshed, bilinmeyenSayisi, sonuclar };
}

async function guardedFrame(frame, expression, timeoutMs) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => frame.evaluate(expression)),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Luca fatura listesi çerçevesi zamanında yanıt vermedi.")), timeoutMs);
        timer.unref?.();
      })
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function faturaIndirmeKapsami({ action, menu, bas, bit }) {
  if (String(window.menu_tur || '') !== menu) throw Error('Luca indirme kaynak ekranı doğrulanamadı.')
  const alanlar = {}
  for (const ad of ['baslangic', 'bitis', 'sayfaNo', 'muhasebelesmis', 'belgeTuru', 'vkn', 'belgeNo', 'unvan']) {
    const bulunan = Array.from(document.querySelectorAll('#arama-window-div [name="' + ad + '"]'))
    if (bulunan.length !== 1) throw Error('Luca indirme liste filtresi doğrulanamadı: ' + ad)
    alanlar[ad] = bulunan[0]
  }
  if (action === 'filter') {
    const jq = window.$j || window.jQuery
    if (typeof jq !== 'function' || typeof window.ara !== 'function') throw Error('Luca kayıtlı fatura listeleme işlevi hazır değil.')
    const durum = window.__mubisFaturaIndirmeKapsami = { menu, bas, bit, tamam: false, adet: null }
    const eslesme = ayar => {
      try {
        const veri = JSON.parse(ayar.data || '{}')
        const sayfaNo = Number(veri.sayfaNo || 1)
        return /(?:^|\/)gib530\/fatura_list\.jq(?:[?]|$)/.test(ayar.url || '') && veri.tur === menu &&
          veri.baslangic === bas && veri.bitis === bit && Number.isInteger(sayfaNo) && sayfaNo > 0 &&
          String(veri.muhasebelesmis) === '-1' && ['belgeTuru', 'vkn', 'belgeNo', 'unvan'].every(ad => !veri[ad])
      } catch { return false }
    }
    jq(document).off('.mubisFaturaIndirmeKapsami')
      .on('ajaxSend.mubisFaturaIndirmeKapsami', (_olay, xhr, ayar) => {
        if (!eslesme(ayar)) return
        durum.tamam = false
        durum.istek = xhr
        durum.istekSayfaNo = Number(JSON.parse(ayar.data || '{}').sayfaNo || 1)
      })
      .on('ajaxComplete.mubisFaturaIndirmeKapsami', (_olay, xhr, ayar) => {
        if (window.__mubisFaturaIndirmeKapsami !== durum || durum.istek !== xhr || !eslesme(ayar)) return
        if (xhr.status < 200 || xhr.status >= 300 || !Array.isArray(xhr.responseJSON)) {
          durum.hata = 'Luca kayıtlı fatura listesinin yanıtı doğrulanamadı.'
          return
        }
        durum.tamam = true
        durum.adet = xhr.responseJSON.length
        durum.sayfaNo = durum.istekSayfaNo
      })
    for (const [ad, deger] of Object.entries({ baslangic: bas, bitis: bit, sayfaNo: '1', muhasebelesmis: '-1', belgeTuru: '', vkn: '', belgeNo: '', unvan: '' })) {
      alanlar[ad].value = deger
      alanlar[ad].dispatchEvent(new Event('input', { bubbles: true }))
      alanlar[ad].dispatchEvent(new Event('change', { bubbles: true }))
    }
    window.ara()
    return { hazir: false }
  }
  const durum = window.__mubisFaturaIndirmeKapsami
  if (durum?.hata) throw Error(durum.hata)
  if (alanlar.baslangic.value !== bas || alanlar.bitis.value !== bit || alanlar.sayfaNo.value !== '1' || alanlar.muhasebelesmis.value !== '-1' ||
    ['belgeTuru', 'vkn', 'belgeNo', 'unvan'].some(ad => alanlar[ad].value)) throw Error('Luca indirme liste filtresi değişti; eski liste kullanılmadı.')
  if (!durum?.tamam || durum.menu !== menu || durum.bas !== bas || durum.bit !== bit || durum.sayfaNo !== 1) return { hazir: false }
  const adet = Array.from(document.querySelectorAll('.sec')).filter(kutu => kutu.closest('tr')?.getAttribute('fatura')).length
  return { hazir: adet === durum.adet, adet: durum.adet }
}

async function faturaListelemeKapsaminiAyarla(frame, { menu, bas, bit, log = () => {}, zamanAsimi = 45000 }) {
  if (!frame) throw Error('Luca indirme listesi için doğrulanmış çerçeve yok.')
  const cagir = action => guardedFrame(frame, `(${faturaIndirmeKapsami.toString()})(${JSON.stringify({ action, menu, bas, bit })})`, 15000)
  log('Luca indirme listesi seçilen dönem ve tüm faturalar için yeniden listeleniyor.')
  await cagir('filter')
  const son = Date.now() + zamanAsimi
  while (Date.now() < son) {
    const sonuc = await cagir('verify')
    if (sonuc?.hazir) {
      log(`Luca indirme listesi doğrulandı: ${bas}–${bit}, ${sonuc.adet} satır.`)
      return sonuc
    }
    await new Promise(r => setTimeout(r, 300))
  }
  throw Error('Luca indirme listesinin seçilen dönemle yüklendiği doğrulanamadı.')
}

async function sayfalariIndir({ frame, menu, bas, bit, indir, log, iptal, ilerleme, sadeceIptal = false }) {
  await faturaListelemeKapsaminiAyarla(frame, { menu, bas, bit, log });
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const read = async (previous) => {
    const deadline = Date.now() + 30000;
    let refreshed = false;
    const beklemeler = {};
    while (Date.now() < deadline) {
      iptal();
      const page = await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, onayOku: !sadeceIptal });
      const ayniSayfa = !page.pending && !!previous && JSON.stringify(page.identities) === previous;
      const nedeni = page.pending ? page.pendingReason || "bilinmiyor" : ayniSayfa ? "sayfa-degismedi" : page.pager.hasPrevious && !page.pager.pageNumber ? "ilk-sayfa-belirsiz" : null;
      if (nedeni) beklemeler[nedeni] = (beklemeler[nedeni] || 0) + 1;
      if (!page.pending && !ayniSayfa) {
        if (page.pager.hasPrevious && !page.pager.pageNumber) {
          if (!refreshed) { refreshed = true; await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "refresh" }); }
        } else {
          if (page.etkinAjax) log("Luca ekranında takılı AJAX isteği var; liste doğrulandığı için okumaya devam ediliyor.");
          return page;
        }
      }
      await pause(350);
    }
    log(`Luca sayfa doğrulama zaman aşımı; bekleme örnekleri: ${JSON.stringify(beklemeler)}`);
    throw new Error("Luca fatura sayfası veya sayfa geçişi 30 saniyede doğrulanamadı.");
  };
  let page = await read(), pageCount = 0, batchCount = 0, expected = 0, downloaded = 0, bilinmeyenSayisi = 0;
  const backwards = new Set(), seenPages = new Set(), seenInvoices = new Set(), failed = [], sonuclar = [];
  const recover = async (batch) => {
    iptal();
    await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "sec", kimlikler: batch.map((record) => record.key) });
    log(`${pageCount}. sayfa / ${++batchCount}. paket: ${batch.length} fatura indiriliyor`);
    try {
      await indir(batch);
      downloaded += batch.length;
    } catch (error) {
      if (!kurtarilabilirArsivHatasi(error)) throw error;
      if (error?.code === "LUCA_ARCHIVE_INCOMPLETE" && error.tani) {
        const tani = Object.fromEntries(["dosya", "xml", "aday", "numaraUyusmazligi", "uuidUyusmazligi", "adayBulunamadi"].map((key) => [key, Number.isSafeInteger(error.tani[key]) && error.tani[key] >= 0 ? error.tani[key] : null]));
        log(`Luca arşiv tanısı: ${JSON.stringify(tani)}`);
      }
      if (batch.length === 1) {
        failed.push({ record: batch[0], reason: error.message });
        return;
      }
      // 2.8.462: Hangi faturalarin eksik oldugu biliniyorsa (ZIP icinde yoksa)
      // o faturalari basarisiz say ve yalniz kalanlari indir; ayni hatali
      // faturayi tekrar tekrar denemek yerine tek seferde ayir.
      if (error?.code === "LUCA_ARCHIVE_INCOMPLETE" && Array.isArray(error.missingNos) && error.missingNos.length) {
        const eksik = new Set(error.missingNos.map((no) => String(no || "").toUpperCase()));
        const kalanlar = batch.filter((record) => !eksik.has(String(record.no || "").toUpperCase()));
        const eksikler = batch.filter((record) => eksik.has(String(record.no || "").toUpperCase()));
        if (eksikler.length && kalanlar.length) {
          if (error.kaydedildi === true) {
            // 2.8.463: ZIP'teki saglam faturalar zaten kaydedildi.
            // Eksik/hatali olanlari tek tek yeniden denemek Luca UI'sini
            // takabiliyor; bu yuzden indirilemedi olarak raporla, devam et.
            downloaded += kalanlar.length;
            for (const record of eksikler) failed.push({ record, reason: error.message });
            log(`${kalanlar.length} fatura kaydedildi; ${eksikler.length} fatura Luca'dan indirilemedi (${eksikler.map((r) => r.no).join(", ")}).`);
            return;
          }
          for (const record of eksikler) failed.push({ record, reason: error.message });
          log(`${eksikler.length} fatura Luca'dan indirilemedi (${eksikler.map((r) => r.no).join(", ")}); kalan ${kalanlar.length} fatura indirilecek.`);
          await recover(kalanlar);
          return;
        }
      }
      const middle = Math.ceil(batch.length / 2);
      const neden = error?.code === "LUCA_ARCHIVE_INCOMPLETE" ? "arsiv-icerigi" : /Veri alınamadı veya veri boyutu çok küçük/i.test(String(error?.message || "")) ? "bos-veya-kucuk-yanit" : "luca-genel-hata";
      log(`Arşiv içeriği doğrulanamadı (${neden}); ${batch.length} fatura iki küçük pakette yeniden denenecek.`);
      await recover(batch.slice(0, middle));
      await recover(batch.slice(middle));
    }
  };
  while (page.pager.hasPrevious) {
    const fingerprint = JSON.stringify(page.identities);
    if (backwards.has(fingerprint) || backwards.size >= 10000) throw new Error("Luca ilk fatura sayfasına dönüş doğrulanamadı.");
    backwards.add(fingerprint);
    await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "previous" });
    page = await read(fingerprint);
  }
  while (true) {
    iptal();
    const fingerprint = JSON.stringify(page.identities);
    if (seenPages.has(fingerprint) || ++pageCount > 10000) throw new Error("Luca fatura sayfası tekrarlandı; eksiksiz indirme doğrulanamadı.");
    seenPages.add(fingerprint);
    expected = Math.max(expected, page.total || 0);
    for (const identity of page.identities) {
      if (seenInvoices.has(identity)) throw new Error("Luca fatura sayfaları çakışıyor; liste değişmiş olabilir.");
      seenInvoices.add(identity);
    }
    if (page.records.length) {
      if (sadeceIptal) {
        const kontrol = await iptalItirazSorgula({ frame, menu, bas, bit, records: page.records, iptal, log, ilerleme });
        bilinmeyenSayisi += kontrol.bilinmeyenSayisi || 0;
        if (kontrol.page.identities.length !== page.identities.length || page.pager.pageNumber && kontrol.page.pager.pageNumber !== page.pager.pageNumber) throw new Error("Luca yenilemesinde fatura sayfası değişti; sorgu doğrulanamadı.");
        sonuclar.push(...kontrol.sonuclar);
        page = kontrol.page;
      } else {
        const indirilecek = page.records.filter((record) => {
          const status = String(record.durum || "").toLocaleLowerCase("tr");
          if (/iptal|itiraz|redded|\bred\b/i.test(status)) return false;
          if (!/^onaylandı[.!]?$/i.test(status)) throw new Error("Luca fatura onay durumu doğrulanamadı; indirme başlatılmadı.");
          return true;
        });
        // 2.8.462: paket boyutu 500 -> 25'ti. performans: 25 -> 50 (paket
        // secimi/hazirlik turu sayisi yariya iner). Hata izolasyonu korunur:
        // recover eksik faturalari missingNos ile ayirir veya ikili boler.
        for (let offset = 0; offset < indirilecek.length; offset += 50) {
          await recover(indirilecek.slice(offset, offset + 50));
        }
      }
    }
    if (!page.pager.hasNext) {
      if (!page.pager.nextKnown && page.identities.length >= 500 || seenInvoices.size < expected) throw new Error("Luca son sayfa veya toplam fatura sayısı doğrulanamadı.");
      // 2.8.462: Luca'nin sunucu tarafinda indiremedigi (hatali/bayat) bir fatura
      // tum indirmeyi iptal etmesin. Basarili inen faturalar dogrulandi ve
      // kaydedilir; indirilemeyenler failedInvoices olarak raporlanir.
      return { pages: pageCount, listed: seenInvoices.size, downloaded, bilinmeyenSayisi, ...(failed.length ? { failedInvoices: failed } : {}), ...(sadeceIptal ? { sonuclar } : {}) };
    }
    const sonParmakIzi = JSON.stringify(page.identities);
    await frame.evaluate(faturaSayfaEylemi, { menu, bas, bit, eylem: "next" });
    page = await read(sonParmakIzi);
  }
}

function modernZipYakala() {
  const original = window.topluFaturaZipIndir;
  const jq = window.$j || window.jQuery;
  if (typeof original !== "function" || typeof jq?.ajax !== "function") return false;
  const state = window.__mubisZipKap || (window.__mubisZipKap = { faz: "bekliyor", base64: "", boyut: 0, hata: "" });
  // 2.8.462: Luca'nin topluFaturaIndir() fonksiyonu fatura listesini TEK TEK
  // sunucuya hazirlatir (gib530/toplu_fatura_indir.jq), ancak hepsi bitince
  // topluFaturaZipIndir() cagirir. 64 fatura ~2 dk surdugu icin sabit ZIP
  // bekleme suresi dolup indirme "zaman asimi" ile iptal ediliyordu. Artik
  // hazirlik ilerlemesi state.hazirlik {toplam, tamam} olarak sayilir; web
  // tarafi ilerleme oldukca bekler.
  state.hazirlik = { toplam: 0, tamam: 0 };
  const hazirlikIslemi = (ayar) => {
    try {
      if (!/gib530\/toplu_fatura_indir\.jq/i.test(String(ayar?.url || ""))) return false;
      let data = ayar?.data;
      if (typeof data === "string") data = JSON.parse(data);
      return ((data?.params || data)?.islem) !== "toplu_zip_indir";
    } catch { return false; }
  };
  const hazirlikSend = (_e, _xhr, ayar) => {
    if (!hazirlikIslemi(ayar)) return;
    if (state.faz === "bekliyor") state.faz = "hazirlik";
    state.hazirlik.toplam = Math.max(state.hazirlik.toplam, state.hazirlik.tamam + 1);
  };
  const hazirlikDone = (_e, _xhr, ayar) => {
    if (!hazirlikIslemi(ayar)) return;
    state.hazirlik.tamam++;
    if (state.faz === "bekliyor" || state.faz === "hazirlik") state.faz = "hazirlik";
  };
  try { jq(document).off(".mubisHazirlik").on("ajaxSend.mubisHazirlik", hazirlikSend).on("ajaxComplete.mubisHazirlik", hazirlikDone); } catch { /* yoksay */ }
  // 2.8.462: Tekil hazirlik istekleri Luca sunucusunda hatali/bayat bir faturada
  // ~100 sn sonra hata donuyor; bazen istek yanitsiz kalabiliyor. Her hazirlik
  // istegine zaman asimi eklenir; hata/zaman asiminda Luca'nin kendi dongusu
  // devam etsin diye success({error}) cagrilir (topluFaturaIndir hata dalini
  // success icinde isler ve sonraki faturaya gecer).
  const asilAjax = jq.ajax;
  const ajaxZamanAsimli = function(options, ...rest) {
    try {
      if (hazirlikIslemi(options)) {
        const opts = { ...options };
        // 2.8.463: Saglikli fatura ~7 sn'de hazirlanir; Luca sunucusu hatali/
        // bayat faturada ~100 sn sonra hata donuyor. 25 sn'de vazgecilir
        // (150 sn * 6 hatali fatura = 15 dk bos bekleme demekti).
        if (!opts.timeout) opts.timeout = 25000;
        const asilBasari = opts.success;
        opts.error = function(xhr, text, error) {
          try { asilBasari?.call(this, { error: String(error || text || "indirme hatasi") }); } catch { /* yoksay */ }
        };
        return asilAjax.call(this, opts, ...rest);
      }
    } catch { /* yoksay */ }
    return asilAjax.call(this, options, ...rest);
  };
  jq.ajax = ajaxZamanAsimli;
  const restore = () => {
    if (window.topluFaturaZipIndir === wrapper) window.topluFaturaZipIndir = original;
    try { if (jq.ajax === ajaxZamanAsimli) jq.ajax = asilAjax; } catch { /* yoksay */ }
    try { jq(document).off(".mubisHazirlik"); } catch { /* yoksay */ }
  };
  const fail = (error) => { state.faz = "hata"; state.hata = String(error?.message || error || "Luca ZIP yanıtı okunamadı."); restore(); };
  const wrapper = function(...args) {
    // Hazirlik surerken (faz === "hazirlik") topluFaturaZipIndir cagrisi da yakalanmali.
    if (state.faz === "istek" || state.faz === "hazir" || state.faz === "hata") return;
    const ajax = jq.ajax;
    let intercepted = false;
    jq.ajax = function(options, ...rest) {
      const url = new URL(String(options?.url || ""), window.location.href);
      let data;
      try { data = typeof options.data === "string" ? JSON.parse(options.data) : options.data; } catch { throw new Error("Luca ZIP istek biçimi doğrulanamadı."); }
      if (url.origin !== window.location.origin || url.pathname.toLowerCase() !== "/luca/gib530/toplu_fatura_indir.jq" || (data?.params || data)?.islem !== "toplu_zip_indir") throw new Error("Luca ZIP istek hedefi doğrulanamadı.");
      intercepted = true;
      state.faz = "istek";
      return ajax.call(this, { ...options, success(response) {
        try {
          const zip = response?.data?.zip;
          if (typeof zip !== "string" || !zip.length) {
            if (!response?.error && response && Object.prototype.hasOwnProperty.call(response, "session")) throw new Error("Luca oturum bilgisi içeren beklenmeyen yanıt verdi; indirme durduruldu. Oturumu yeniden doğrulayın.");
            throw new Error(response?.error || "Luca ZIP verisi boş.");
          }
          const binary = window.atob(zip);
          if (binary.length < 4 || binary.charCodeAt(0) !== 0x50 || binary.charCodeAt(1) !== 0x4b) throw new Error("Luca yanıtı geçerli ZIP içermiyor.");
          state.base64 = zip;
          state.boyut = binary.length;
          state.faz = "hazir";
          window.Luca?.board?.("Seçilen faturalar başarıyla indirildi.", "success");
        } catch (error) { fail(error); } finally { restore(); }
      }, error(xhr, _text, error) { fail(error || `HTTP ${xhr?.status || "?"}`); } }, ...rest);
    };
    try { original.apply(this, args); if (!intercepted) fail("Luca ZIP isteği doğrulanamadı."); }
    catch (error) { fail(error); }
    finally { jq.ajax = ajax; }
  };
  window.topluFaturaZipIndir = wrapper;
  state.restoreModern = restore;
  return true;
}

module.exports = { faturaSayfaEylemi, arsiviDogrula, sayfalariIndir, modernZipYakala, iptalTakipSonucunuOku, iptalItirazSorgula };
