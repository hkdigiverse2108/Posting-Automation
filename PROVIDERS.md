# Connecting the five platforms

Use your own developer projects and authorised test accounts. Keep all client secrets on the server. Replace the example domain in every step.

1. Set SITE_URL to the HTTPS origin, e.g. `https://planner.example.com`.
2. Register the same redirect URL in each provider console, exactly `https://planner.example.com/api/connect/callback`. Include the /api prefix and no trailing slash. Both the Vite and Nginx proxies strip /api before forwarding requests to FastAPI.
3. Populate the keys below in backend/.env. Enable LIVE_PUBLISH=true only when ready. Run `docker compose up -d --build --force-recreate` or restart the native server.
4. Sign in as an administrator, open Add account, pick a company and platform, then authorise. Choose accounts on the return screen within ten minutes. Repeat for additional accounts. Repeating the connection with the same remote ID refreshes the credentials and keeps the existing group. Use the pencil to rename or move the account.
5. Schedule one test post. Confirm its appearance at the provider and check the per-account result inside Planner. Use a new sandbox environment to test without real network writes.

## Environment key mapping

Keep the frontend setting VITE_API_URL=/api. All credentials go in backend/.env. Leave the social fields empty for sandbox testing. The configuration script generates the local signing and token keys.

| Platform | Preferred credential pair | Also supported |
|---|---|---|
| Facebook and Instagram | META_CLIENT_ID, META_CLIENT_SECRET | FACEBOOK_APP_ID, FACEBOOK_APP_SECRET |
| LinkedIn | LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET | Same keys |
| YouTube | GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET | YOUTUBE_CLIENT_ID, YOUTUBE_CLIENT_SECRET |
| X | X_CLIENT_ID, X_CLIENT_SECRET | Use the OAuth 2.0 pair |

Use one complete pair per provider. The alias pair is read only if both preferred fields are empty. Register the Planner callback even if the same developer project is already used in Postiz. Keep the rest of Planner's own .env. Restart the services after saving changes.

## Composer behaviour

| Network | Text | Image | Reel or video | Story |
|---|---|---|---|---|
| Instagram professional | No | Feed | Reel | Business account only |
| Facebook Page | Yes | Feed | Reel or video upload | Image or video |
| LinkedIn member or organisation | Yes | Feed | Native video | No |
| YouTube channel | No | No | Video upload | No |
| X account | Yes | Post | Video attached to a post | No |

Planner supports one attachment per post. Use Customise by account for different captions or publishing times. Duplicate a draft when destinations need different media. Story notes stay inside Planner. For visible story text, add it to the photo or video before uploading. YouTube determines Shorts eligibility after upload. The title is used for YouTube and may accompany LinkedIn media. Verify visibility and audience for each YouTube upload. Other providers use their supported public publishing flows.

JPEG, PNG and WebP inputs are converted to JPEG with a white background where transparent. Images above 32 megapixels are rejected and the long edge is limited to 4096 px. Use MP4 with H.264 and AAC or no audio. For cross-posted reels use 1080 × 1920 at 30 fps, 4–60 seconds. Use square feed images under 5 MiB when sharing across platforms. These are conservative recommendations. Providers enforce further file, quota, caption, eligibility and account rules. X uses weighted text counts, so some text can be rejected even within the editor counter.

## Meta

Configure META_CLIENT_ID and META_CLIENT_SECRET with a Meta app ID and secret. The Graph version is configurable through META_VERSION, initially v27.0. The implementation uses a Facebook login, exchanges the user token for a longer-lived token, reads /me/accounts and stores only the selected Page credentials. Choose a managed Page for Facebook. For Instagram, link the professional Instagram profile to a Facebook Page first. If your app uses a Facebook Login for Business configuration, supply META_CONFIG_ID and select the necessary permissions in that configuration.

- Facebook requests pages_show_list, pages_read_engagement and pages_manage_posts.
- Instagram requests pages_show_list, pages_read_engagement, instagram_basic and instagram_content_publish. Business Manager setups may require further access or review.
- Facebook uses Page feed, photos, videos, video_reels, photo_stories and video_stories endpoints. Instagram creates a container, waits for processing and calls media_publish. Provider support depends on Page roles and eligibility.
- Meta must reach /api/assets/ over public HTTPS without an interstitial, VPN, login prompt or bot challenge. The application generates a temporary signed URL for the specific asset. Keep the query string out of logs. Reconnect if a Page token becomes invalid.

[Graph API](https://developers.facebook.com/docs/graph-api/) · [Instagram publishing](https://developers.facebook.com/documentation/instagram-platform/content-publishing) · [Page API](https://developers.facebook.com/docs/pages-api/) · [Meta Facebook collection](https://www.postman.com/meta/facebook/documentation/r56bjfd/facebook-api)

## LinkedIn

Set LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET. Enable Sign In with LinkedIn using OpenID Connect. Personal profiles use openid, profile and w_member_social. For Pages enter the numeric organisation ID and obtain w_organization_social with the appropriate Community Management access. The operator must have posting rights. Check the ID carefully because the Page label uses the entered ID. A successful OAuth handoff alone does not verify Page publishing rights.

Planner uses the REST Posts, Images and Videos APIs. LINKEDIN_VERSION defaults to 202611. Check the supported version list when deploying. Refresh is used when available, otherwise reconnect before the grant expires.

[Versioning](https://learn.microsoft.com/en-us/linkedin/marketing/versioning) · [Posts](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/posts-api) · [Images](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/images-api) · [Videos](https://learn.microsoft.com/en-us/linkedin/marketing/community-management/shares/videos-api)

## YouTube

Enable YouTube Data API v3 and create a Web application OAuth client. Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET. Configure the consent screen, authorised test users and redirect URL. The application requests youtube.upload and youtube.readonly, with offline access. Select the actual channel during Google consent. Uploads use videos.insert with a resumable session. A submitted ID confirms transfer, not final visibility. Review processing, copyright checks, privacy and audience in YouTube Studio. Testing-mode credentials may expire.

[Upload reference](https://developers.google.com/youtube/data/reference/rest/v3/videos/insert) · [Required functionality](https://developers.google.com/youtube/terms/required-minimum-functionality)

## X

Enable OAuth 2.0 user authentication for a confidential web app. Set X_CLIENT_ID and X_CLIENT_SECRET using the OAuth 2.0 credentials. Grant read and write access. This flow uses PKCE and tweet.read, tweet.write, users.read, media.write and offline.access. Ensure your project can use media upload and post creation and has sufficient API credits. Media is initialised, appended in chunks and finalised before creating the post.

[X media uploads](https://docs.x.com/x-api/media/initialize-media-upload) · [X posts](https://docs.x.com/x-api/posts/create-or-edit-post)

## Verification boundary

The included tests use synthetic responses and do not publish publicly. They exercise local account selection logic, request sequencing, validation, scheduling and storage. Developer access, app approval, provider-side processing, live token refresh and publication have to be verified with the credentials and deployment you control. A provider can reject a payload even if its local checks pass.
