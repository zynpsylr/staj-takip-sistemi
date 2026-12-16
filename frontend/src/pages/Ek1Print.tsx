import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { api, type Application } from '../api'

const COUNTED = ['onaylandi', 'buroya_gonderildi', 'imzali_belge_yuklendi', 'defter_bekleniyor', 'defter_incelemede',
  'defter_duzeltme_istendi', 'staj_onaylandi', 'aktarildi']

const d = (iso: string | null | undefined) => (iso ? iso.split('-').reverse().join('-') : '')
const eh = (v: boolean | null | undefined) => (v ? 'E' : 'H')

/**
 * Resmi EK-1 / EK-1A "Zorunlu Staj Kabul Formu"nun (KDYS.FR.0296) öğrencinin
 * bilgileriyle doldurulmuş, yazdırılabilir kopyası. İmza ve kaşe alanları boş kalır.
 */
export default function Ek1Print() {
  const { id } = useParams()
  const [app, setApp] = useState<Application | null>(null)
  const [previous, setPrevious] = useState('')

  useEffect(() => {
    api<Application>(`/api/applications/${id}`).then(setApp)
    api<Application[]>('/api/applications').then((all) => {
      const prev = all.filter((a) => String(a.id) !== id && COUNTED.includes(a.status))
      setPrevious(prev.map((a) => `${a.work_days} gün (${a.kind === 'yaz' ? 'yaz' : 'dönem içi'})`).join(', ') || 'Yok')
    })
  }, [id])

  if (!app) return <p className="center">Yükleniyor…</p>

  return (
    <div className="print-page">
      <div className="print-bar no-print">
        <span>Formu kontrol et, sonra 2 nüsha yazdır. İmza ve kaşe alanlarını boş bırak.</span>
        <button onClick={() => window.print()}>Yazdır / PDF olarak kaydet</button>
      </div>
      <Ek1Sheet app={app} previous={previous} />
    </div>
  )
}

/** EK-1 formunun kendisi; hem yazdırma sayfasında hem hocanın belge görüntüleyicisinde kullanılır. */
export function Ek1Sheet({ app, previous }: { app: Application; previous: string }) {
  const yaz = app.kind === 'yaz'
  return (
      <article className="ek1">
        <table className="ek1-head">
          <tbody>
            <tr>
              <td rowSpan={5} className="ek1-title">
                T.C.<br />BALIKESİR ÜNİVERSİTESİ<br />MÜHENDİSLİK FAKÜLTESİ<br />
                <strong>ZORUNLU STAJ KABUL FORMU ({yaz ? 'Yaz stajı' : 'Dönem İçi'})</strong>
              </td>
              <td>Doküman No</td><td>{yaz ? 'KDYS.FR.0296' : 'KDYS.FR.0297'}</td>
            </tr>
            <tr><td>İlk Yayın Tarihi</td><td>19.03.2025</td></tr>
            <tr><td>Revizyon Tarihi</td><td></td></tr>
            <tr><td>Revizyon No</td><td>00</td></tr>
            <tr><td>Sayfa No</td><td>1/1</td></tr>
          </tbody>
        </table>
        <div className="ek1-no">{yaz ? 'EK-1' : 'EK-1A'}</div>
        <h4>İLGİLİ MAKAMA</h4>
        <p className="ek1-intro">
          {app.department} Bölümünde öğrenim gören aşağıda kimlik bilgileri verilen öğrencimizin mezun olabilmesi için
          staj yapma zorunluluğu vardır. İş kazası ve meslek hastalığı risklerine karşı 6111 ve 5510 sayılı yasa
          gereğince öğrencimizin staj yapacağı gün sayısı kadar SGK primleri Fakültemizce yatırılacaktır.
          Kurumunuzca/İşletmenizce öğrencimize staj süresince göstereceğiniz ilgi için teşekkür eder çalışmalarınızda
          başarılar dilerim.
        </p>

        <table className="ek1-grid">
          <tbody>
            <tr><th colSpan={4} className="sec">ÖĞRENCİNİN</th></tr>
            <tr><th>T.C. Kimlik No / Uyruğu</th><td>{app.tc_no} / T.C.</td>
              <th rowSpan={3}>Daha önce kabul edilen staj gün sayıları ve türleri</th><td rowSpan={3}>{previous}</td></tr>
            <tr><th>Adı Soyadı</th><td>{app.full_name}</td></tr>
            <tr><th>Doğum Tarihi (Gün-Ay-Yıl)</th><td>{d(app.birth_date)}</td></tr>
            <tr><th>Öğrenci Numarası</th><td>{app.student_no}</td><th>E-Posta Adresi / Telefon No</th><td>{app.email} / {app.phone}</td></tr>

            <tr><th colSpan={4} className="sec">STAJ YAPILAN YERİN</th></tr>
            <tr><th>Adı</th><td>{app.company_name}</td>
              <th>Yurtdışı stajı mı? (E/H)<div className="tiny">(E ise öğrenci kendi imkanlarıyla SGK yaptırır)</div></th><td>{eh(app.abroad)}</td></tr>
            <tr><th>Faaliyet Alanı</th><td>{app.company_field}</td><th>Staj Başlama Tarihi</th><td>{d(app.start_date)}</td></tr>
            <tr><th>Telefon No</th><td>{app.company_contact_phone}</td><th>Staj Bitiş Tarihi</th><td>{d(app.end_date)}</td></tr>
            <tr><th>Faks No</th><td>{app.company_fax}</td><th>Yapacağı Staj Türü ve Gün Sayısı</th>
              <td>{yaz ? 'Yaz stajı' : 'Dönem içi staj'}, {app.work_days} iş günü</td></tr>
            <tr><th>E-Posta Adresi</th><td>{app.company_email}</td><th>Cumartesi günü çalışılıyor mu? (E/H)</th><td>{eh(app.saturday_included)}</td></tr>
            <tr><th>Çalışan Sayısı</th><td>{app.company_staff_count}</td><th rowSpan={2}>Ücret alıyor mu? (E/H) (**)</th><td rowSpan={2}>{eh(app.paid)}</td></tr>
            <tr><th>Mühendis Sayısı (alan belirtilmesi)</th><td>{app.engineer_info}</td></tr>

            <tr><th colSpan={4} className="sec">İŞVEREN VEYA YETKİLİNİN</th></tr>
            <tr><th>Adı Soyadı</th><td>{app.supervisor_name}</td><th rowSpan={4}>İmza / Kaşe</th><td rowSpan={4} className="sign"></td></tr>
            <tr><th>Görev Unvanı</th><td>{app.supervisor_title}</td></tr>
            <tr><th>E-Posta Adresi</th><td>{app.supervisor_email}</td></tr>
            <tr><th>Telefon No</th><td>{app.supervisor_phone}</td></tr>
            {!yaz && (
              <>
                <tr><th colSpan={4} className="sec">YENİ YÖNERGE GEREĞİ DÖNEM İÇİNDE YAPILACAK STAJ GÜNLERİNİ İŞARETLEYİNİZ. (madde-6-c)</th></tr>
                <tr>
                  <td colSpan={4} className="weekday-row">
                    {['Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'].map((g, i) => (
                      <span key={g} className="wd">{g} <span className="box">{app.weekdays?.includes(i) ? 'X' : ''}</span></span>
                    ))}
                  </td>
                </tr>
                <tr>
                  <td colSpan={4} className="tiny">
                    Staj Dönemi Madde 6- (Değişen Madde S.30.12.2021) (1) Stajların yarıyıl veya yaz tatiline rastlayan
                    aylarda yapılması esastır. Bununla beraber, aşağıdaki hususlar dikkate alınarak staj dönemleri belirlenir.
                    c) Staj, aynı süreli ve haftalık üç günden az olmamak şartıyla eğitim ve öğretim dönemi, yaz okulu ve
                    genel sınav dönemlerinde de yaptırılabilir.
                  </td>
                </tr>
              </>
            )}
          </tbody>
        </table>

        <table className="ek1-approve">
          <tbody>
            <tr>
              <td>
                <strong>ÖĞRENCİNİN ONAYI</strong>
                <p>
                  Stajımın başlangıç ve bitiş tarihlerinin değişmesi veya stajdan vazgeçmem halinde vb. en az (5) gün
                  önceden dilekçe ile ilgili Fakülteye “mfstaj@balikesir.edu.tr” bilgi vereceğimi, aksi halde 5510 sayılı
                  kanun gereği doğacak cezai yükümlükleri kabul ettiğimi taahhüt ederim. Belge üzerindeki bilgilerin doğru
                  olduğunu bildirir, staj yapacağım firmanın iş yeri kurallarına uyacağımı, öğrencilik sıfatına yakışmayan
                  hiçbir eylem ve fiilde bulunmayacağıma, üniversitem ve fakültem adına iyi bir çalışma sergileyeceğimi arz
                  ederim.
                </p>
                <div className="sign-line"><span>Tarih:</span><span>İmza:</span></div>
              </td>
              <td>
                <strong>BÖLÜM STAJ KOMİSYON YETKİLİSİ ONAYI</strong>
                <p>Adı:</p>
                <p>Soyadı:</p>
                <div className="sign-line"><span>Tarih:</span><span>İmza:</span></div>
              </td>
            </tr>
          </tbody>
        </table>

        <div className="ek1-notes">
          <p>
            NOT: 1- Öğrenci, staj kabul formunu staj yapacağı iş yerindeki yetkiliye onaylatarak, Bölüm Web sayfasında
            belirtilen kurallara göre staj başlangıç tarihinden yirmi (20) gün önce teslim eder. Staj formlarını
            belirtilen süre içerisinde teslim etmeyen öğrenciler Staj yapamaz.
          </p>
          <p>2- Staj yapacak öğrenci Staj Kabul Formunda belirttiği gün sayısından fazla staj yapamaz.</p>
          <p>
            (**) Ücret Alıyor mu? (Öğrenci, staj süresince firma tarafından ücret alıyorsa ve firma verdiği ücretinin bir
            kısmını devletten isteyecek ise EK-2 STAJ ÜCRETLERİNE İŞSİZLİK FONU KATKISI BİLGİ FORMU doldurulur staj
            bitiminde dekontla birlikte) mfstaj@balikesir.edu.tr adresine e posta atar.
          </p>
          <p>3- Bilgisayar ortamında 2 nüsha doldurulacaktır. Her staj türü için ayrı ayrı düzenlenecektir.</p>
        </div>
      </article>
  )
}
