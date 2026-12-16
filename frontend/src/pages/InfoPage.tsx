import { Link } from 'react-router-dom'

const LINKS = [
  { label: 'Fakülte staj evrakları (EK-1, EK-1A, EK-2, EK-3)', href: 'https://mf.balikesir.edu.tr/staj-evraklari' },
  { label: 'Bölüm staj sayfası', href: 'https://ceng.balikesir.edu.tr/staj' },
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
        Bilgiler Bilgisayar Mühendisliği staj el kitabı ve BAÜN staj yönergesinden derlenmiştir. Çelişki olursa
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
          <li><strong>Yaz stajı:</strong> bütünleme sınavları bittikten sonra başlar (akademik takvime göre).</li>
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
          <li>Formu indir ya da sistemden doğrudan staj yerine e-postayla gönder. İşyeri kendi bölümünü imzalayıp kaşeler, sen öğrenci onayını imzalarsın.</li>
          <li>İmzalı formu taratıp yükle. Ücretliysen EK-2'yi doldur, sen ve firma imzalayın, taratıp yükle. Dönem içi stajda transkripti yükle. EK-3 satırını kontrol et ve gönder.</li>
          <li>Başvuru staj başlangıcından <strong>en geç 15, en erken 30 gün önce</strong> yapılmalıdır (form üzerinde 20 gün kuralı da yazar).</li>
          <li>Komisyon başvuruyu inceler: onaylar ya da düzeltme ister. Durumu bu sistemden ve e-postadan takip et.</li>
          <li>Onaylanan başvurular staj bürosuna toplu iletilir; komisyonun imzaladığı form sisteme yüklenir.</li>
          <li>Başlangıca 10 gün kala onay gelmediyse komisyonla iletişime geç.</li>
          <li>Başlangıca 3 gün kala e-Devlet'te <strong>4A İşe Giriş Çıkış Bildirimi</strong>ni kontrol et. SGK girişi yoksa staja başlama.</li>
          <li>Sigorta belgesi oluştuktan sonra OBS'deki staj bölümüne bilgileri gir.</li>
          <li>Staj boyunca defteri düzenli doldur; sicil fişini işyerine ver.</li>
          <li>Staj bitince en geç <strong>2 ay</strong> içinde defteri ve kapalı sicil fişi zarfını teslim et.</li>
        </ol>
      </section>

      <section className="card">
        <h2>Belgeler</h2>
        <table>
          <thead>
            <tr><th>Belge</th><th>Ne zaman</th><th>Nasıl</th></tr>
          </thead>
          <tbody>
            <tr><td>EK-1 / EK-1A Zorunlu Staj Kabul Formu</td><td>Başvuruda</td><td>Sistemde doldur (ya da boş resmi formu indirip kendin doldur), işyerine imzalat ve kaşelet, taratıp yükle</td></tr>
            <tr><td>EK-2 İşsizlik Fonu Katkısı Öğrenci ve İşveren Bilgi Formu</td><td>Başvuruda, yalnızca ücretli stajda (kamu kurumlarında gerekmez)</td><td>Sistemde doldur, öğrenci ve firma imzalasın (kaşeli), taratıp yükle. Staj bitince ücret dekontu mfstaj@balikesir.edu.tr'ye gönderilir</td></tr>
            <tr><td>EK-3 Staj ve İşsizlik Fonu Katkı Listesi</td><td>Başvuruda, herkes için</td><td>Sistem senin bilgilerinden otomatik oluşturur</td></tr>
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
          İşyeri ücret ödüyorsa EK-1'de "Ücret alıyor mu?" sorusu <strong>E</strong> işaretlenir ve EK-2 doldurulup öğrenci ile firma tarafından imzalanır. Böylece
          işyeri ödediği ücretin bir kısmını işsizlik fonundan geri alabilir.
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
