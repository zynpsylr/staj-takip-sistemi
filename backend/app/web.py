"""Derlenmiş arayüzü (frontend/dist) arka uçla aynı adresten sunar; tek servisli yayın için."""

from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse


def serve_frontend(app: FastAPI, folder: Path) -> None:
    """Tüm API yönlendirmelerinden sonra çağrılmalıdır: kalan her adres arayüze gider."""
    root = folder.resolve()
    index = root / "index.html"
    if not index.is_file():
        raise RuntimeError(f"Arayüz bulunamadı: {index} (önce frontend klasöründe npm run build)")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def frontend(path: str):
        if path == "api" or path.startswith("api/"):
            raise HTTPException(404, "Not Found")
        file = (root / path).resolve()
        if file.is_relative_to(root) and file.is_file():
            # Vite'ın assets dosyalarının adı içeriğe göre değişir; index.html ise her yayında yenilenir
            cache = "public, max-age=31536000, immutable" if path.startswith("assets/") else "no-cache"
            return FileResponse(file, headers={"Cache-Control": cache})
        if path.startswith("assets/"):
            raise HTTPException(404, "Not Found")
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
