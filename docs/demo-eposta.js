// Yayındaki demonun hesap e-postalarını Gmail'den gönderir (Google Apps Script). Kurulum: demo-eposta.md
// Yalnızca öğrenci numaralı okul adreslerine ve günde en fazla GUNLUK_SINIR e-posta gönderir.
const ALICI = /^\d{9,12}@ogr\.balikesir\.edu\.tr$/;
const GUNLUK_SINIR = 50;

function doPost(e) {
  const lock = LockService.getScriptLock();
  try {
    if (!lock.tryLock(10000)) return cevap(false, 'mesgul');
    const m = JSON.parse(e.postData.contents);
    if (!ALICI.test(m.to)) return cevap(false, 'alici_uygun_degil');
    if (!m.subject || !m.body) return cevap(false, 'eksik_bilgi');

    const kayit = PropertiesService.getScriptProperties();
    const gun = Utilities.formatDate(new Date(), 'Europe/Istanbul', 'yyyy-MM-dd');
    const sayi = kayit.getProperty('gun') === gun ? Number(kayit.getProperty('sayi')) : 0;
    if (sayi >= GUNLUK_SINIR) return cevap(false, 'gunluk_sinir');

    MailApp.sendEmail({ to: m.to, subject: String(m.subject), body: String(m.body), name: 'Staj Takip Sistemi' });
    kayit.setProperties({ gun: gun, sayi: String(sayi + 1) });
    return cevap(true);
  } catch (hata) {
    console.error(hata);
    return cevap(false, 'google_hatasi', String(hata));
  } finally {
    lock.releaseLock();
  }
}

// neden: site günlüğünde görünür; adres ve bağlantı yazılmaz
function cevap(ok, neden, ayrinti) {
  if (!ok) console.warn('Gönderilmedi: ' + neden);
  const gizli = (ayrinti || '').replace(/\S+@\S+|\w+:\/\/\S+/g, '***').slice(0, 150);
  return ContentService.createTextOutput(JSON.stringify({ ok: ok, neden: neden || '', ayrinti: gizli })).setMimeType(ContentService.MimeType.JSON);
}

// Kurulumda bir kez çalıştırılır: Google e-posta gönderme iznini sorar, kendi adresine deneme gönderir.
function dene() {
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'Staj sitesi denemesi', 'E-posta gönderimi çalışıyor.');
}
