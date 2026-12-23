"""Optional FTS5 substring index. Fall back to Unicode scans on older SQLite builds."""

import sqlite3

indexed = False


def prepare(c):
    global indexed
    try:
        c.execute(
            "CREATE VIRTUAL TABLE IF NOT EXISTS content_search USING fts5(body,tokenize='trigram')"
        )
    except sqlite3.OperationalError:
        indexed = False
        return
    indexed = True
    if not c.execute("SELECT 1 FROM sqlite_master WHERE name='posts_ai'").fetchone():
        c.execute("DELETE FROM content_search")
        c.execute("""INSERT INTO content_search(rowid,body)
            SELECT p.id,fold(p.title||' '||p.caption||' '||coalesce(m.name,'')) FROM posts p LEFT JOIN media m ON m.id=p.media""")
        insert = """INSERT INTO content_search(rowid,body) VALUES(new.id,fold(new.title||' '||new.caption||' '||coalesce((SELECT name FROM media WHERE id=new.media),'')));"""
        remove = "DELETE FROM content_search WHERE rowid=old.id;"
        for suffix, event, action in [
            ("ai", "INSERT", insert),
            ("au", "UPDATE", remove + insert),
            ("ad", "DELETE", remove),
        ]:
            c.execute(
                f"CREATE TRIGGER posts_{suffix} AFTER {event} ON posts BEGIN {action} END"
            )


def predicate(value):
    term = value.strip().casefold().replace(chr(0), "")
    if indexed and len(term) >= 3:
        match = "SELECT rowid FROM content_search WHERE content_search MATCH ?"
        arg = '"' + term.replace('"', '""') + '"'
    else:
        match = """SELECT p.id FROM posts p LEFT JOIN media m ON m.id=p.media
               WHERE instr(fold(p.title||' '||p.caption||' '||coalesce(m.name,'')),?)"""
        arg = term
    return (
        f"""p.id IN ({match} UNION SELECT post FROM deliveries WHERE account IN
         (SELECT a.id FROM accounts a JOIN companies g ON g.id=a.company
          WHERE instr(fold(a.name||' '||g.name||' '||a.network),?)))""",
        [arg, term],
    )
