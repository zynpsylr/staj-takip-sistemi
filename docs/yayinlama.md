# Siteyi Render'da ücretsiz yayınlama

## Adımlar

1. Yayın PR'ını `main` dalına birleştir.
2. https://dashboard.render.com adresinde **GitHub ile** ücretsiz hesap aç.
3. **New > Blueprint** seç, GitHub erişimi istenince yalnızca `staj-takip-sistemi` deposuna izin ver, depoyu seç.
4. `OPENAI_API_KEY` kutusuna Gemini anahtarını yaz. Anahtarı yalnızca Render'a yaz; koda, GitHub'a ya da sohbete
   koyma. Boş bırakırsan asistan cevap yazmaz, ilgili belge bölümlerini gösterir. `SECRET_KEY` kendiliğinden oluşur.
5. **Apply** ile başlat. İlk kurulum birkaç dakika sürer. Bitince sayfanın üstündeki `https://….onrender.com`
   adresi sitenin bağlantısıdır.
6. Bağlantıyı gizli pencerede aç, **Öğrenci** ve **Hoca** düğmelerini dene, sonra hocaya gönder.

Render ücretsiz plan için kart istemediğini söylüyor. Yine de kart sorarsa bilgi girme; aşağıdaki "Blueprint olmadan" yolunu dene.

## Bilinmesi gerekenler

- **Uyku:** 15 dakika ziyaret olmazsa site uyur; sonraki açılış yaklaşık bir dakika sürer. Hocaya bunu bağlantıyla
  birlikte yaz ya da sunumdan birkaç dakika önce siteyi aç.
- **Kayıtlar kalıcı değil:** Uykuda ve her yeni yayında açılan hesaplar, başvurular ve belgeler silinir. Örnek
  kayıtlar ve hazır hesaplar yeniden oluşur.
- **E-posta:** Render'ın ücretsiz planı SMTP bağlantılarını engelliyor. Doğrulama ve şifre yenileme e-postaları için
  [demo-eposta.md](demo-eposta.md) adımlarını yap; yapılmazsa doğrulama bağlantısı ekranda görünür. Demo hoca girişi
  herkese açık olduğu için staj bürosuna, hocaya ve başvuru süreciyle ilgili hiçbir adrese e-posta gitmez.
- **Herkes aynı hesapları kullanır:** Demo hoca, siteye yüklenen her şeyi görür. Gerçek bilgi ve belge yükleme.
- **Yapay zekâ sınırı:** Günde en fazla 100 çağrı yapılır (`AI_DAILY_LIMIT`). Dolunca asistan belge bölümlerini gösterir.
- **Güncelleme:** `main` dalına birleştirilen her değişiklik kendiliğinden yayınlanır.
- **Kapatma:** Render'da servisin **Settings** sayfasından **Suspend** ya da **Delete**.

Anahtar Gemini değil OpenAI anahtarıysa Render'da **Environment** sayfasında `AI_BASE_URL` değerini
`https://api.openai.com/v1`, `OPENAI_MODEL` değerini `gpt-4.1-mini` yap.

## Blueprint olmadan

**New > Web Service** ile depoyu seç, dil olarak **Docker**, plan olarak **Free** seç. **Environment** bölümünde
**Add from .env** ile şunları yapıştır; `SECRET_KEY` için **Generate** düğmesini kullan, `OPENAI_API_KEY` değerini ayrıca ekle:

```
DEMO_MODE=true
PUBLIC_DEMO=true
CALENDAR_AUTO=false
STAJ_BUROSU_EMAIL=staj-burosu@example.com
MAX_UPLOAD_MB=8
AI_PROVIDER=openai
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai/
OPENAI_MODEL=gemini-3.5-flash-lite
AI_DAILY_LIMIT=100
RAG_EMBEDDING_MODEL=
OPENAI_PDF_ENABLED=false
```
