import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../App'
import { download } from '../api'
import './InfoPage.css'

const UPLOADS = 'https://baunwebapi.balikesir.edu.tr/uploads/'
const SGK_URL = 'https://www.turkiye.gov.tr/sosyal-guvenlik-4a-ise-giris-cikis-bildirgesi'
const BUREAU = 'mfstaj@balikesir.edu.tr'

const Ext = ({ href, children }: { href: string; children: ReactNode }) => (
  <a href={href} target="_blank" rel="noreferrer">{children}</a>
)
const BureauMail = () => <a href={'mailto:' + BUREAU}>{BUREAU}</a>

function Step({ title, when, children }: { title: string; when: string; children: ReactNode }) {
  return (
    <li>
      <div>
        <h3>{title}</h3>
        {children}
      </div>
      <div className="info-when">{when}</div>
    </li>
  )
}

const DownloadIcon = () => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14" /></svg>
)

/** Belge satırı: dosyası varsa sağda yalnızca indirme simgesi. file sitedeki dosyadır; boş resmî formlar girişle onDownload üzerinden iner. */
function DocRow({ name, note, file, onDownload }: { name: string; note: string; file?: string; onDownload?: () => void }) {
  const label = name + ' indir'
  return (
    <li>
      <div><strong>{name}</strong><span>{note}</span></div>
      {file && <a className="info-get" href={file} download title={label} aria-label={label}><DownloadIcon /></a>}
      {onDownload && <button type="button" className="info-get" title={label} aria-label={label} onClick={onDownload}><DownloadIcon /></button>}
    </li>
  )
}

/** Staj hakkında: süreç, belgeler ve sık sorulanlar. Kaynak: bölüm staj el kitabı, BAÜN staj yönergesi, resmî formlar. */
export default function InfoPage() {
  const { user } = useAuth()
  const [error, setError] = useState('')
  // Boş resmî formlar girişle iner; girişsiz ziyaretçiye simge gösterilmez.
  const blank = (kind: string, name: string) => user ? () => {
    setError('')
    download('/api/forms/blank/' + kind, name + '.pdf').catch(() => setError('Form indirilemedi. Biraz sonra yeniden dene.'))
  } : undefined

  return (
    <div className="info-page">
      <h1>Staj hakkında</h1>
      <p className="lead">Staj yerini bulmaktan defteri teslim etmeye kadar yapman gerekenler, sırasıyla.</p>

      <nav className="info-toc" aria-label="Bu sayfada">
        <a href="#adimlar">Adım adım staj</a>
        <a href="#belgeler">Belgeler ve formlar</a>
        <a href="#defter">Staj defteri nasıl hazırlanır?</a>
        <a href="#sorular">Sık sorulanlar</a>
        <a href="#iletisim">İletişim ve kaynaklar</a>
      </nav>

      <section className="card" id="adimlar">
        <h2>Adım adım staj</h2>
        <ol className="info-steps">
          <Step title="Staj yerini bul" when="Başvurudan önce">
            <p>Yeri sen bulursun. İşyerinde yazılım veya donanım alanında bilgisayar mühendisliği işi yapılmalı ve sorumlu bir mühendis çalışmalı. Uygun olup olmadığına staj komisyonu karar verir.</p>
          </Step>
          <Step title="Formu doldur ve imzalat" when="Yaz stajı başvuruları: 1 Haziran – 15 Temmuz. Dönem içi staj: her ayın 10'una kadar">
            <p><Link to="/basvuru/yeni">Yeni başvuru</Link>'da bilgilerini yaz, site resmî formu bu bilgilerle hazırlar. Formu indirip işyerine imzalat ve kaşelet, öğrenci bölümünü de kendin imzala.</p>
            <p>İmza ve kaşe ıslak olmalı. Fotoğraftan yapıştırılmış imza veya kaşe kabul edilmez.</p>
          </Step>
          <Step title="İmzalı formu yükle ve gönder" when="Staj başlamadan en az 15, en fazla 30 gün önce">
            <p>Formu tarat, başvuruna ekle, önizlemede kontrol et ve gönder. 10-14 gün kala gönderirsen site geç kaldığını belirtir. 10 günden az kaldıysa başvuru gönderilemez.</p>
          </Step>
          <Step title="Hoca onayını bekle" when="Başlangıca 10 gün kaldı ve onay gelmediyse komisyona yaz">
            <p>Hoca başvurunu onaylar ya da düzeltme ister. Sonuç hem buraya bildirim olarak hem de e-postana gelir. Düzeltme istenirse notu oku, düzeltip yeniden gönder.</p>
          </Step>
          <Step title="Formun aslını sekreterliğe ver" when="Onaydan sonra">
            <p>Islak imzalı ve kaşeli kabul formunun aslını bölüm sekreterliğine teslim et.</p>
          </Step>
          <Step title="Sigorta girişini kontrol et" when="Başlangıca 3 gün kala">
            <p>Onaydan sonra sigortanı fakülte yaptırır. e-Devlet'te <Ext href={SGK_URL}>4A işe giriş bildirgesi</Ext> sayfasından girişinin yapıldığını gör, sonra stajının bilgilerini <Ext href="https://obs.balikesir.edu.tr/">OBS</Ext>'deki staj bölümüne yaz.</p>
            <p className="note">Sigorta girişin görünmüyorsa staja başlama, hemen komisyona haber ver.</p>
          </Step>
          <Step title="Stajını yap, defterini günü gününe yaz" when="Staj boyunca">
            <p>Her iş günü için deftere en az bir sayfa yaz ve sayfaları işyeri sorumlusuna imzalatıp kaşelet. Sicil fişini işyerine ver, staj sonunda onlar dolduracak.</p>
          </Step>
          <Step title="Defteri yükle, sicil fişini elden ver" when="Defter yükleme stajın bitimine 1 gün kala açılır. İkisi için de süre, stajı izleyen yarıyılın ilk 30 günü">
            <ul>
              <li><strong>Staj defteri:</strong> tek PDF olarak bu siteye yükle ve hocaya gönder. Kâğıt halini yalnızca hoca isterse verirsin.</li>
              <li><strong>Sicil fişi:</strong> işyerinin kaşeleyip kapattığı zarfı elden teslim et. Zarfın üstüne adını, öğrenci numaranı, bölümünü, işyerini ve staj tarihlerini yaz.</li>
            </ul>
            <p>Yaz stajında bu, güz yarıyılının ilk 30 günüdür. Geciken dosya kabul edilmez. Son günün, başvurunun sayfasında yazar. Komisyon farklı bir son gün duyurursa o tarih geçerlidir.</p>
          </Step>
          <Step title="Sonucu bekle" when="Teslimden sonra">
            <p>Hoca defteri ve sicil fişini inceler. Defterde düzeltme isterse yenisini yüklersin. Onaylanınca stajın <Link to="/">Stajlarım</Link> sayfasında "Tamamlandı" olur.</p>
            <p>Sonuca itirazın varsa, açıklandıktan sonra 5 iş günü içinde bölüm başkanlığına dilekçe ver.</p>
          </Step>
        </ol>
      </section>

      <section className="card" id="belgeler">
        <h2>Belgeler ve formlar</h2>
        <p className="section-note">EK-1, EK-1A ve EK-2'yi başvururken site senin bilgilerinle doldurur. {user ? 'Boş halleri bakmak isteyenler için.' : 'Boş hallerini giriş yapınca indirebilirsin.'}</p>
        {error && <p className="error" role="alert">{error}</p>}

        <h3>Başvururken</h3>
        <ul className="info-docs">
          <DocRow name="EK-1 Staj Kabul Formu" note="Yaz stajı için. İşyeri ve sen imzalarsınız." onDownload={blank('ek1', 'EK-1 Zorunlu Yaz Stajı Kabul Formu')} />
          <DocRow name="EK-1A Staj Kabul Formu" note="Dönem içi staj için, EK-1'in yerine." onDownload={blank('ek1a', 'EK-1A Dönem İçi Staj Kabul Formu')} />
          <DocRow name="Transkript" note="Yalnızca dönem içi stajda. OBS'den e-imzalı ya da ıslak imzalı al." />
          <DocRow name="EK-2 İşsizlik Fonu Bilgi Formu" note="Yalnızca ücretli stajda. Kamu kurumlarında gerekmez." onDownload={blank('ek2', 'EK-2 İşsizlik Fonu Katkısı Bilgi Formu')} />
          <DocRow name="EK-3 İşsizlik Fonu Listesi" note="Ayrı bir dosya hazırlamazsın. Site oluşturur, sen başvuruda kontrol edersin." />
          <DocRow name="Staj zorunluluk belgesi" note="İşyeri stajının zorunlu olduğunu gösteren bir yazı isterse." file="/ornekler/staj-zorunluluk-belgesi.pdf" />
        </ul>

        <h3>Staj sırasında ve sonunda</h3>
        <ul className="info-docs">
          <DocRow name="Staj defteri kapağı" note="Defterin ilk sayfası." file="/ornekler/staj-defteri-kapagi.docx" />
          <DocRow name="Staj defteri sayfası" note="Her iş günü için en az bir tane." file="/ornekler/staj-defteri-sayfasi.docx" />
          <DocRow name="Staj sicil fişi" note="İşyeri doldurur, kaşeler ve kapalı zarfa koyar." file="/ornekler/staj-sicil-fisi.docx" />
        </ul>
      </section>

      <section className="card" id="defter">
        <h2>Staj defteri nasıl hazırlanır?</h2>
        <ul>
          <li>Yukarıdaki kapak ve sayfa şablonlarını kullan. Yazı 12 punto olsun; Arial, Calibri, Tahoma veya Times New Roman seçebilirsin.</li>
          <li>O gün ne yaptığını teknik ayrıntısıyla anlat. Fotoğraf, ekran görüntüsü ve kod ekleyebilirsin.</li>
          <li>Her sayfada işyeri sorumlusunun imzası ve kaşesi bulunsun.</li>
          <li>En az 10 dakikalık bir staj videosu (vlog) hazırla. İlk, orta ve son günden, işyerinin izin verdiği yerlerde çekilmiş bölümler olsun.</li>
          <li>Videoyu YouTube gibi bir siteye yükle. Bağlantısını ve karekodunu defterin son sayfasına koy.</li>
        </ul>
      </section>

      <section className="card info-faq" id="sorular">
        <h2>Sık sorulanlar</h2>
        <details>
          <summary>Kaç staj yapacağım, ne zaman yapmalıyım?</summary>
          <p>Her biri 20 iş günü olan 2 staj, toplam 40 iş günü. En uygun zaman 2. ve 3. sınıftan sonraki yazdır; şartları sağlarsan dönem içinde ya da 4. sınıftan sonra da yapabilirsin.</p>
        </details>
        <details>
          <summary>20 iş günü nasıl hesaplanır?</summary>
          <ul>
            <li>Hafta 5 iş günü sayılır. Resmî tatiller sayılmaz, arife yarım gündür.</li>
            <li>İşyeri cumartesi çalışıyorsa cumartesi de sayılabilir. Bunu başvuruda işaretle, sicil fişinde de yazsın.</li>
            <li>Özel bir durum yoksa staj pazartesi başlar.</li>
            <li>Başvuruda başlangıç tarihini ve gün sayısını yazınca site bitiş tarihini hesaplar.</li>
          </ul>
        </details>
        <details>
          <summary>Yaz stajına en erken ne zaman başlayabilirim?</summary>
          <p>Bütünleme sınavları bittikten sonra. Sınav tarihleri <Link to="/takvim">Akademik takvim</Link> sayfasında.</p>
        </details>
        <details>
          <summary>1 Haziran – 15 Temmuz dışında başvurabilir miyim?</summary>
          <p>Site başvurunu engellemez, yalnızca uyarı gösterir. Kararı staj komisyonu verir.</p>
        </details>
        <details>
          <summary>Dönem içinde staj yapabilir miyim?</summary>
          <p>Evet, haftada en az 3 gün olmak üzere. Staj günlerinde devam zorunluluğu olan dersin olmamalı ve staj sınav haftalarına denk gelmemeli.</p>
        </details>
        <details>
          <summary>Derslerim bitti, yalnızca stajım kaldı. Ne zaman yapabilirim?</summary>
          <p>Yıl boyunca yapabilirsin. Bütün dersleri almış ama FF'i olan ve devam zorunluluğu kalmamış öğrenciler de sınav dönemleri dışında yapabilir.</p>
        </details>
        <details>
          <summary>İşyeri bana ücret ödeyecek. Ne değişir?</summary>
          <p>Başvuruda ücret aldığını işaretle. Site EK-2 formunu da ister; onu hem sen hem firma imzalar, firma kaşeler. Staj bitince ücretin ödendiğini gösteren banka dekontunu sen ya da firma <BureauMail /> adresine gönderir. Dekont gelmezse firma devlet katkısını alamaz.</p>
        </details>
        <details>
          <summary>Yurt dışında staj yaparsam?</summary>
          <p>Fakülte SGK girişi istemez, bölüm onayı yeterlidir. Sigortanı kendi imkânlarınla yaptırırsın.</p>
        </details>
        <details>
          <summary>Staj tarihim değişti ya da vazgeçtim. Ne yapmalıyım?</summary>
          <p>Başvurunun sayfasındaki "Değişiklik iste" ya da "Stajı iptal et" butonundan talep aç, kararı komisyon verir. En az 5 gün önceden dilekçeyle <BureauMail /> adresine de bildir.</p>
          <p>Değişiklik kabul edilirse yeni formu imzalatıp başvurunu yeniden gönderirsin. Yeni onay gelmeden staja başlama. Formda yazan gün sayısından fazla staj yapamazsın.</p>
        </details>
        <details>
          <summary>Staj sırasında sağlık raporu alırsam?</summary>
          <p>Raporu aldığın gün başvurunun sayfasındaki "Sağlık raporu bildir" butonundan tarihlerini ve dosyasını gönder. Raporu <BureauMail /> adresine de sen ilet. Komisyon kabul ederse raporlu iş günleri stajdan sayılmaz, eksik kalan günleri sonra tamamlarsın.</p>
        </details>
      </section>

      <section className="card" id="iletisim">
        <h2>İletişim ve kaynaklar</h2>
        <p>Sigorta ve ücret işlemleri için fakülte staj bürosuna yaz: <BureauMail /></p>
        <ul>
          <li><Ext href={UPLOADS + '1777569601865.pdf'}>Bölümün staj el kitabı (PDF)</Ext></li>
          <li><Ext href={UPLOADS + '1737451478850.pdf'}>Staj yönergesi (PDF)</Ext></li>
          <li><Ext href="https://ceng.balikesir.edu.tr/staj">Bölümün staj sayfası</Ext></li>
          <li><Ext href="https://mf.balikesir.edu.tr/staj-evraklari">Fakültenin staj evrakları sayfası</Ext></li>
        </ul>
        <p className="muted small">Bu sayfa yukarıdaki kaynaklardan derlendi. Bir çelişki görürsen resmî belgeler ve komisyonun duyuruları geçerlidir.</p>
        {!user && <p className="muted small">Ders projesidir, Balıkesir Üniversitesi'nin resmî sitesi değildir.</p>}
      </section>
    </div>
  )
}
