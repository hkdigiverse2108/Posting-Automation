import json
import sqlite3
from contextlib import contextmanager

from app.core.config import ADMIN_EMAIL, ADMIN_PASSWORD, DB_PATH, MODULES
from app.core.security import hp
from app.db.library import install
from app.db.search import prepare


@contextmanager
def db(write=False):
    c = sqlite3.connect(DB_PATH, timeout=15)
    c.row_factory = sqlite3.Row
    c.execute("PRAGMA foreign_keys=ON")
    c.create_function("fold", 1, lambda s: (s or "").casefold(), deterministic=True)
    try:
        with c:
            c.execute("BEGIN IMMEDIATE" if write else "BEGIN")
            yield c
    finally:
        c.close()


def q(sql, *args):
    with db(not sql.strip().upper().startswith("SELECT")) as c:
        cur = c.execute(sql, args)
        return [dict(r) for r in cur.fetchall()], cur.lastrowid


def init_db():
    with sqlite3.connect(DB_PATH) as c:
        c.execute("PRAGMA journal_mode=WAL")
        c.executescript("""
        CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,email TEXT UNIQUE,title TEXT,password TEXT,role TEXT,modules TEXT,active INTEGER DEFAULT 1);
        CREATE TABLE IF NOT EXISTS tasks(id INTEGER PRIMARY KEY AUTOINCREMENT,owner INTEGER,title TEXT,date TEXT,time TEXT,done INTEGER DEFAULT 0);
        CREATE TABLE IF NOT EXISTS companies(id INTEGER PRIMARY KEY,name TEXT COLLATE NOCASE NOT NULL UNIQUE,settings TEXT DEFAULT '{}');
        CREATE TABLE IF NOT EXISTS accounts(id INTEGER PRIMARY KEY AUTOINCREMENT,company INTEGER NOT NULL REFERENCES companies(id),network TEXT,name TEXT,external TEXT,token TEXT,expires INTEGER,enabled INTEGER DEFAULT 1,sandbox INTEGER,avatar TEXT DEFAULT '',UNIQUE(network,external));
        CREATE TABLE IF NOT EXISTS flows(id TEXT PRIMARY KEY,owner INTEGER,expires INTEGER,payload TEXT);
        CREATE TABLE IF NOT EXISTS media(id TEXT PRIMARY KEY,name TEXT,video INTEGER,size INTEGER,width INTEGER,height INTEGER,duration REAL,created INTEGER,source_url TEXT DEFAULT '');
        CREATE TABLE IF NOT EXISTS posts(id INTEGER PRIMARY KEY AUTOINCREMENT,owner INTEGER,title TEXT,caption TEXT,kind TEXT,media TEXT REFERENCES media(id),due INTEGER,privacy TEXT,kids INTEGER,revision INTEGER DEFAULT 1,hrms_content_id TEXT DEFAULT '',thumbnail TEXT DEFAULT '',media_ids TEXT DEFAULT '[]',settings TEXT DEFAULT '{}');
        CREATE TABLE IF NOT EXISTS deliveries(id INTEGER PRIMARY KEY AUTOINCREMENT,post INTEGER REFERENCES posts(id) ON DELETE CASCADE,account INTEGER REFERENCES accounts(id),status TEXT,error TEXT DEFAULT '',remote TEXT DEFAULT '',updated INTEGER, UNIQUE(post,account));
        CREATE TABLE IF NOT EXISTS logs(id INTEGER PRIMARY KEY AUTOINCREMENT,delivery_id INTEGER,post_id INTEGER,post_title TEXT DEFAULT '',kind TEXT DEFAULT '',company_id INTEGER,company_name TEXT DEFAULT '',account_id INTEGER,account_name TEXT DEFAULT '',network TEXT DEFAULT '',status TEXT NOT NULL,remote TEXT DEFAULT '',release_url TEXT DEFAULT '',error TEXT DEFAULT '',created_at INTEGER NOT NULL);
        CREATE INDEX IF NOT EXISTS by_due ON posts(due,id);
        CREATE INDEX IF NOT EXISTS by_media ON posts(media);
        CREATE INDEX IF NOT EXISTS by_state ON deliveries(status,post);
        CREATE INDEX IF NOT EXISTS by_account ON deliveries(account,status);
        CREATE INDEX IF NOT EXISTS by_company ON accounts(company);
        CREATE INDEX IF NOT EXISTS by_created ON media(created DESC);
        CREATE INDEX IF NOT EXISTS by_logs_created ON logs(created_at DESC);
        CREATE INDEX IF NOT EXISTS by_logs_status ON logs(status,created_at DESC);
        """)
    c.close()
    with db(True) as c:
        ucols = {r[1] for r in c.execute("PRAGMA table_info(users)").fetchall()}
        if "active" not in ucols:
            c.execute("ALTER TABLE users ADD COLUMN active INTEGER DEFAULT 1")
        cols = {r[1] for r in c.execute("PRAGMA table_info(accounts)").fetchall()}
        if "avatar" not in cols:
            c.execute("ALTER TABLE accounts ADD COLUMN avatar TEXT DEFAULT ''")
        pcols = {r[1] for r in c.execute("PRAGMA table_info(posts)").fetchall()}
        if "hrms_content_id" not in pcols:
            c.execute("ALTER TABLE posts ADD COLUMN hrms_content_id TEXT DEFAULT ''")
        if "thumbnail" not in pcols:
            c.execute("ALTER TABLE posts ADD COLUMN thumbnail TEXT DEFAULT ''")
        if "media_ids" not in pcols:
            c.execute("ALTER TABLE posts ADD COLUMN media_ids TEXT DEFAULT '[]'")
        if "settings" not in pcols:
            c.execute("ALTER TABLE posts ADD COLUMN settings TEXT DEFAULT '{}'")
        ccols = {r[1] for r in c.execute("PRAGMA table_info(companies)").fetchall()}
        if "settings" not in ccols:
            c.execute("ALTER TABLE companies ADD COLUMN settings TEXT DEFAULT '{}'")
        mcols = {r[1] for r in c.execute("PRAGMA table_info(media)").fetchall()}
        if "source_url" not in mcols:
            c.execute("ALTER TABLE media ADD COLUMN source_url TEXT DEFAULT ''")
        c.execute("CREATE INDEX IF NOT EXISTS by_media_source ON media(source_url)")
        lcols = {r[1] for r in c.execute("PRAGMA table_info(logs)").fetchall()}
        if "release_url" not in lcols:
            c.execute("ALTER TABLE logs ADD COLUMN release_url TEXT DEFAULT ''")
        c.execute(
            "INSERT OR IGNORE INTO companies(id, name) VALUES(0, '__ungrouped__')"
        )
        install(c)
        prepare(c)
        if not c.execute("SELECT 1 FROM users WHERE role='admin'").fetchone():
            if len(ADMIN_PASSWORD) >= 12 and "@" in ADMIN_EMAIL:
                c.execute(
                    "INSERT INTO users(name,email,title,password,role,modules) VALUES(?,?,?,?,?,?)",
                    (
                        "Admin",
                        ADMIN_EMAIL,
                        "Owner",
                        hp(ADMIN_PASSWORD),
                        "admin",
                        json.dumps(sorted(MODULES)),
                    ),
                )
        c.execute(
            "UPDATE users SET modules=? WHERE role='admin'",
            (json.dumps(sorted(MODULES)),),
        )
