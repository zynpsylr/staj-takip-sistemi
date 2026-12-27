from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Uygulama ayarları. Değerler ortam değişkenlerinden veya .env dosyasından okunur."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str = "sqlite:///./data/staj.db"
    secret_key: str = "degistir-bunu"
    token_minutes: int = 60 * 12

    # Kayıt yalnızca bu alan adlarındaki e-postalara açıktır.
    student_email_domain: str = "ogr.balikesir.edu.tr"
    # Öğrenci adresinin @ öncesi öğrenci numarası olmalı (ör. 202313709074@ogr.balikesir.edu.tr);
    # numara adresten alınır ve değiştirilemez. Yalnızca testlerde kapatılır.
    student_email_number_required: bool = True
    staff_email_domain: str = "balikesir.edu.tr"
    # Virgülle ayrılmış staj komisyonu e-postaları; bu adreslerle kayıt olan kişi komisyon rolü alır.
    commission_emails: str = ""
    # Geliştirme/sunum için: açıkken doğrulanmış demo hesapları oluşturulur ve giriş sayfasında
    # tek tıkla giriş düğmeleri görünür. Gerçek kullanımda kapalı olmalı.
    demo_mode: bool = False
    # Demonun herkese açık yayını için (DEMO_MODE ile birlikte): süreç e-postaları hiçbir ayarla
    # dışarıya gitmez, doğrulama bağlantısı e-posta gidemezse ekranda gösterilir, boş veritabanı örnek kayıtlarla doldurulur.
    public_demo: bool = False
    # Demoda hesap e-postalarını (doğrulama, şifre yenileme) HTTPS üzerinden gönderen Google Apps Script adresi;
    # Render SMTP'yi engeller. Gizli tutulur. Boşsa demoda hiç e-posta gitmez. Kurulum: docs/demo-eposta.md
    mail_relay_url: str = ""
    mail_relay_daily_limit: int = 50
    # Doluysa derlenmiş arayüz (frontend/dist) arka uçla aynı adresten sunulur.
    static_dir: Path | None = None

    # Akademik takvim her gün oidb.balikesir.edu.tr/akademik-takvim sayfasından denetlenir.
    calendar_auto: bool = True

    upload_dir: Path = Path("./data/uploads")
    outbox_dir: Path = Path("./data/outbox")
    max_upload_mb: int = 15

    # Staj bürosu (sigorta girişleri). Hoca gönderim penceresinde değiştirebilir.
    staj_burosu_email: str = "mfstaj@balikesir.edu.tr"

    # E-posta: smtp_host boşsa e-postalar outbox klasörüne .eml olarak yazılır.
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str = ""
    mail_from: str = "staj-sistemi@balikesir.edu.tr"
    # Deneme için: doluysa her e-posta (öğrenci, hoca, büro) yalnızca bu adrese gider; konu asıl alıcıyı gösterir.
    mail_redirect_to: str = ""
    public_url: str = "http://localhost:5173"

    # Yapay zeka: "mock" (varsayılan, API anahtarı gerekmez) veya "openai".
    ai_provider: str = "mock"
    openai_pdf_enabled: bool = False
    openai_api_key: str = ""
    openai_model: str = "gpt-4.1-mini"
    # OpenAI uyumlu uç; okulun kendi sunucusundaki model (Ollama, vLLM) için değiştirilir.
    ai_base_url: str = "https://api.openai.com/v1"
    # Bir günde yapılacak en fazla YZ çağrısı; 0 sınırsız. Dolunca YZ kapalıymış gibi davranılır.
    ai_daily_limit: int = 0

    # Staj asistanı (RAG). Embedding modeli boşsa yalnızca anahtar kelime araması yapılır.
    rag_embedding_model: str = "text-embedding-3-small"
    # Boşsa openai_model kullanılır.
    rag_chat_model: str = ""
    rag_index_path: Path = Path("./data/rag_index.json")

    # Bölüm kuralları (fakülteye yayılınca bölüm bazlı tabloya taşınacak).
    required_days_per_internship: int = 20
    total_required_days: int = 40

    @property
    def commission_email_set(self) -> set[str]:
        return {e.strip().lower() for e in self.commission_emails.split(",") if e.strip()}


@lru_cache
def get_settings() -> Settings:
    return Settings()
