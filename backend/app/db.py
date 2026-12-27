from collections.abc import Iterator

from sqlalchemy import create_engine
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker

from .config import get_settings


class Base(DeclarativeBase):
    pass


def make_engine(url: str):
    kwargs = {"connect_args": {"check_same_thread": False}} if url.startswith("sqlite") else {}
    # Hata iletilerinde sorgu değerleri (adres, ad, şifre özeti, bağlantı kodu) günlüğe yazılmaz
    return create_engine(url, hide_parameters=True, **kwargs)


engine = make_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


def get_db() -> Iterator[Session]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()


def add_missing_columns(bind) -> list[str]:
    """Geliştirme kolaylığı: modele sonradan eklenen sütunları mevcut tablolara ekler.

    Yalnızca yeni sütun ekler (silmez, değiştirmez); yeni sütunlar boş bırakılabilir olmalıdır.
    Gerçek kurulumda bunun yerine Alembic göçleri kullanılmalıdır.
    """
    from sqlalchemy import inspect, text

    insp = inspect(bind)
    added = []
    with bind.begin() as conn:
        for table in Base.metadata.sorted_tables:
            if not insp.has_table(table.name):
                continue
            existing = {c["name"] for c in insp.get_columns(table.name)}
            for col in table.columns:
                if col.name not in existing:
                    ddl = col.type.compile(dialect=bind.dialect)
                    conn.execute(text(f'ALTER TABLE {table.name} ADD COLUMN {col.name} {ddl}'))
                    added.append(f"{table.name}.{col.name}")
    return added


def allow_null(bind, table: str, columns: tuple[str, ...]) -> list[str]:
    """Eski veritabanında zorunlu olan sütunları boş bırakılabilir yapar; kayıtlar korunur.

    SQLite sütun kısıtını değiştiremez: tablo aynı işlem içinde yeniden kurulup kayıtlar kopyalanır.
    """
    import re

    from sqlalchemy import inspect, text

    todo = [c["name"] for c in inspect(bind).get_columns(table) if c["name"] in columns and not c["nullable"]]
    if not todo:
        return []
    if bind.dialect.name != "sqlite":
        with bind.begin() as conn:
            for col in todo:
                conn.execute(text(f"ALTER TABLE {table} ALTER COLUMN {col} DROP NOT NULL"))
        return todo
    raw = bind.raw_connection()
    try:
        con = raw.driver_connection
        old_level, con.isolation_level = con.isolation_level, None
        try:
            fk = con.execute("PRAGMA foreign_keys").fetchone()[0]
            con.execute("PRAGMA foreign_keys=OFF")
            con.execute("BEGIN IMMEDIATE")
            try:
                ddl = con.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()[0]
                indexes = [r[0] for r in con.execute(
                    "SELECT sql FROM sqlite_master WHERE type='index' AND tbl_name=? AND sql IS NOT NULL", (table,))]
                ddl, n = re.subn(rf'^CREATE TABLE\s+"?{table}"?', f"CREATE TABLE {table}_yeni", ddl)
                for col in todo:
                    ddl, k = re.subn(rf"(\b{col}\s+\w+)\s+NOT NULL", r"\1", ddl)
                    n += k
                if n != len(todo) + 1:
                    raise RuntimeError(f"{table} tablosu beklenen biçimde değil")
                con.execute(ddl)
                names = ", ".join(r[1] for r in con.execute(f"PRAGMA table_info({table})"))
                con.execute(f"INSERT INTO {table}_yeni ({names}) SELECT {names} FROM {table}")
                con.execute(f"DROP TABLE {table}")
                con.execute(f"ALTER TABLE {table}_yeni RENAME TO {table}")
                for sql in indexes:
                    con.execute(sql)
                con.execute("COMMIT")
            except BaseException:
                con.execute("ROLLBACK")
                raise
            finally:
                con.execute(f"PRAGMA foreign_keys={fk}")
        finally:
            con.isolation_level = old_level
    finally:
        raw.close()
    return todo
