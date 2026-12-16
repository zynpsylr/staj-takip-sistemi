import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, type Application } from '../api'

const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('/') : '')

/**
 * Resmi EK-2 "Staj Ücretlerine İşsizlik Fonu Katkısı Öğrenci ve İşveren Bilgi Formu"nun
 * (KDYS.FR.0298) doldurulmuş, yazdırılabilir kopyası. Öğrenci ve firma imza/kaşe alanları boş kalır.
 */
export default function Ek2Print() {
  const { id } = useParams()
  const [app, setApp] = useState<Application | null>(null)
  useEffect(() => {
    api<Application>(`/api/applications/${id}`).then(setApp)
  }, [id])
  if (!app) return <p className="center">Yükleniyor…</p>
  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <span>Formu yazdır; sen ve firma yetkilisi imzalayın, firma kaşe bassın.</span>
        <button onClick={() => window.print()}>Yazdır / PDF olarak kaydet</button>
      </div>
      <Ek2Sheet app={app} />
    </div>
  )
}

export function Ek2Sheet({ app }: { app: Application }) {
  return (
    <article className="ek1">
      <table className="ek1-head">
        <tbody>
          <tr>
            <td rowSpan={5} className="ek1-title">
              T.C.<br />BALIKESİR ÜNİVERSİTESİ<br />MÜHENDİSLİK FAKÜLTESİ<br />
              <strong>STAJ ÜCRETLERİNE İŞSİZLİK FONU KATKISI<br />ÖĞRENCİ VE İŞVEREN BİLGİ FORMU</strong>
            </td>
            <td>Doküman No</td><td>KDYS.FR.0298</td>
          </tr>
          <tr><td>İlk Yayın Tarihi</td><td>19.03.2025</td></tr>
          <tr><td>Revizyon Tarihi</td><td></td></tr>
          <tr><td>Revizyon No</td><td>00</td></tr>
          <tr><td>Sayfa No</td><td>1/1</td></tr>
        </tbody>
      </table>
      <div className="ek1-no">EK-2</div>
      <p className="ek1-intro">
        3308 Sayılı Mesleki Eğitim Kanunun Geçici Madde 12 – (Ek: 2/12/2016 - 6764/48 md.): {d(app.start_date)} -{' '}
        {d(app.end_date)} staj tarihleri arasında uygulanmak üzere aday çırak ve çıraklar ile 18 inci madde hükümleri
        uyarınca işletmelerde mesleki eğitim gören, staj veya tamamlayıcı eğitime devam eden öğrencilere, 25 inci maddenin
        birinci fıkrası kapsamında yapılacak ödemeler asgari ücretin net tutarının yüzde otuzundan az olamaz. Ödenebilecek
        en az ücretin; yirmiden az personel çalıştıran işletmeler için üçte ikisi, yirmi ve üzerinde personel çalıştıran
        işletmeler için üçte biri, 25/8/1999 tarihli ve 4447 sayılı İşsizlik Sigortası Kanununun 53 üncü maddesinin üçüncü
        fıkrasının (B) bendinin (h) alt bendi için ayrılan tutardan Devlet katkısı olarak ödenir.
      </p>
      <p className="ek1-intro"><strong>Not:</strong> Kamu kurum ve kuruluşları bu kapsam dışındadır; Kamu kurum ve
        kuruluşlarında staj yapan öğrenciler için bu formun doldurulmasına gerek yoktur.</p>

      <table className="ek1-grid">
        <tbody>
          <tr><th colSpan={4} className="sec">ÖĞRENCİYE AİT BİLGİLER (Bilgisayar Ortamında doldurulacaktır)</th></tr>
          <tr><th>Adı Soyadı</th><td colSpan={3}>{app.full_name}</td></tr>
          <tr><th>T.C. Kimlik No</th><td colSpan={3}>{app.tc_no}</td></tr>
          <tr><th>Doğum Tarihi (Gün-Ay-Yıl)</th><td colSpan={3}>{d(app.birth_date)}</td></tr>
          <tr><th>Öğrenci No</th><td colSpan={3}>{app.student_no}</td></tr>
          <tr><th>Bölüm</th><td colSpan={3}>{app.department}</td></tr>
          <tr><th>Telefon ve E-Posta</th><td colSpan={3}>{app.phone} / {app.email}</td></tr>
          <tr>
            <td colSpan={2}>Staj karşılığında firmadan ücret talep etmekteyim.</td>
            <td colSpan={2} className="sign">Öğrenci Ad Soyad, İmza<br /><br />Tarih</td>
          </tr>
          <tr>
            <td colSpan={2}>Staj karşılığında öğrenciye ücret ödemesi yapıp Üniversitenizden ilgili kanuna göre hak talep etmekteyiz.</td>
            <td colSpan={2} className="sign">Firma Kaşe – Yetkili Ad Soyad, İmza<br /><br />Tarih</td>
          </tr>

          <tr><th colSpan={4} className="sec">İŞLETME VE ZORUNLU STAJA AİT BİLGİLER</th></tr>
          <tr><th>İşletme/Firma Vergi No</th><td colSpan={3}>{app.tax_no}</td></tr>
          <tr><th>Vergi Dairesi</th><td colSpan={3}>{app.tax_office}</td></tr>
          <tr><th>İşletme/Firma Adı</th><td colSpan={3}>{app.company_name}</td></tr>
          <tr><th>Çalışan Personel Kişi Sayısı</th><td>{app.company_staff_count}</td>
            <th>Tel/Fax</th><td>{app.company_contact_phone}{app.company_fax ? ` / ${app.company_fax}` : ''}</td></tr>
          <tr><th>Adres</th><td colSpan={3}>{app.company_address}</td></tr>
          <tr><th>Firma Banka / Şubesi Adı</th><td>{app.bank_name}</td><th>IBAN No</th><td>{app.iban}</td></tr>
          <tr><th>Stajyere Ödenecek Ücret</th><td colSpan={3}>{app.wage ? `${app.wage} TL` : 'TL (Rakamla)'}</td></tr>
          <tr><th>Staj Başlama Bitiş Tarihi</th><td colSpan={3}>{d(app.start_date)} - {d(app.end_date)}</td></tr>
          <tr><th>Toplam Staj Gün Sayısı</th><td colSpan={3}>{app.work_days}</td></tr>
          <tr>
            <td colSpan={2} className="sign">Stajyer Öğrenci Adı Soyadı İmza</td>
            <td colSpan={2} className="sign">Firma Kaşe İmza Tarih</td>
          </tr>
        </tbody>
      </table>
      <div className="ek1-notes">
        <p>
          NOT: - Bu form öğrenci ve firma tarafından karşılıklı imzalanarak, Staj bitiminde öğrenci veya firma tarafından
          söz konusu ödeme işlemleri için, öğrenciye ücret ödendiğine dair banka dekontunu mfstaj@balikesir.edu.tr adresine
          e-posta ulaştırılması ricası ile.
        </p>
        <p>- Dekont göndermeyen işyerlerine ödeme yapılamayacaktır.</p>
      </div>
    </article>
  )
}
