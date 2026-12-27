from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from .config import get_settings
from .db import Base, SessionLocal, add_missing_columns, allow_null, engine
from .log_filter import hide_tokens_in_access_log
from .routers import applications, auth, chat, commission, forms
from .seed import seed_calendar, seed_demo_users, sync_student_numbers


@asynccontextmanager
async def lifespan(_: FastAPI):
    hide_tokens_in_access_log()
    s = get_settings()
    if s.database_url.startswith("sqlite"):
        from pathlib import Path
        Path("./data").mkdir(exist_ok=True)
    Base.metadata.create_all(engine)
    add_missing_columns(engine)
    allow_null(engine, "applications", ("birth_date", "start_date", "end_date"))
    with SessionLocal() as db:
        seed_calendar(db)
        sync_student_numbers(db)
        if s.demo_mode:
            seed_demo_users(db)
            if s.public_demo:
                from .demo_data import seed_demo_data
                seed_demo_data(db)
    if s.calendar_auto:
        from .services.calendar_import import start_background
        start_background(SessionLocal)
    yield


app = FastAPI(title="Staj Takip Sistemi", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=[get_settings().public_url], allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])
app.include_router(auth.router)
app.include_router(applications.router)
app.include_router(commission.router)
app.include_router(forms.router)
app.include_router(chat.router)


@app.get("/api/health")
def health():
    return {"ok": True}


if get_settings().static_dir:  # en sonda: API dışındaki her adres arayüze gider
    from .web import serve_frontend
    serve_frontend(app, get_settings().static_dir)
