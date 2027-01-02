# Staj Takip Sistemi

Balıkesir Üniversitesi Bilgisayar Mühendisliği staj sürecini (başvuru, komisyon onayı, staj bürosuna
gönderim, defter ve sicil fişi) tek sistemde toplayan web uygulaması. Ders ödevi olarak geliştirilmektedir.

Yapay zeka yalnızca ön kontrol yapar ve uyarı üretir; her kararı staj komisyonu verir.

## Durum

| Faz | Kapsam | Durum |
| --- | --- | --- |
| 2 | Giriş, başvuru ve belge yükleme, 24 maddelik ön kontrol, komisyon onay/düzeltme, staj bürosuna toplu gönderim (EK-3 Excel), imzalı belge, bildirimler, akademik takvim | Tamam |
| 3 | YZ ile belge kontrolü (OpenAI), staj defteri yükleme ve özeti, sayfa bazlı red, sicil fişi, "Aktar" Excel'i | Sırada |
| 4 | Staj asistanı (RAG chatbot), staj bilgi sayfası | Asistan eklendi |

## Teknoloji

- **Arka uç:** Python 3.13, FastAPI, SQLAlchemy, PostgreSQL (testlerde SQLite)
- **Ön yüz:** React + TypeScript (Vite)
- **Kurulum:** Docker Compose
- **Staj asistanı:** LangChain (text splitter, OpenAI sohbet ve embedding), bellek içi vektör dizini

## Staj asistanı (RAG chatbot)

Kenar çubuğundaki **Staj asistanı** sayfası, `backend/app/assets/kaynaklar/` klasöründeki belgelere (staj
yönergesi, el kitabı, akademik takvim, EK formları, defter ve sicil şablonları) göre soru cevaplar.

1. Belgeler sayfa sayfa okunur (pypdf, python-docx, openpyxl) ve 1000 karakterlik parçalara bölünür.
2. Soruya en yakın parçalar anahtar kelime araması (BM25) ile, `AI_PROVIDER=openai` iken ayrıca embedding
   vektör araması ile bulunur; iki sıralama birleştirilir. Vektör dizini `data/rag_index.json` dosyasına
   yazılır ve belgeler değişmedikçe yeniden hesaplanmaz.
3. Model yalnızca bu parçalardan, `[1]` gibi kaynak göstererek Türkçe cevap yazar. Cevabın altında
   kaynak belge ve sayfa bağlantısı görünür.

`AI_PROVIDER=mock` iken (anahtar yok) asistan cevap yazmaz, en ilgili belge bölümlerini gösterir. Yeni
belge eklemek için dosyayı `kaynaklar` klasörüne koyup arka ucu yeniden başlatmak yeter.

Ücretsiz kullanım için Google Gemini'nin OpenAI uyumlu ucu kullanılabilir (anahtar: aistudio.google.com).
`backend/.env` içine:

```
AI_PROVIDER=openai
OPENAI_API_KEY=...
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
OPENAI_MODEL=gemini-3.5-flash-lite
RAG_EMBEDDING_MODEL=gemini-embedding-001
```

Ücretsiz katmanda gönderilen veriler Google tarafından ürün geliştirmek için kullanılabilir; öğrenci
asistanına kimlik, iletişim ve banka bilgileri gönderilmez.

## Hızlı başlangıç (Docker)

```bash
cp .env.example .env      # SECRET_KEY ve COMMISSION_EMAILS değerlerini düzenle
docker compose up --build
```

Uygulama http://localhost:8080 adresinde açılır.

## İnternette yayınlama (ücretsiz demo)

`render.yaml` ve kökteki `Dockerfile`, siteyi Render'ın ücretsiz planında tek bağlantıda yayınlar. Adımlar ve
sınırlar: [docs/yayinlama.md](docs/yayinlama.md). `PUBLIC_DEMO=true` iken staj bürosuna ve
hocaya e-posta gitmez, örnek kayıtlar açılışta oluşur; doğrulama ve şifre e-postaları için
[docs/demo-eposta.md](docs/demo-eposta.md); gerçek kullanımda kapalı olmalıdır.

## Geliştirme ortamı

```bash
# Arka uç
python3 -m venv .venv && . .venv/bin/activate
pip install -r backend/requirements.txt
cd backend
COMMISSION_EMAILS=hoca@balikesir.edu.tr uvicorn app.main:app --reload   # http://localhost:8000/docs

# Ön yüz (ayrı terminalde)
cd frontend && npm install && npm run dev                               # http://localhost:5173
```

`DATABASE_URL` verilmezse `backend/data/staj.db` SQLite dosyası kullanılır. SMTP ayarlanmadıysa giden
e-postalar (doğrulama bağlantısı dahil) `backend/data/outbox/` klasörüne `.eml` olarak yazılır. Kayıttan
sonra doğrulama bağlantısını oradan açabilirsin.

### Gerçek e-posta (ör. Gmail)

Bilgi işlemden okul SMTP hesabı alınana kadar bir Gmail hesabıyla gönderilebilir. Gmail hesabında
2 adımlı doğrulamayı aç, Google hesabı > Güvenlik > **Uygulama şifreleri** bölümünden 16 haneli şifre al,
`backend/.env` dosyasına yaz:

```
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=senin.adresin@gmail.com
SMTP_PASSWORD=abcd efgh ijkl mnop
MAIL_FROM=senin.adresin@gmail.com
PUBLIC_URL=http://localhost:5173
MAIL_REDIRECT_TO=senin.adresin@gmail.com
```

`MAIL_FROM` Gmail adresiyle aynı olmalı. `PUBLIC_URL`, e-postadaki doğrulama ve şifre yenileme
bağlantılarının açacağı adrestir. `MAIL_REDIRECT_TO` doluyken **test modu** açıktır: öğrenciye, hocaya ve
staj bürosuna gidecek her e-posta yalnızca bu adrese gider, konu satırında asıl alıcı yazar ve sitenin üstünde
"Test modu" etiketi görünür (test adresi sitede yazmaz). Gerçek kullanıma geçerken bu satırı boşalt. Port 465 de
desteklenir. `.env` dosyası GitHub'a gönderilmez.

E-posta gönderilemezse öğrencinin başvurusu ve defteri yine kaydedilir, bildirim sitede görünür. Kayıtta
doğrulama e-postası gitmezse öğrenci giriş ya da kayıt sayfasından **Doğrulama mailini tekrar gönder**
ile yeniden ister. Giriş sayfasındaki **Şifremi unuttum** 1 saat geçerli bir yenileme bağlantısı gönderir.

## Windows

İlk kurulum (PowerShell, proje klasöründe):

```powershell
python -m venv .venv
.\.venv\Scripts\python -m pip install -r backend\requirements.txt
cd frontend; npm install; cd ..
```

Sonra her seferinde `.\baslat.ps1` ile başlat. İki pencere açılır (arka uç ve arayüz) ve tarayıcıda
http://localhost:5173 açılır; durdurmak için pencereleri kapat. Betik izin vermezse:
`powershell -ExecutionPolicy Bypass -File .\baslat.ps1`.

Not: PowerShell `npm run dev -- --port 5173` komutundaki `--` kısmını yutar; arayüzü `npx vite --port 5173`
ile başlat.

## Demo hesapları

`DEMO_MODE=true` ile başlatınca (baslat.ps1 bunu açar) iki doğrulanmış hesap hazırlanır ve giriş
sayfasında tek tıkla giriş düğmeleri görünür:

| Rol | E-posta | Şifre |
| --- | --- | --- |
| Öğrenci | ogrenci@ogr.balikesir.edu.tr | demo1234 |
| Staj komisyonu | hoca@balikesir.edu.tr | demo1234 |

Gerçek kullanımda `DEMO_MODE` kapalı olmalıdır.

## Hesaplar ve roller

- **Öğrenci:** öğrenci numaralı okul e-postasıyla kayıt olur (ör. `202313709074@ogr.balikesir.edu.tr`),
  e-postasını doğrular. Öğrenci numarası adresten alınır, formlarda değiştirilemez.
- **Staj komisyonu:** `COMMISSION_EMAILS` listesindeki adresle kayıt olan kişi komisyon rolü alır.
- Danışmanlar sisteme girmez; "Aktar" ile üretilen Excel'i alır (Faz 3).

## İş akışı

```
Öğrenci başvurur (form + EK-1, ücretliyse EK-2)
  → ön kontrol (kurallar + YZ) → Hoca incelemesinde
  → Düzeltme istendi (not ile) ↔ öğrenci düzeltip yeniden gönderir
  → Onaylandı: hoca kendi imzaladığı belgeyi ekler (zorunlu), belge öğrenciye e-postayla gider
  → seçilenler tek e-postayla staj bürosuna (EK-3 Excel ekli)
  → stajın bitimine 1 gün kala öğrenci defterini yükleyip gönderir → Defter incelemede
  → Defter düzeltme istendi (not ile) ↔ öğrenci yeni defteri yükleyip yeniden gönderir
  → öğrenci sicil fişini kapalı zarfla elden verir; hoca "Elden teslim alındı" der, isterse tarayıp ekler
  → hoca defteri ve sicil fişini onaylar → Staj onaylandı (Tamamlandı)
  → tamamlanan stajlar Başvurular › Tamamlananlar sekmesinde listelenir ve Excel olarak indirilir
```

Onaydan sonra öğrenci başvuru sayfasındaki **Değişiklik ve rapor** bölümünden talep açar, hoca sonuçlandırır:

- **Değişiklik** (staj başlamadan): kabul edilirse eski imzalı formlar geçersiz olur, başvuru düzeltmeye döner; yeniden
  onaylanınca büroya da yeniden gönderilir.
- **İptal** (staj bitmeden): kabul edilirse staj "İptal edildi" olur ve toplam güne sayılmaz.
- **Sağlık raporu** (staj başlayınca): raporlu iş günleri sayılmaz; hoca önerilen yeni bitiş tarihini onaylar ya da değiştirir.

Defter ve sicil fişinin son günü, stajı izleyen yarıyılın ilk 30 günüdür (yönerge, madde 7-d) ve takvimden hesaplanır.

Defterini göndermiş öğrenci büroya sonradan gönderilirse durumu değişmez; gönderim yine işlem geçmişine
yazılır ve öğrenciye bildirim gider.

Her durum değişikliği işlem geçmişine yazılır, öğrenciye uygulama içi bildirim ve e-posta gider.

Öğrenci EK-3 Excel'ini ayrıca doldurmaz: formdaki alanlar EK-3 sütunlarıyla birebir aynıdır ve sistem
gönderim anında Excel'i üretir.

## Tarih hesabı

`backend/app/services/calendar.py`

- Hafta 5 iş günü; cumartesi yalnızca firma çalışıyorsa sayılır.
- Resmi tatiller sayılmaz, o gün bitişe eklenir. Arife yarım gündür.
- Dönem içi stajda yalnızca seçilen günler sayılır (haftada en az 3).
- Sınav ve bütünleme dönemleriyle çakışma uyarı üretir. Yaz stajı en erken bütünlemelerden sonraki pazartesi başlar.
- Sabit resmi tatiller her yıl için otomatik eklenir. Dini bayramlar, sınav ve ders dönemleri takvim
  tablosundadır; başlangıç verisi 2025-2026 ve 2026-2027 BAUN akademik takvimleridir.
- Yeni yılın takvimi otomatik alınır (`backend/app/services/calendar_import.py`): sunucu açılışta ve her gün
  oidb.balikesir.edu.tr/akademik-takvim sayfasını okur, içinde bulunulan ve sonraki öğretim yılının PDF'inde
  Mühendislik Fakültesinin sayfasından dönem, ara sınav, yarıyıl sonu ve bütünleme tarihlerini, bayramları da
  takvimin herhangi bir sayfasından alır. Sıra, süre ve yıl kontrollerinden geçmeyen takvim kaydedilmez;
  mevcut tarihler kalır ve komisyona "okunamadı" bildirimi gider. Takvim güncellenirse (ör. Senato kararı)
  yeni tarihler uygulanır ve komisyona bildirilir. `CALENDAR_AUTO=false` ile kapatılır.
- Staj asistanı bu tarihleri "Akademik takvim (sistem kayıtları)" kaynağı olarak kullanır; ayrıca
  2026-2027 takvim PDF'inin Mühendislik Fakültesi sayfasını okur.

## Ön kontrol (24 madde)

`backend/app/services/checks.py` (kurallar) ve `backend/app/services/ai.py` (belge görüntüsü).
Kural maddeleri: T.C. kimlik algoritması, telefon, e-posta, pazartesi başlangıcı, sınav çakışması, bitiş
tarihi, gün sayısı, cumartesi tutarlılığı, dönem içi gün sayısı, başvuru zamanı, EK-2, ücretli staj
alanları, IBAN. Görüntü maddeleri varsayılan `AI_PROVIDER=mock` ayarıyla elle incelemeye bırakılır.
Demo ortamında **yalnızca kurgusal belgelerle** PDF ön kontrolünü denemek için:

1. `AI_PROVIDER=openai` ve `OPENAI_PDF_ENABLED=true` ayarla; `OPENAI_MODEL` görüntü okuyabilen bir
   model olsun. Okulun kendi sunucusundaki model (Ollama, vLLM) için `AI_BASE_URL` yaz, ör.
   `http://sunucu:11434/v1`; sunucu anahtar istemese de `OPENAI_API_KEY` boş kalmasın. Değeri güvenli
   şekilde gir ve backend'i yeniden başlat. Docker Compose ile proje kökündeki `.env` kullanılır.
   `baslat.ps1` veya doğrudan Uvicorn ile `backend` klasöründen çalışırken `backend/.env` ya da
   işlemin ortam değişkenleri kullanılır. `.env` dosyasını Git'e ekleme.
2. Öğrenci rolünde en fazla 10 MB ve 1–8 sayfalık, şifresiz örnek EK-1/EK-1A PDF'si yükleyip
   başvuruyu gönder. PDF'nin metin katmanı olması gerekmez.
3. Komisyon rolünde başvuru detayını aç. Açıkça boş veya uyumsuz alanlar uyarı verir; okunamayan
   alanlar doğrulanmadı görünür. API hatası başvuruyu engellemez. İmza/kaşe yalnızca görsel
   olarak değerlendirilir; geçerliliğini ve başvuruyu komisyon değerlendirir.

PDF desteği açıkken EK-1/EK-1A'nın ilk 2 sayfası ve taranmış staj defteri görüntü olarak `AI_BASE_URL` adresine aktarılır. Bu ayarı gerçek öğrenci
belgeleriyle açma; önce üniversitenin veri işleme koşullarını netleştir. `OPENAI_PDF_ENABLED=false`
PDF gönderimini kapatır; OpenAI'yi tümüyle kapatmak için `AI_PROVIDER=mock` kullan. Sicil, transkript
ve EK-2 gönderilmez. Metni okunabilen staj defteri, PDF ayarından bağımsız olarak metin halinde özetlenir.

## Yaz stajı ve başvuru gönderim süresi

Yaz stajında 20 iş günü girilir. Başvurunun normal teslim süresi staj başlangıcından 15
takvim günü öncedir. 10–14 gün kala sistem uyarıyla gönderime izin verir. 10 günden az
kaldığında taslak düzenlenebilir ancak başvuru komisyona gönderilemez. Gün farkı
Türkiye saatine göre hesaplanır; diğer başvuru takvimi uyarıları aynen kalır.

EK-1'in PDF editöründeki KDYS kutusu yalnızca ekran önizlemesi için boş ve yazılabilir.
Bu geçici girişler başvuruya kaydedilmez ve indirilen resmî şablonu değiştirmez.

## Staj Bürosu

**Komisyon → Staj Bürosu** ekranında yalnızca onaylanmış ve gönderilmemiş başvurular
listelenir. Öğrenci seçilince sağ altta e-posta penceresi açılır (dar ekranda **E-postayı aç** ile): alıcı, konu,
mesaj ve ekteki EK-3 görünür; alıcı, konu ve mesaj değiştirilebilir. Değiştirilen alıcı, gönderim başarılı olunca sonraki
gönderimler için de hatırlanır (ilk değer `STAJ_BUROSU_EMAIL`). E-posta ancak penceredeki
**Gönder** ile gider. Tek bir EK-3 dosyası gönderilir ve daha sonra
**Gönderim geçmişi** üzerinden indirilebilir. SMTP ayarı yoksa işlem yalnızca yerel test
kutusu (`.eml`) oluşturur; gerçek e-posta gönderilmez. Gönderim bilgisi sigorta onayı değildir.

## Tamamlananlar ve Excel

Komisyonun ana sayfasındaki **Tamamlananlar** sekmesi, son staj onayı verilmiş, aktif defteri ve kapalı zarf
teslim kaydı bulunan stajları gösterir. Sicil fişinin taranması isteğe bağlıdır; “Elden teslim
alındı” kaydının yerine geçmez. Eski onaylar için teslim kaydı boşsa, komisyon fiziksel teslimi
doğrulayıp başvuru detayından kaydetmeden satır listeye girmez.

**Excel’i indir** listede görülen kayıtları dışarı verir; stajın durumunu değiştirmez, posta
göndermez ve OBS’ye not girmez. Excel yalnızca komisyon hesabıyla indirilebilir. Danışmana
aktarım ve EK-3 gönderimi ayrı işlemlerdir.

## Testler

```bash
cd backend && python -m pytest -q
# PostgreSQL ile:
TEST_DATABASE_URL=postgresql+psycopg://kullanici@localhost:5432/staj python -m pytest -q
```

## Logo

`frontend/public/baun-logo.png` ve `baun-sekme.png`, Balıkesir Üniversitesi'nin kendi sitesinden değiştirilmeden alındı
(`oidb.balikesir.edu.tr/assets/gallery/Balikesir_sade_logo.png` ve `.../favicon/favicon-96x96.png`). Logonun hakları
üniversiteye aittir; bu site bir ders projesidir, üniversitenin resmî sitesi değildir.
