import io, json, os, secrets, tempfile, unittest
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch
from urllib.parse import urlsplit, parse_qs
from cryptography.fernet import Fernet
from PIL import Image
import httpx
from fastapi.testclient import TestClient

tmp = tempfile.TemporaryDirectory()
password = secrets.token_hex(16)
os.environ.update(
    ADMIN_EMAIL="owner@example.test",
    ADMIN_PASSWORD=password,
    JWT_SECRET=secrets.token_hex(32),
    TOKEN_KEY=Fernet.generate_key().decode(),
    DATA_DIR=tmp.name,
    DB_PATH="",
    LIVE_PUBLISH="false",
    SITE_URL="http://testserver",
)
from app.main import app
from app.db.database import init_db, q
from app.social.worker import tick
from app.social.publish import publish
from app.social.oauth import start, discover
from app.social import now, seal
from app.api.routes.media import signed, path


def session(email="owner@example.test"):
    client = TestClient(app, headers={"X-Planner": "1"})
    r = client.post("/login", json=dict(email=email, password=password))
    assert r.status_code == 200, r.text
    return client


def image():
    buf = io.BytesIO()
    Image.new("RGB", (500, 500), "orange").save(buf, "PNG")
    return buf.getvalue()


class Planner(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        init_db()
        cls.c = session()
        cls.company = cls.c.post("/companies", json={"name": "Blue Studio"}).json()[
            "id"
        ]
        for n in ["instagram", "facebook", "linkedin", "youtube", "x"]:
            r = cls.c.post(
                "/connect", json=dict(company=cls.company, name=n + " user", network=n)
            )
            assert r.status_code == 200, r.text
        cls.accounts = {
            a["network"]: a["id"] for a in cls.c.get("/workspace").json()["accounts"]
        }
        cls.media = cls.c.post(
            "/media", files={"file": ("asset.png", image(), "image/png")}
        ).json()

    def post(self, **overrides):
        data = dict(
            title="Launch",
            caption="A new #Release",
            due=now() + 7200,
            action="schedule",
            kind="image",
            media=self.media["id"],
            accounts=[self.accounts["facebook"], self.accounts["instagram"]],
        )
        data.update(overrides)
        return data

    def test_search_edit_cancel(self):
        data = self.post(title='Store "Café"', caption="Hello #winter")
        saved = self.c.post("/posts", json=data)
        self.assertEqual(saved.status_code, 200, saved.text)
        url = "/posts/" + str(saved.json()["id"])
        for s in [
            "CAFÉ",
            '"café"',
            "wint",
            "te",
            "Blue Studio",
            "asset.png",
            "instagram user",
        ]:
            result = self.c.get(
                "/posts",
                params=dict(
                    search=s,
                    start=data["due"] - 30,
                    end=data["due"] + 1,
                    network="facebook",
                    status="scheduled",
                    company=self.company,
                ),
            ).json()
            self.assertIn(saved.json()["id"], [r["id"] for r in result["items"]], s)
        self.assertEqual(
            self.c.get("/posts", params=dict(search="winter", end=data["due"])).json()[
                "total"
            ],
            0,
        )
        data.update(revision=1, caption="Revised", due=now() + 14400)
        self.assertEqual(self.c.put(url, json=data).status_code, 200)
        self.assertEqual(self.c.put(url, json=data).status_code, 409)
        self.assertEqual(self.c.get("/posts?search=winter").json()["total"], 0)
        self.assertEqual(self.c.delete(url + "?revision=2").status_code, 200)
        self.assertEqual(self.c.get("/posts?search=Revised").json()["total"], 0)

    def test_draft(self):
        r = self.c.post(
            "/posts",
            json=self.post(
                accounts=[], action="draft", media=None, title="No channels"
            ),
        )
        self.assertEqual(r.status_code, 200)
        self.assertEqual(
            self.c.get("/posts?status=draft&search=channels").json()["total"], 1
        )

    def test_validation(self):
        for b in [
            self.post(kind="story", accounts=[self.accounts["x"]]),
            self.post(accounts=[self.accounts["youtube"]]),
            self.post(due=now() - 100),
            self.post(kind="reel"),
            self.post(media=None),
        ]:
            self.assertEqual(self.c.post("/posts", json=b).status_code, 422)
        self.assertEqual(
            self.c.post(
                "/media", files={"file": ("wrong.jpg", b"garbage")}
            ).status_code,
            422,
        )

    def test_permissions(self):
        member = dict(
            email="reader@example.test",
            password=password,
            name="Reader",
            modules=["calendar"],
        )
        self.assertEqual(self.c.post("/subadmins", json=member).status_code, 200)
        reader = session(member["email"])
        self.assertEqual(reader.get("/posts").status_code, 200)
        self.assertEqual(reader.get("/library").status_code, 200)
        self.assertEqual(
            reader.put("/media/" + self.media["id"], json={}).status_code, 403
        )
        self.assertEqual(
            reader.put(
                "/posts/1/move", json={"due": now() + 60, "revision": 1}
            ).status_code,
            403,
        )
        self.assertEqual(
            reader.put(
                "/accounts/1/company", json={"previous": 1, "company": 2}
            ).status_code,
            403,
        )
        self.assertEqual(reader.post("/posts", json=self.post()).status_code, 403)
        self.assertEqual(reader.get("/subadmins").status_code, 403)
        self.assertEqual(
            self.c.post(
                "/companies",
                json={"name": "x"},
                headers={"origin": "https://elsewhere.invalid"},
            ).status_code,
            403,
        )
        member.update(email="editor@example.test", role="admin")
        self.assertEqual(self.c.post("/subadmins", json=member).status_code, 200)
        self.assertEqual(session(member["email"]).get("/subadmins").status_code, 200)
        self.assertEqual(self.c.delete("/subadmins/1").status_code, 403)

    def test_sandbox_concurrency(self):
        r = self.c.post(
            "/posts", json=self.post(action="now", kind="story", title="Stories")
        )
        self.assertEqual(r.status_code, 200)
        with ThreadPoolExecutor(max_workers=5) as pool:
            self.assertEqual(sum(pool.map(lambda _: tick(), range(8))), 2)
        p = self.c.get("/posts?search=Stories").json()["items"][0]
        self.assertEqual(
            [d["status"] for d in p["deliveries"]], ["simulated", "simulated"]
        )
        self.assertEqual(
            self.c.delete("/posts/" + str(p["id"]) + "?revision=1").status_code, 409
        )
        self.assertEqual(self.c.delete("/media/" + self.media["id"]).status_code, 409)

    def test_private_media(self):
        i = self.media["id"]
        anon = TestClient(app)
        self.assertEqual(anon.get("/media/" + i).status_code, 401)
        self.assertEqual(
            anon.get(signed(i).replace("/api/assets/", "/assets/")).status_code, 200
        )
        self.assertEqual(
            anon.get(
                signed(i).replace("/api/assets/", "/assets/").replace(i, "other")
            ).status_code,
            403,
        )
        self.assertEqual(
            self.c.get("/media/" + i, headers={"range": "bytes=1-10"}).status_code, 206
        )

    def upload_photo(self, name, **params):
        r = self.c.post(
            "/media",
            params=params,
            files={"file": (name + ".png", image(), "image/png")},
        )
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["id"]

    def browse(self, **params):
        r = self.c.get("/library", params=params)
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()

    def test_filing_and_metadata_revision(self):
        name = "Aquarelle 67"
        media = self.upload_photo(
            "aquaRAW",
            company=self.company,
            account=self.accounts["instagram"],
            title=name,
            kind="story",
        )
        item = self.browse(
            search="QUARELLE", company=self.company, network="instagram", kind="story"
        )["items"][0]
        self.assertEqual(item["id"], media)
        self.assertEqual(item["accounts"], [self.accounts["instagram"]])
        self.assertEqual(self.browse(search=name, kind="image")["total"], 0)
        self.assertEqual(self.browse(search=name, end=item["created"])["total"], 0)
        self.assertEqual(self.browse(search=name, start=item["created"])["total"], 1)
        target = dict(
            title="Autumn 432",
            company=self.company,
            account=0,
            kind="image",
            revision=item["revision"],
        )
        url = "/media/" + media
        self.assertEqual(self.c.put(url, json=target).status_code, 200)
        self.assertEqual(self.c.put(url, json=target).status_code, 409)
        self.assertEqual(self.browse(search=name)["total"], 0)
        self.assertEqual(
            self.browse(search="aquaRAW", account=self.accounts["instagram"])["total"],
            0,
        )
        self.assertEqual(
            self.browse(company=self.company, search="Autumn 432")["total"], 1
        )
        self.assertEqual(self.c.delete(url).status_code, 200)

    def test_file_reuse_keeps_filters_on_matching_post(self):
        f = self.upload_photo("brushset23")
        self.assertEqual(self.browse(search="brushset23", unfiled=True)["total"], 1)
        ids = []
        for net, title, kind in [
            ("facebook", "Coloured clay", "image"),
            ("instagram", "Orange poster", "story"),
        ]:
            r = self.c.post(
                "/posts",
                json=self.post(
                    title=title,
                    kind=kind,
                    accounts=[self.accounts[net]],
                    caption="#doubleuse",
                    media=f,
                ),
            )
            ids.append(r.json()["id"])
        self.assertEqual(self.browse(search="brushset23", unfiled=True)["total"], 0)
        found = self.browse(company=self.company, search="#DoubleUse")
        self.assertEqual(found["total"], 1)
        self.assertEqual(found["items"][0]["uses"], 2)
        self.assertEqual(
            self.browse(search="Coloured clay", network="instagram")["total"], 0
        )
        self.assertEqual(
            self.browse(search="orange poster", network="instagram", kind="story")[
                "total"
            ],
            1,
        )
        self.assertEqual(
            self.browse(
                search="brushset23", kind="story", account=self.accounts["facebook"]
            )["total"],
            0,
        )
        self.assertEqual(self.c.get("/posts", params=dict(media=f)).json()["total"], 2)
        self.assertEqual(self.c.delete("/media/" + f).status_code, 409)
        for i in ids:
            self.assertEqual(self.c.delete(f"/posts/{i}?revision=1").status_code, 200)
        self.assertEqual(self.browse(search="brushset23", unfiled=True)["total"], 1)

    def test_regroup_and_file_validation(self):
        company = self.c.post("/companies", json=dict(name="West Office")).json()["id"]
        self.c.post(
            "/connect", json=dict(name="Office HQ", company=company, network="linkedin")
        )
        a = next(
            a["id"]
            for a in self.c.get("/workspace").json()["accounts"]
            if a["name"] == "Office HQ"
        )
        f = self.upload_photo("West99", account=a)
        self.assertEqual(
            self.c.put(
                "/media/" + f, json=dict(account=a, company=self.company, revision=1)
            ).status_code,
            422,
        )
        self.assertEqual(
            self.c.put(
                "/media/" + f, json=dict(account=a, kind="reel", revision=1)
            ).status_code,
            422,
        )
        url = f"/accounts/{a}/company"
        move = dict(previous=company, company=self.company)
        self.assertEqual(self.c.put(url, json=move).status_code, 200)
        self.assertEqual(self.c.put(url, json=move).status_code, 409)
        self.assertEqual(self.browse(search="West99", company=company)["total"], 0)
        self.assertEqual(self.browse(search="West99", company=self.company)["total"], 1)
        self.assertEqual(self.c.get("/library/folders").json()["accounts"][str(a)], 1)
        self.assertEqual(
            self.c.put(
                "/media/" + f, json=dict(company=company, revision=1)
            ).status_code,
            200,
        )
        self.assertEqual(self.c.delete(f"/companies/{company}").status_code, 409)

    def test_schedule_groups_and_overrides(self):
        fb, ig, x = [self.accounts[n] for n in ("facebook", "instagram", "x")]
        t = now() + 3600
        body = self.post(
            accounts=[fb, ig, x, ig],
            due=t,
            title="Combined queue",
            overrides={x: dict(caption="X edition", due=t + 3600)},
        )
        r = self.c.post("/posts", json=body)
        self.assertEqual(r.status_code, 200, r.text)
        self.assertEqual(len(r.json()["ids"]), 2)
        cards = self.c.get("/posts", params=dict(search="combined queue")).json()[
            "items"
        ]
        self.assertEqual([c["due"] for c in cards], [t, t + 3600])
        self.assertEqual([d["account"] for d in cards[0]["deliveries"]], [fb, ig])
        self.assertEqual(cards[1]["caption"], "X edition")
        self.assertEqual(cards[1]["deliveries"][0]["account"], x)
        url = f"/posts/{cards[0]['id']}/move"
        self.assertEqual(
            self.c.put(url, json=dict(revision=1, due=now() - 100)).status_code, 422
        )
        change = dict(revision=1, due=t + 200)
        self.assertEqual(self.c.put(url, json=change).status_code, 200)
        self.assertEqual(self.c.put(url, json=change).status_code, 409)
        self.assertEqual(
            self.c.get(
                "/posts", params=dict(search="combined queue", end=t + 201)
            ).json()["items"][0]["due"],
            t + 200,
        )

    def test_invalid_override_is_atomic(self):
        body = self.post(
            title="Atomic transaction",
            overrides={self.accounts["instagram"]: dict(due=now() - 60)},
        )
        self.assertEqual(self.c.post("/posts", json=body).status_code, 422)
        body["overrides"] = {self.accounts["x"]: dict(caption="Wrong account")}
        self.assertEqual(self.c.post("/posts", json=body).status_code, 422)
        self.assertEqual(
            self.c.get("/posts", params=dict(search="Atomic transaction")).json()[
                "total"
            ],
            0,
        )

    def test_text_and_draft_move(self):
        body = self.post(
            title="Contact hours",
            kind="text",
            media=None,
            accounts=[self.accounts["linkedin"]],
            action="draft",
        )
        result = self.c.post("/posts", json=body).json()
        self.assertEqual(
            self.c.put(
                f"/posts/{result['id']}/move", json=dict(due=now() - 100, revision=1)
            ).status_code,
            200,
        )
        page = self.c.get(
            "/posts",
            params=dict(
                company=self.company,
                network="linkedin",
                kind="text",
                status="draft",
                search="contact hours",
            ),
        ).json()
        self.assertEqual(page["total"], 1)
        self.assertEqual(page["items"][0]["revision"], 2)
        self.assertEqual(
            self.c.get(
                "/posts",
                params=dict(account=self.accounts["facebook"], search="contact hours"),
            ).json()["total"],
            0,
        )

    def test_sort_and_pagination(self):
        for n in ("b", "a", "c"):
            self.upload_photo("sortcase" + n)
        page = self.browse(search="SORTCASE", order="name", limit=1, offset=1)
        self.assertEqual(page["total"], 3)
        self.assertEqual(page["items"][0]["name"], "sortcaseb.png")
        self.assertEqual(
            self.browse(search="sortcase", order="recent")["items"][0]["name"],
            "sortcasec.png",
        )
        self.assertEqual(
            self.browse(search="sortcase", order="oldest")["items"][0]["name"],
            "sortcaseb.png",
        )

    def test_env_aliases(self):
        from app.social.oauth import keys

        with patch.dict(
            os.environ,
            dict(
                META_CLIENT_ID="",
                META_CLIENT_SECRET="",
                GOOGLE_CLIENT_ID="",
                GOOGLE_CLIENT_SECRET="",
                FACEBOOK_APP_ID="meta",
                FACEBOOK_APP_SECRET="s",
                YOUTUBE_CLIENT_ID="google",
                YOUTUBE_CLIENT_SECRET="y",
            ),
        ):
            self.assertEqual(keys("facebook"), ("meta", "s"))
            self.assertEqual(keys("instagram"), ("meta", "s"))
            self.assertEqual(keys("youtube"), ("google", "y"))
            os.environ["META_CLIENT_ID"] = "explicit"
            self.assertFalse(all(keys("facebook")))


class ProviderContracts(unittest.TestCase):
    def setUp(self):
        self.a = dict(
            id=0, external="123", token=seal({"access_token": "test"}), expires=0
        )
        self.p = dict(
            title="Test", caption="Caption", kind="reel", privacy="private", kids=False
        )
        self.m = dict(id="mock", size=4, video=True)
        path(self.m).write_bytes(b"data")

    def send(self, n, steps):
        calls = iter(steps)
        self.requests = []

        def handle(req):
            method, part, status, body, *headers = next(calls)
            self.requests.append(req)
            self.assertEqual(req.method, method)
            self.assertIn(part, str(req.url))
            return httpx.Response(
                status, json=body, headers=headers[0] if headers else {}
            )

        with httpx.Client(transport=httpx.MockTransport(handle)) as client:
            state, id = publish(client, {**self.a, "network": n}, self.p, self.m)
        self.assertIn(state, ["published", "submitted"])
        self.assertEqual(id, "ok")
        self.assertIsNone(next(calls, None))

    def test_ig(self):
        self.send(
            "instagram",
            [
                ("POST", "/123/media", 200, {"id": "c"}),
                ("GET", "/c?", 200, {"status_code": "FINISHED"}),
                ("POST", "/media_publish", 200, {"id": "ok"}),
            ],
        )
        self.assertIn(b"media_type=REELS", self.requests[0].content)

    def test_fb(self):
        for kind, edge in [("story", "video_stories"), ("reel", "video_reels")]:
            self.p["kind"] = kind
            self.send(
                "facebook",
                [
                    (
                        "POST",
                        edge,
                        200,
                        dict(
                            video_id="ok",
                            upload_url="https://rupload.facebook.com/upload",
                        ),
                    ),
                    ("POST", "/upload", 200, dict(success=True)),
                    ("POST", edge, 200, dict(success=True)),
                ],
            )
            self.assertEqual(self.requests[1].content, b"data")
        self.p["kind"] = "story"
        self.m["video"] = False
        self.send(
            "facebook",
            [
                ("POST", "/photos", 200, dict(id="photo")),
                ("POST", "photo_stories", 200, dict(post_id="ok")),
            ],
        )

    def test_x(self):
        self.send(
            "x",
            [
                ("POST", "/initialize", 200, {"data": {"id": "5"}}),
                ("POST", "/5/append", 200, {}),
                (
                    "POST",
                    "/5/finalize",
                    200,
                    {"data": {"processing_info": {"state": "pending"}}},
                ),
                (
                    "GET",
                    "media_id=5",
                    200,
                    {"data": {"processing_info": {"state": "succeeded"}}},
                ),
                ("POST", "/tweets", 201, {"data": {"id": "ok"}}),
            ],
        )
        self.assertEqual(
            json.loads(self.requests[-1].content)["media"]["media_ids"], ["5"]
        )

    def test_youtube(self):
        self.send(
            "youtube",
            [
                (
                    "POST",
                    "uploadType=resumable",
                    200,
                    {},
                    dict(location="https://www.googleapis.com/resume"),
                ),
                ("PUT", "/resume", 200, dict(id="ok")),
            ],
        )
        self.assertEqual(self.requests[-1].content, b"data")
        self.assertEqual(
            json.loads(self.requests[0].content)["status"]["privacyStatus"], "private"
        )

    def test_linkedin(self):
        step = dict(
            uploadUrl="https://www.linkedin.com/upload", firstByte=0, lastByte=3
        )
        self.send(
            "linkedin",
            [
                (
                    "POST",
                    "initializeUpload",
                    200,
                    dict(
                        value=dict(video="urn:li:video:v1", uploadInstructions=[step])
                    ),
                ),
                ("PUT", "/upload", 201, {}, dict(etag='"foo"')),
                ("POST", "finalizeUpload", 200, {}),
                ("GET", "/videos/", 200, dict(status="AVAILABLE")),
                ("POST", "/posts", 201, {}, {"x-restli-id": "ok"}),
            ],
        )
        self.assertEqual(
            json.loads(self.requests[2].content)["finalizeUploadRequest"][
                "uploadedPartIds"
            ],
            ["foo"],
        )

    def test_login_flows(self):
        init_db()
        with patch("app.social.oauth.keys", return_value=("cid", "secret")):
            for n in ["instagram", "facebook", "youtube", "linkedin", "x"]:
                args = parse_qs(urlsplit(start(n, "", 1, 1)).query)
                self.assertIn("state", args)
                if n == "x":
                    self.assertIn("code_challenge", args)

                def respond(req):
                    if req.method == "POST":
                        return httpx.Response(200, json={"access_token": "mock"})
                    if n in ("instagram", "facebook"):
                        return httpx.Response(
                            200,
                            json=dict(
                                data=[
                                    dict(
                                        id="fb",
                                        name="Page",
                                        access_token="p",
                                        instagram_business_account=dict(
                                            id="ig", username="name"
                                        ),
                                    )
                                ]
                            ),
                        )
                    if n == "x":
                        return httpx.Response(
                            200, json={"data": dict(id="x", username="author")}
                        )
                    if n == "linkedin":
                        return httpx.Response(200, json=dict(sub="li", name="member"))
                    return httpx.Response(
                        200,
                        json=dict(items=[dict(id="yt", snippet=dict(title="channel"))]),
                    )

                with httpx.Client(transport=httpx.MockTransport(respond)) as client:
                    self.assertEqual(
                        len(
                            list(
                                discover(
                                    client, dict(n=n, org="", verifier="v"), "code"
                                )
                            )
                        ),
                        1,
                    )


if __name__ == "__main__":
    unittest.main()
