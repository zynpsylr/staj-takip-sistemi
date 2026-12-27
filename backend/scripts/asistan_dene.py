"""Staj asistanını gerçek modelle bir dizi soruyla dener ve cevapları yazdırır.

Kullanım (backend klasöründe, .env'de Gemini ayarları varken):
    python -m scripts.asistan_dene                    # .env'deki model
    python -m scripts.asistan_dene gemini-3.5-flash   # başka bir modeli dene

Öğrenci kaydı olarak sabit bir örnek özet kullanılır; veritabanına dokunmaz. Cevaplardaki [1] ve (Stajlarım)
işaretleri kayıtta kalır, öğrencinin sohbet ekranında gösterilmez.
"""
import sys
import time

from app.config import get_settings
from app.services import rag
from app.services.student_context import days_sentence

SORULAR = [
    "kaç gun staj yapmalıyım",
    "kac gun eksigim var",
    "staj defteri ne zmn teslim ediliyo",
    "cumartesi sayılıyomu",
    "Sorumlu mühendis olmayan bir yerde staj yapabilir miyim?",
    "başvuruyu google formdan mı yapıcam",
    "sicil fişini nasıl teslim ederim",
    "yaz okulundayken staj yapabilir miyim",
    "bahar dönemi finalleri ne zaman",
    "bahar finalleri ne zaman",
    "finaller ne zaman",
    "bütünlemeler ne zaman",
    "staj yerim kapanırsa ne olur",
    "yemekhane kaçta açılıyor",
    "ücretli stajda hangi formlar lazım",
]

OGRENCI = """1. staj başvurusu
- Durum: Tamamlandı
- Tarihler: 01.07.2026 - 29.07.2026, 20 iş günü
- İşyeri: Örnek Yazılım A.Ş.

2. staj başvurusu
- Durum: Staj (devam ediyor)
- Tarihler: 07.09.2026 - 02.10.2026, 20 iş günü

Gün özeti: zorunlu toplam 40 iş günü. Komisyonca kabul edilip TAMAMLANAN: 20 gün. Şu an eksik: 20 gün. \
Onaylı ama henüz tamamlanmamış (devam eden ya da incelemede): 20 gün; bunlar da kabul edilirse eksik 0 gün kalır.
HAZIR CÜMLE (gün sorularında aynen kullan): """ + days_sentence(40, 20, 20)


def main() -> None:
    s = get_settings()
    if len(sys.argv) > 1:
        s.openai_model = sys.argv[1]
        s.rag_chat_model = ""
    print(f"Model: {s.rag_chat_model or s.openai_model}\n")
    for q in SORULAR:
        t = time.time()
        r = rag.answer(q, [], student=OGRENCI)
        print(f"### {q}  [{r['status']}, {time.time() - t:.1f} sn, ai={r['ai']}]")
        print(r["answer"])
        print("Kaynaklar (yalnızca komisyon görür):",
              "; ".join(f"[{x['n']}] {x['title']}" + (f" s.{x['page']}" if x["page"] else "") for x in r["sources"]) or "-")
        print()


if __name__ == "__main__":
    main()
