# Staj Takip Sistemi

Balıkesir Üniversitesi Bilgisayar Mühendisliği staj sürecini (başvuru, komisyon onayı, staj bürosuna
gönderim, defter ve sicil fişi) tek sistemde toplayan web uygulaması. Ders ödevi olarak geliştirilmektedir.

Yapay zeka yalnızca ön kontrol yapar ve uyarı üretir; her kararı staj komisyonu verir.

## Durum

| Faz | Kapsam | Durum |
| --- | --- | --- |
| 2 | Giriş, başvuru ve belge yükleme, 24 maddelik ön kontrol, komisyon onay/düzeltme, staj bürosuna toplu gönderim (EK-3 Excel), imzalı belge, bildirimler, akademik takvim | Tamam |
| 3 | YZ ile belge kontrolü (OpenAI), staj defteri yükleme ve özeti, sayfa bazlı red, sicil fişi, "Aktar" Excel'i | Sırada |
| 4 | Staj asistanı (chatbot), staj bilgi sayfası | Sonra |

## Teknoloji

- **Arka uç:** Python 3.13, FastAPI, SQLAlchemy, PostgreSQL (testlerde SQLite)
- **Ön yüz:** React + TypeScript (Vite)
- **Kurulum:** Docker Compose

## Hızlı başlangıç (Docker)

```bash
cp .env.example .env      # SECRET_KEY ve COMMISSION_EMAILS değerlerini düzenle
docker compose up --build
```

Uygulama http://localhost:8080 adresinde açılır.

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

- **Öğrenci:** `@ogr.balikesir.edu.tr` uzantılı e-postayla kayıt olur, e-postasını doğrular.
- **Staj komisyonu:** `COMMISSION_EMAILS` listesindeki adresle kayıt olan kişi komisyon rolü alır.
- Danışmanlar sisteme girmez; "Aktar" ile üretilen Excel'i alır (Faz 3).

## İş akışı

```
Öğrenci başvurur (form + EK-1, ücretliyse EK-2)
  → ön kontrol (kurallar + YZ) → Hoca incelemesinde
  → Düzeltme istendi (not ile) ↔ öğrenci düzeltip yeniden gönderir
  → Onaylandı → seçilenler tek e-postayla staj bürosuna (EK-3 Excel ekli)
  → İmzalı belge yüklendi (öğrenciye SGK hatırlatması)
```

Her durum değişikliği işlem geçmişine yazılır, öğrenciye uygulama içi bildirim ve e-posta gider.

Öğrenci EK-3 Excel'ini ayrıca doldurmaz: formdaki alanlar EK-3 sütunlarıyla birebir aynıdır ve sistem
gönderim anında Excel'i üretir.

## Tarih hesabı

`backend/app/services/calendar.py`

- Hafta 5 iş günü; cumartesi yalnızca firma çalışıyorsa sayılır.
- Resmi tatiller sayılmaz, o gün bitişe eklenir. Arife yarım gündür.
- Dönem içi stajda yalnızca seçilen günler sayılır (haftada en az 3).
- Sınav ve bütünleme dönemleriyle çakışma uyarı üretir. Yaz stajı en erken bütünlemelerden sonraki pazartesi başlar.
- Sabit resmi tatiller her yıl için otomatik eklenir. Dini bayramlar ve sınav dönemleri "Akademik takvim"
  ekranından girilir. Başlangıç verisi 2025-2026 BAUN akademik takvimidir.

## Ön kontrol (24 madde)

`backend/app/services/checks.py` (kurallar) ve `backend/app/services/ai.py` (belge görüntüsü).
Kural maddeleri: T.C. kimlik algoritması, telefon, e-posta, pazartesi başlangıcı, sınav çakışması, bitiş
tarihi, gün sayısı, cumartesi tutarlılığı, dönem içi gün sayısı, başvuru zamanı, EK-2, ücretli staj
alanları, IBAN. Görüntü maddeleri (imza, kaşe, form şablonu, okunabilirlik vb.) `AI_PROVIDER=mock`
iken "bakılmalı" olarak işaretlenir; `AI_PROVIDER=openai` ve `OPENAI_API_KEY` ile OpenAI'ye gönderilir.

KVKK notu: gerçek öğrenci belgeleri yurt dışındaki bir API'ye gönderilmemelidir. Model katmanı
değiştirilebilir; gerçek kullanımda okul sunucusunda çalışan yerel bir model takılır.

## Testler

```bash
cd backend && python -m pytest -q
# PostgreSQL ile:
TEST_DATABASE_URL=postgresql+psycopg://kullanici@localhost:5432/staj python -m pytest -q
```
