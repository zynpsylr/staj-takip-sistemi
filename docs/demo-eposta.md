# Yayındaki sitede e-posta

Render'ın ücretsiz planı Gmail'in SMTP bağlantısını engeller. Bunun yerine Gmail hesabında çalışan küçük bir Google
Apps Script, siteden gelen isteği alıp e-postayı Gmail'den gönderir. Ücretsizdir, yeni hesap gerekmez.

## Kurulum (bir kez)

1. E-postaların gideceği Gmail hesabıyla https://script.google.com aç, **Yeni proje**'ye bas.
2. Oradaki kodu sil, [demo-eposta.js](demo-eposta.js) dosyasının tamamını yapıştır ve kaydet.
3. Üstteki işlev listesinden **dene**'yi seçip **Çalıştır**'a bas ve izin ver. "Google bu uygulamayı doğrulamadı"
   uyarısı, kod sana ait olduğu için çıkar: **Gelişmiş** > projeye git > **İzin ver**. Kendine bir deneme e-postası gelir.
4. **Dağıt > Yeni dağıtım**, tür olarak **Web uygulaması** seç. **Yürüten:** Ben. **Erişimi olan:** Herkes. **Dağıt**'a bas.
5. `/exec` ile biten adresi kopyala.
6. Render'da servisin **Environment** sayfasında `MAIL_RELAY_URL` adıyla bu adresi ekle, kaydet. Site yeniden başlar.

Adres şifre gibidir: GitHub'a ya da sohbete yazma. Sızarsa Apps Script'te **Dağıt > Dağıtımları yönet** sayfasından
dağıtımı arşivle ve yenisini oluştur.

## Ne gider, ne gitmez

- Kayıt doğrulama ve "Şifremi unuttum" e-postaları gider; yalnızca `öğrenci numarası@ogr.balikesir.edu.tr` adreslerine.
- Staj bürosuna, hocaya, örnek kayıtlara ve başvuru süreciyle ilgili hiçbir e-posta gitmez.
- Günde en fazla 50, bir adrese en fazla 3 e-posta. Google'ın kişisel hesap sınırı günde 100 alıcıdır.
- Alıcı, gönderen olarak Gmail adresini görür. İstemezsen ayrı bir Gmail hesabı kullan.
- E-posta gidemezse doğrulama bağlantısı ekranda görünür. Şifre yenileme bağlantısı güvenlik için ekranda gösterilmez.
- Okul posta sunucusu e-postayı gereksiz klasörüne atabilir; hocaya göndermeden önce kendi okul adresinle dene.
