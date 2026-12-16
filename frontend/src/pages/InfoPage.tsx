import { Link } from 'react-router-dom'

const LINKS = [
  { label: 'Fakülte staj evrakları (EK-1, EK-1A, EK-2, EK-3)', href: 'https://mf.balikesir.edu.tr/staj-evraklari' },
  { label: 'Bölüm staj sayfası', href: 'https://ceng.balikesir.edu.tr/staj' },
  { label: 'Bölümün staj süreci (17 adım)', href: 'https://civa.gen.tr/ceng_staj/staj_sureci.html' },
  { label: 'Staj işlemleri sunumu (bölüm)', href: 'https://baunwebapi.balikesir.edu.tr/uploads/1777569601865.pdf' },
  { label: 'Akademik takvim (ÖİDB)', href: 'https://oidb.balikesir.edu.tr/akademik-takvim' },
  { label: 'Staj zorunluluk belgesi (işyeri isterse)', href: 'https://baunwebapi.balikesir.edu.tr/uploads/1737451599930.pdf' },
  { label: 'Staj defteri kapağı şablonu', href: 'https://baunwebapi.balikesir.edu.tr/uploads/1737451725959.docx' },
  { label: 'Staj defteri sayfa şablonu', href: 'https://baunwebapi.balikesir.edu.tr/uploads/1737451849741.docx' },
]

/** Staj hakkında bilgiler: bölüm staj el kitabı ve BAÜN staj yönergesinden derlenmiştir. */
export default function InfoPage() {
  return (
    <div className="info-page">
      <h1>Staj hakkında</h1>
      <p className="muted">
        Bilgiler Bilgisayar Mühendisliği staj sayfası, bölümün staj süreci sayfası, staj işlemleri sunumu, fakülte staj evrakları ve BAÜN staj yönergesinden derlenmiştir. Çelişki olursa
        resmi belgeler geçerlidir.
      </p>

      <section className="card">
        <h2>Süre</h2>
        <ul>
          <li>Toplam zorunlu staj <strong>40 iş günü</strong>dür. Gönüllü staj yoktur.</li>
          <li>İki staj yapılır: aynı yerde 40 gün ya da farklı yer veya yıllarda <strong>20 + 20</strong> gün. 2., 3. veya 4. sınıfta yapılabilir.</li>
          <li>Hafta 5 iş günü sayılır. İşyeri cumartesi çalışıyorsa cumartesi de iş günüdür (sicil fişinde belirtilmeli).</li>
          <li>Resmi tatiller sayılmaz; arife günü yarım gün sayılır. Eksik kalan gün sonraki haftada tamamlanır. Bir gün fazla olabilir, eksik olamaz.</li>
          <li>Staj olağanüstü bir durum yoksa <strong>pazartesi</strong> başlar.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Ne zaman staj yapılabilir?</h2>
        <ul>
          <li><strong>Yaz stajı:</strong> bütünleme sınavları bittikten sonra başlar. Tarihler için <Link to="/takvim">Akademik takvim</Link> sayfasına bak.</li>
          <li><strong>Başvuru dönemi:</strong> yaz stajı için 1 Haziran – 15 Temmuz; dönem içi staj için her ayın 10'una kadar.</li>
          <li><strong>Dönem içi staj:</strong> haftada en az 3 gün, devam zorunluluğu olan dersin bulunmadığı günlerde.</li>
          <li>Sadece stajı kalmış mezun durumundaki öğrenciler yıl boyunca staj yapabilir. FF'li dersleri olanlar sınav takvimleri dışında yapabilir.</li>
          <li>İşyerinde bilgisayar mühendisliği faaliyeti ve sorumlu bir mühendis bulunmalıdır. Uygunluğa staj komisyonu karar verir.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Adım adım süreç</h2>
        <ol className="steps">
          <li>Staj yerini bul (sorumluluk öğrencidedir).</li>
          <li>Bu sistemde <Link to="/basvuru/yeni">Yeni başvuru</Link> aç ve EK-1 (dönem içi için EK-1A) formunu doldur.</li>
          <li>Formları doğrudan ekrandaki resmi PDF'in üzerinde doldur; yazdıkların taslak olarak kendiliğinden kaydedilir. Formu indir ya da sistemden staj yerine e-postayla gönder.</li>
          <li>İşyeri kendi bölümünü <strong>ıslak imza ve ıslak kaşe</strong> ile onaylar, sen öğrenci onayını imzalarsın. Fotoğraftan yapıştırılmış imza ya da kaşe kabul edilmez.</li>
          <li>İmzalı EK-1/EK-1A ve EK-2'yi taratıp yükle. Dönem içi stajda transkripti yükle. EK-3 satırını kontrol et ve gönder.</li>
          <li>Başvuru staj başlangıcından <strong>en geç 15, en erken 30 gün önce</strong> yapılmalıdır (form üzerinde 20 gün kuralı da yazar).</li>
          <li>Komisyon başvuruyu inceler: onaylar ya da düzeltme ister. Durumu bu sistemden ve e-postadan takip et.</li>
          <li>Onaylanan başvurular staj bürosuna toplu iletilir; komisyonun imzaladığı form sisteme yüklenir.</li>
          <li>Başlangıca 10 gün kala onay gelmediyse komisyonla iletişime geç.</li>
          <li>Başlangıca 3 gün kala e-Devlet'te <strong>4A İşe Giriş Çıkış Bildirimi</strong>ni kontrol et. SGK girişi yoksa staja başlama.</li>
          <li>Sigorta belgesi oluştuktan sonra OBS'deki staj bölümüne bilgileri gir.</li>
          <li>Staj boyunca defteri düzenli doldur; sicil fişini işyerine ver.</li>
          <li>Staj defterini PDF olarak bölümün Teams ekibine yükle (ekip kodu bölüm staj sayfasında). Sicil fişini kaşeli, kapalı zarfla elden teslim et.</li>
          <li>Teslim süresi: yaz stajında okulların açılmasından sonraki <strong>1 ay</strong> içinde (2026 yaz stajı evrakları için son gün <strong>30 Ekim 2026</strong>), dönem içi stajda stajın bitişinden sonraki 1 ay içinde.</li>
        </ol>
      </section>

      <section className="card">
        <h2>Belgeler</h2>
        <table>
          <thead>
            <tr><th>Belge</th><th>Ne zaman</th><th>Nasıl</th></tr>
          </thead>
          <tbody>
            <tr><td>EK-1 (yaz, KDYS.FR.0400) / EK-1A (dönem içi, KDYS.FR.0398) Zorunlu Staj Kabul Formu</td><td>Başvuruda</td><td>Sistemde PDF üzerinde doldur (ya da boş resmi formu indirip kendin doldur), işyerine ıslak imza ve kaşeyle onaylat, taratıp yükle</td></tr>
            <tr><td>EK-2 İşsizlik Fonu Katkısı Öğrenci ve İşveren Bilgi Formu (KDYS.FR.0298 Rev.01)</td><td>Başvuruda, herkes için (bölümün staj işlemleri sunumunda EK-1 ve EK-3 ile birlikte istenir)</td><td>Sistemde PDF üzerinde doldur, öğrenci ve firma imzalasın (kaşeli), taratıp yükle. Ücretli stajda staj bitince ücret dekontu mfstaj@balikesir.edu.tr'ye gönderilir</td></tr>
            <tr><td>EK-3 Staj ve İşsizlik Fonu Katkı Listesi</td><td>Başvuruda, herkes için</td><td>Sistem senin bilgilerinden Excel satırını oluşturur; kontrol edip düzeltebilirsin</td></tr>
            <tr><td>Transkript</td><td>Başvuruda, yalnızca dönem içi stajda</td><td>OBS'den e-imzalı ya da ıslak imzalı al, yükle</td></tr>
            <tr><td>Staj defteri</td><td>Staj bitince</td><td>Her gün için en az 1 sayfa, her sayfa işyerince imzalı ve kaşeli, 12 punto</td></tr>
            <tr><td>Staj sicil fişi</td><td>Staj bitince</td><td>İşyeri doldurur, kaşeli/mühürlü kapalı zarfla teslim edilir</td></tr>
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Staj defteri ve vlog</h2>
        <ul>
          <li>Kapak ve sayfa şablonlarını kullan. Arial, Calibri, Tahoma veya Times New Roman, 12 punto.</li>
          <li>Fotoğraf, ekran görüntüsü ve kod eklenebilir.</li>
          <li>En az <strong>10 dakikalık</strong> bir staj vlog'u hazırla: ilk, orta ve son günden, işyerinde çekilmiş parçalar.</li>
          <li>Videoyu YouTube gibi bir yere yükle; bağlantıyı hem yazı hem karekod olarak defterin son sayfasına ekle.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Ücretli staj</h2>
        <p>
          İşyeri ücret ödüyorsa EK-1'de "Ücret alıyor mu?" sorusu <strong>E</strong> işaretlenir ve EK-2'de firmanın vergi, SGK ve banka bilgileri eksiksiz doldurulur. Böylece
          işyeri ödediği ücretin bir kısmını işsizlik fonundan geri alabilir. Kamu kurumlarında bu katkı alınmaz.
        </p>
      </section>

      <section className="card">
        <h2>Sık yapılan hatalar</h2>
        <ul>
          <li>Pazartesi olmayan başlangıç tarihi, resmi tatillerin unutulması, eksik gün.</li>
          <li>İmzası veya kaşesi eksik EK-1, okunmayan tarama.</li>
          <li>Formdaki gün sayısından fazla staj yapmak (yapılamaz).</li>
          <li>Tarih değişikliğini en az 5 gün önceden mfstaj@balikesir.edu.tr'ye bildirmemek.</li>
          <li>Yurt dışı stajda SGK girişi gerekmez; bölüm onayı yeterlidir.</li>
        </ul>
      </section>

      <section className="card">
        <h2>Resmi belgeler ve iletişim</h2>
        <ul>
          {LINKS.map((l) => (
            <li key={l.href}><a href={l.href} target="_blank" rel="noreferrer">{l.label}</a></li>
          ))}
        </ul>
        <p>Fakülte staj bürosu: <a href="mailto:mfstaj@balikesir.edu.tr">mfstaj@balikesir.edu.tr</a></p>
      </section>
    </div>
  )
}
