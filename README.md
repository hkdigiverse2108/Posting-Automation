# Planner · Social calendar

A single workspace for a social media team. The React and TypeScript client uses Cabin, warm neutrals and yellow accents. FastAPI stores users, tasks, companies, publishing jobs and delivery history in SQLite. Uploads live on the same persistent disk. No extra queue service is needed.

## Start locally with Docker

Install Python 3.12 and Docker with Compose v2. Open a terminal in the extracted folder containing this file. On Windows use the Python launcher if needed, e.g. `py -3.12 backend/configure.py`.

```sh
python backend/configure.py
docker compose up --build -d
docker compose ps
```

Enter your email and a new password when prompted. The script writes your initial admin credentials and generates independent keys in `backend/.env`. Open [Planner](http://localhost:5173) and sign in. Use **localhost** consistently, including the port. Use `docker compose logs api` for startup errors. `docker compose down` keeps the named volume. Removing that volume removes stored content.

Both projects include .env and .env.example. The supplied files have no private values. If hidden files were skipped during extraction, copy each .env.example to .env first. The backend exits until keys are provided. Never put secrets in VITE variables. The existing administrator keeps the same password on an upgrade.

## Start without Docker on Windows

Install Python 3.12, Node.js 22.12+ or 24, and FFmpeg with both ffprobe and ffmpeg on PATH for video support. Use two PowerShell terminals, each starting in the project folder.

**Terminal 1**

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe configure.py
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --no-access-log
```

**Terminal 2**

```powershell
cd frontend
npm ci
npm run dev
```

On Linux or macOS, substitute `python3.12` for the launcher and `.venv/bin/python` for the Windows executable. Open [localhost:5173](http://localhost:5173). Vite proxies /api to port 8000. Running Docker and native mode together will conflict on the web port. Their data directories are independent.

## Group your companies and accounts

1. Sign in as the owner. Click **Add account** in the sidebar. Enter the brand name, for example Sunrise Studio, and choose **Create company**.
2. Select Instagram, enter a sandbox name and click **Add account**. Repeat for Facebook, LinkedIn, YouTube and X as needed. Multiple accounts can belong to the same platform. Click **Done**.
3. Use **Manage accounts → New company** for the next client. The small plus beside a company opens that group directly. Click the company name to see all its posts. Click an account to narrow the view. Use **All accounts** to reset it.
4. Drag an account onto another company name and confirm, or open **Manage accounts → pencil beside account → Move to → Save changes**. Account files and delivery history follow the account. Files stored only in a company folder stay there. To rename a company, use the pencil beside the company selector. Move its accounts and filed media before deleting an empty company.
5. **Team access** creates additional administrators and restricted sub-admins. Calendar viewers see all company folders. Schedule & upload grants shared publishing and editing rights across companies. Company folders organise one team workspace. They do not restrict which clients a team member can see.

## Schedule a reel, image, story, video or text post

1. In **Calendar**, click a date’s plus or an empty cell. Alternatively choose **Create post**. On a phone, tap the day number, then **Create on…**. Week and Day offer suggested times. Enter any precise time in the composer. Check the displayed browser time zone.
2. Choose the type, for example **Reel**. Set a future date and time. Add a short searchable calendar title. YouTube also uses this as the video title.
3. Select one or more destinations. **Select all** beside a company adds the compatible accounts shown in that group. Clear account search to include the full group. Changing type deselects incompatible accounts. Check the preview before saving.
4. Choose **Upload media** or **Library**. For a reel try a 9:16 H.264 MP4 with AAC audio, 1080 × 1920, about 10 seconds. Add a caption. For a story, notes stay internal, so put any visible text in the media. For YouTube choose the audience and visibility.
5. Optionally expand **Customise by account**. Tick **Custom time** or **Custom caption** on the desired account. Matching times and captions share a single card. Different values create independently editable cards with one shared upload. Clear custom times to use immediate publishing.
6. Choose **Save draft**, **Schedule** or **Simulate now**. Live mode replaces the last option with **Post now**. Simulations never contact providers. Leave the API running for scheduled delivery. Task reminders in **Tasks** stay separate from the social publishing queue.
7. Click a calendar card to inspect the media, caption and each delivery. Use **Edit post** to change fields, **Save draft** to pause, **Delete** to cancel all pending deliveries on the card, or **Duplicate** for a new copy. Drag an editable card to a date in Month or Week and confirm the new time. This moves every destination shown in the confirmation. Moving a draft keeps it a draft.
8. When publishing starts the original is locked. Use **Duplicate** to create another post. Check uncertain results on the destination before retrying. Planner preserves the local record and does not import old social feeds or delete a post from a provider.

## Find and reuse content

Open **Media library → company → account**. Use the top breadcrumbs to go back. The sidebar also changes folders. **View all** expands long lists. **Files** counts distinct uploads, including files attached to posts. **Posts** includes scheduled, draft, completed and text-only posts. Choose the tab before filtering dates.

| Goal | Steps |
|---|---|
| Find a reel by caption or content name | Use Ctrl+K or Cmd+K, type part of the text, then choose Reel. Search also matches filenames, account names and companies. |
| Find what went out last month | Under Posts, select Filters, set From and To and choose a delivery status. The range includes both local dates. Submitted items may still be processing. |
| Find recently uploaded files | Under Files, use upload dates and Newest first. Switch between grid and list. At company level, filter by platform. |
| File a new upload | Choose Upload media, drop or select a file, enter its content name, company, optional account and type. Save it without publishing. Files without a company or account appear in Unfiled until linked. |
| Move an existing upload | Open it and use Organise. Renaming a file keeps saved captions and titles intact. Each file has one optional home folder. It also appears under every account using it in a post. |
| Reuse a file | Open it to preview, download, view all its linked posts or select Create post. After saving, choose View in calendar to jump to the first saved date. Delete is available for unused files. |
| Search the whole calendar | Clear the company selection and type in the calendar search. List searches across dates. Use Filters for range, format, network and delivery status. |

## Upgrade a previous Planner installation

Stop the old service between publishing windows. Make a separate backup of the full data directory or Docker volume and the matching backend environment. Preserve the original JWT_SECRET and TOKEN_KEY. Keep the previous owner credentials and existing data. **Do not overwrite your configured .env with the blank template.** For Docker use the same Compose project name and named volume. For native mode keep the database, its WAL sidecars and the media folder together under backend/data or use an absolute DATA_DIR. First test on a separate copy in sandbox mode. Existing Planner posts automatically populate the account folders. The new metadata table and search indexes are installed on startup. Unused older uploads appear under Unfiled. This build uses Planner’s SQLite schema and cannot import a Postiz database directly.

## Live connections

To check the settings without sending network requests use `docker compose exec api python check_setup.py` or run `python check_setup.py` inside backend with its virtual environment activated. The check reports missing tools, credential pairs and the exact callback URL. It never prints passwords or tokens.

Read [Provider setup](PROVIDERS.md) before turning on live mode. Deploy behind HTTPS first. Enter your exact public origin in SITE_URL without a trailing slash or path. Set LIVE_PUBLISH=true, configure credentials, and recreate both services. Sandbox accounts cannot send live posts. Use a fresh production volume for a clean account list. Authorize each account and confirm the selected destination. Start with controlled test accounts and private YouTube uploads.

## Production checklist

- This is a single-server deployment. Use one always-on API container with a persistent local disk, three background delivery threads and a reliable system clock. Avoid ephemeral filesystems, sleeping hosts, multiple API replicas and network shares for SQLite. Docker maps the UI only to 127.0.0.1:5173. Use a TLS proxy on the host, e.g. the supplied Caddyfile.example, with the real domain and DNS. Keep port 8000 private. Serve from the site root. Do not expose the Vite dev server.
- The proxy should preserve the origin, allow media uploads and byte ranges, and avoid logging signed query strings, OAuth codes and cookies. The bundled Nginx caps uploads at 251 MiB and rate-limits sign-in attempts. Adjust both Nginx and MAX_MB if increasing the 250 MiB app limit. Confirm /api/health returns {"ok":true}. Recreate web after changing the API container address.
- Keep .env and backups private. After successful first login remove the bootstrap password value from the deployed environment. Changing it does not reset an existing password. Protect TOKEN_KEY separately from the database. Losing it requires reconnecting accounts. Changing JWT_SECRET signs everyone out and invalidates temporary media links. Cookies expire after 12 hours. Disconnecting removes local credentials. Revoke access at the social platform if needed.
- Back up the entire /data volume (database, sidecar files and media) while the app is stopped between publishing windows. Restore the directory and matching keys together. Monitor free space, check the Failed and Check delivery filters and review logs. Uploaded but unused files stay in the library until deleted.
- To reuse a previous local Planner database, stop the original server, back it up, and copy the database with any WAL sidecars to backend/data/planner.db **before first native startup**. Test the migration on a copy. Original users and tasks are retained. Existing sub-admin calendar permissions now permit reading the shared calendar, so review these before adding company data. No previous credentials, database, virtual environment or generated dependencies are shipped.
- Before public use, complete each provider’s review, consent, privacy, data-deletion and branding requirements. Test your configured account types and media formats end to end. Provider policies, quotas and paid access can change.

## Timing and delivery

The browser displays its local timezone. Social posts store UTC Unix seconds. The scheduler checks for due work every five seconds by default. The selected time starts delivery, including upload and platform-side processing. Large uploads and queues can delay visibility. If the server is offline, overdue scheduled jobs run when it starts again. Drafts are never picked up. The calendar refreshes every ten seconds while visible.

| State | Meaning |
|---|---|
| Scheduled | Saved and waiting for its time or an available worker |
| Publishing | Claimed for one account |
| Simulated | Sandbox processing completed locally |
| Published | A provider returned a new post ID |
| Submitted | Provider accepted the request, but final processing or visibility is unconfirmed |
| Failed | A provider rejected the request or a known prerequisite was missing |
| Check delivery | An uncertain response or a worker interrupted for over an hour. Check the platform before retrying |

Scheduled work is claimed in a transaction. One account runs one delivery at a time. A timeout may occur after a provider has accepted a post. Review the destination, then retry only the affected account if necessary. There is no automatic retry of uncertain writes or continuous reconciliation of provider-side removals.

## Engineering

- frontend/src/pages/CalendarPage.tsx contains the calendar, filters and paged list. The components under frontend/src/modules/social handle accounts, composer, previews and library.
- backend/app/api/routes contains the FastAPI routes. backend/app/social holds OAuth, provider requests and the worker. backend/app/db manages schema and FTS5 trigram search with a Unicode fallback.
- From backend run `python -m unittest discover -s tests -v` with dependencies installed. Tests use disposable data, a local HTTP client and mocked social APIs. From frontend run `npm run build` for TypeScript checks and the production bundle.
