"""Belge görüntüsünden yapılan YZ kontrolleri.

Uygulama hangi modelin çalıştığını bilmez: `get_provider()` ayara göre sahte (mock) ya da
OpenAI sağlayıcısını döndürür. Gerçek kullanımda KVKK gereği yerel bir model buraya takılır.
"""

import base64
import json
from pathlib import Path

import httpx

from ..config import get_settings
from .checks import UNKNOWN, CheckResult

# Görüntüden okunması gereken maddeler (dokümandaki taslak listeyle aynı numaralar).
VISUAL_CHECKS = {
    1: "Güncel ve doğru form şablonu (yazın EK-1, dönem içinde EK-1A; eski yıl formu değil)",
    2: "Belge okunaklı, sayfalar eksiksiz, tek parça (farklı belgelerden birleştirilmemiş)",
    3: "Öğrenci alanları dolu: ad-soyad, TC, öğrenci no, bölüm, telefon, e-posta, doğum tarihi",
    14: "İşletme alanları dolu: ad, adres, telefon, personel sayısı",
    15: "İşletme yazılım veya donanım alanında faaliyet gösteriyor",
    16: "Mühendis sayısı ve alanı yazılmış (Bilgisayar/Yazılım ya da ilgili mühendis)",
    17: "İşletme yetkilisinin imzası var ve ıslak (taranmış/yapıştırılmış değil)",
    18: "Kaşe var ve ıslak; okunabiliyor",
    19: "Öğrenci imzası var",
    20: "Bölüm/komisyon onay alanlarına öğrenci müdahale etmemiş",
    24: "Belgedeki ad, TC, tarihler, gün sayısı ve işletme adı formdaki bilgilerle aynı",
}


def simple_summary(text: str) -> str:
    """YZ kapalıyken: defterdeki tarihleri ve ilk satırları çıkaran basit özet."""
    import re

    dates = re.findall(r"\b\d{1,2}[./]\d{1,2}[./]\d{2,4}\b", text)
    lines = [ln.strip() for ln in text.splitlines() if len(ln.strip()) > 25]
    parts = []
    if dates:
        parts.append(f"Defterde {len(set(dates))} farklı tarih geçiyor ({dates[0]} – {dates[-1]}).")
    parts.append(f"Yaklaşık {len(text.split())} kelime.")
    if lines:
        parts.append("İlk satırlar: " + " / ".join(lines[:3]))
    return " ".join(parts)


class MockProvider:
    """API anahtarı yokken kullanılır: maddeleri 'bilinmiyor' olarak işaretler, hoca elle bakar."""

    source = "basit"

    def summarize_defter(self, text: str) -> str:
        return simple_summary(text) if text.strip() else "Defterden metin okunamadı (taranmış görüntü olabilir)."

    def check_application(self, app, ek1_path: Path | None) -> list[CheckResult]:
        return [
            CheckResult(no, title, UNKNOWN, "YZ kontrolü kapalı (mock); hoca belgeye bakmalı.", source="yz")
            for no, title in VISUAL_CHECKS.items()
        ]


class OpenAIProvider:
    source = "yz"

    def __init__(self, api_key: str, model: str):
        self.api_key, self.model = api_key, model

    def summarize_defter(self, text: str) -> str:
        if not text.strip():
            return MockProvider().summarize_defter(text)
        resp = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {self.api_key}"},
            json={"model": self.model, "messages": [{"role": "user", "content": (
                "Aşağıda bir bilgisayar mühendisliği öğrencisinin staj defteri var. Hoca için Türkçe, "
                "en fazla 6 maddelik kısa bir özet yaz: hangi işler yapıldı, hangi teknolojiler kullanıldı, "
                "gün gün kayıt eksik ya da tekrar eden görünen yerler var mı. Karar verme, yalnızca özetle.\n\n"
                + text[:30000])}]},
            timeout=120,
        )
        resp.raise_for_status()
        return resp.json()["choices"][0]["message"]["content"].strip()

    def check_application(self, app, ek1_path: Path | None) -> list[CheckResult]:
        if ek1_path is None or ek1_path.suffix.lower() not in {".png", ".jpg", ".jpeg"}:
            # PDF'ler için sayfa görüntüsüne çevirme Faz 3'te eklenecek.
            return MockProvider().check_application(app, ek1_path)
        form = {
            "ad_soyad": app.full_name, "tc": app.tc_no, "ogrenci_no": app.student_no,
            "baslangic": app.start_date.isoformat(), "bitis": app.end_date.isoformat(),
            "is_gunu": app.work_days, "isletme": app.company_name,
        }
        items = "\n".join(f"{no}. {t}" for no, t in VISUAL_CHECKS.items())
        prompt = (
            "Bir staj kabul formunun taranmış görüntüsünü kontrol ediyorsun. Her madde için "
            "'ok', 'uyari' ya da 'bilinmiyor' ver ve kısa gerekçe yaz. Emin değilsen 'bilinmiyor' de. "
            f"Formda beyan edilen bilgiler: {json.dumps(form, ensure_ascii=False)}\nMaddeler:\n{items}\n"
            'Yalnızca JSON döndür: {"items":[{"no":1,"result":"ok","message":"..."}]}'
        )
        mime = "image/png" if ek1_path.suffix.lower() == ".png" else "image/jpeg"
        image = base64.b64encode(ek1_path.read_bytes()).decode()
        resp = httpx.post(
            "https://api.openai.com/v1/chat/completions",
            headers={"Authorization": f"Bearer {self.api_key}"},
            json={
                "model": self.model,
                "response_format": {"type": "json_object"},
                "messages": [{"role": "user", "content": [
                    {"type": "text", "text": prompt},
                    {"type": "image_url", "image_url": {"url": f"data:{mime};base64,{image}"}},
                ]}],
            },
            timeout=120,
        )
        resp.raise_for_status()
        data = json.loads(resp.json()["choices"][0]["message"]["content"])
        by_no = {int(i["no"]): i for i in data.get("items", [])}
        out = []
        for no, title in VISUAL_CHECKS.items():
            i = by_no.get(no, {})
            result = i.get("result") if i.get("result") in {"ok", "uyari", "bilinmiyor"} else UNKNOWN
            out.append(CheckResult(no, title, result, i.get("message", ""), source="yz"))
        return out


def get_provider():
    s = get_settings()
    if s.ai_provider == "openai" and s.openai_api_key:
        return OpenAIProvider(s.openai_api_key, s.openai_model)
    return MockProvider()
