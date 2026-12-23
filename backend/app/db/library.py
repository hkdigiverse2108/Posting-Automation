"""A file has one optional home folder and can appear in any number of posts."""

from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field

from app.db.search import predicate


class Filing(BaseModel):
    title: str = Field("", max_length=150)
    company: int = Field(0, ge=0)
    account: int = Field(0, ge=0)
    kind: Literal["", "image", "video", "reel", "story"] = ""
    revision: int = Field(0, ge=0)


def install(c):
    c.execute("""CREATE TABLE IF NOT EXISTS media_info(
        media TEXT PRIMARY KEY REFERENCES media(id) ON DELETE CASCADE,
        title TEXT NOT NULL DEFAULT '',
        company INTEGER REFERENCES companies(id),
        account INTEGER REFERENCES accounts(id),
        kind TEXT NOT NULL DEFAULT '',
        revision INTEGER NOT NULL DEFAULT 1,
        CHECK (company IS NULL OR account IS NULL)
    )""")
    c.execute("CREATE INDEX IF NOT EXISTS library_by_account ON media_info(account)")
    c.execute("CREATE INDEX IF NOT EXISTS library_by_company ON media_info(company)")
    c.execute("CREATE INDEX IF NOT EXISTS by_post_kind ON posts(kind,due)")
    # Use live links so edits, account moves and removed drafts need no backfill.
    c.execute("""CREATE VIEW IF NOT EXISTS library_links AS
        SELECT p.media AS media,p.id AS post,p.kind AS kind,d.account AS account,
            a.company AS company,a.network AS network
        FROM posts p LEFT JOIN deliveries d ON d.post=p.id
        LEFT JOIN accounts a ON a.id=d.account
        WHERE p.media IS NOT NULL
        UNION ALL
        SELECT m.id,NULL,coalesce(nullif(f.kind,''),CASE WHEN m.video THEN 'video' ELSE 'image' END),
            f.account,coalesce(a.company,f.company),a.network
        FROM media m LEFT JOIN media_info f ON f.media=m.id
        LEFT JOIN accounts a ON a.id=f.account
        WHERE f.company IS NOT NULL OR f.account IS NOT NULL OR f.kind<>''
           OR NOT EXISTS(SELECT 1 FROM posts p WHERE p.media=m.id)
    """)


def file_under(c, i, video, b):
    if (b.kind in ("reel", "video") and not video) or (b.kind == "image" and video):
        raise HTTPException(422, "Select a content type that matches the file.")
    if (
        b.company
        and not c.execute("SELECT 1 FROM companies WHERE id=?", (b.company,)).fetchone()
    ):
        raise HTTPException(404, "Company missing. Refresh the library.")
    if b.account:
        row = c.execute(
            "SELECT company FROM accounts WHERE id=?", (b.account,)
        ).fetchone()
        if not row or (b.company and row[0] != b.company):
            raise HTTPException(422, "Choose an account from this company.")
    saved = c.execute("SELECT revision FROM media_info WHERE media=?", (i,)).fetchone()
    if b.revision != (saved[0] if saved else 0):
        raise HTTPException(
            409, "File details changed. Reopen the file to see the latest version."
        )
    c.execute(
        """INSERT INTO media_info(media,title,company,account,kind) VALUES(?,?,?,?,?)
        ON CONFLICT(media) DO UPDATE SET title=excluded.title,company=excluded.company,
        account=excluded.account,kind=excluded.kind,revision=media_info.revision+1""",
        (
            i,
            b.title.strip(),
            None if b.account else b.company or None,
            b.account or None,
            b.kind,
        ),
    )


def folders(c):
    def counts(column):
        return {
            row[0]: row[1]
            for row in c.execute(
                f"SELECT {column},count(DISTINCT media) FROM library_links WHERE {column} IS NOT NULL GROUP BY {column}"
            )
        }

    def posts(column):
        return {
            r[0]: r[1]
            for r in c.execute(
                f"SELECT a.{column},count(DISTINCT d.post) FROM accounts a JOIN deliveries d ON d.account=a.id GROUP BY a.{column}"
            )
        }

    return dict(
        account_posts=posts("id"),
        company_posts=posts("company"),
        companies=counts("company"),
        accounts=counts("account"),
        unfiled=c.execute("""SELECT count(*) FROM media m WHERE NOT EXISTS
         (SELECT 1 FROM library_links l WHERE l.media=m.id AND l.company IS NOT NULL)""").fetchone()[
            0
        ],
    )


def browse(
    c,
    *,
    search,
    company,
    account,
    kind,
    network,
    unfiled,
    start,
    end,
    order,
    offset,
    limit,
):
    where = ["m.created>=?", "m.created<?"]
    args = [start, end]
    if unfiled:
        where.append(
            "NOT EXISTS(SELECT 1 FROM library_links x WHERE x.media=m.id AND x.company IS NOT NULL)"
        )
    links = []
    params = []
    for col, val in [
        ("company", company),
        ("account", account),
        ("network", network),
        ("kind", kind),
    ]:
        if val:
            links.append("l." + col + "=?")
            params.append(val)
    term = search.strip().casefold()
    if term:
        # The post and its destination must match the same use of a shared file.
        condition, search_args = predicate(term)
        links.append(
            """(instr(fold(m.name),?) OR instr(fold(f.title),?)
          OR l.post IN (SELECT p.id FROM posts p WHERE """
            + condition
            + """)
          OR l.account IN (SELECT id FROM accounts WHERE instr(fold(name||' '||network),?))
          OR l.company IN (SELECT id FROM companies WHERE instr(fold(name),?)))"""
        )
        params.extend([term, term, *search_args, term, term])
    match = " AND ".join(links) or "1"
    base = " FROM media m LEFT JOIN media_info f ON m.id=f.media WHERE " + " AND ".join(
        where
    )
    if links:
        base += (
            " AND EXISTS(SELECT 1 FROM library_links l WHERE l.media=m.id AND "
            + match
            + ")"
        )
        args.extend(params)
    total = c.execute("SELECT count(*)" + base, args).fetchone()[0]
    sorting = {
        "recent": "m.created DESC,m.rowid DESC",
        "oldest": "m.created,m.rowid",
        "name": "fold(coalesce(nullif(f.title,''),m.name)),m.id",
    }[order]
    rows = c.execute(
        """SELECT m.*,coalesce(f.title,'') title,coalesce(f.kind,'') kind,
        coalesce(f.revision,0) revision,coalesce(f.company,0) company,coalesce(f.account,0) account,
        (SELECT count(*) FROM posts p WHERE p.media=m.id) uses"""
        + base
        + " ORDER BY "
        + sorting
        + " LIMIT ? OFFSET ?",
        [*args, limit, offset],
    )
    items = {
        r["id"]: dict(r, kinds=[], accounts=[], companies=[], example=None)
        for r in rows
    }
    if items:
        ids = ",".join("?" for _ in items)
        for row in c.execute(
            """SELECT l.*,p.title,p.due FROM library_links l
            JOIN media m ON m.id=l.media LEFT JOIN media_info f ON f.media=m.id
            LEFT JOIN posts p ON p.id=l.post
            WHERE l.media IN ("""
            + ids
            + ") AND "
            + match
            + " ORDER BY p.due DESC,p.id DESC",
            [*items, *params],
        ):
            obj = items[row["media"]]
            for prop, key in (
                ("kinds", "kind"),
                ("accounts", "account"),
                ("companies", "company"),
            ):
                if row[key] and row[key] not in obj[prop]:
                    obj[prop].append(row[key])
            if row["post"] and not obj["example"]:
                obj["example"] = row["title"]
    return {"items": list(items.values()), "total": total}
