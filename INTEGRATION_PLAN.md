# Integration Plan

## Phase 1: Current starter

Already included:

- Auth with sessions
- Claude reply/caption/profile/ad copy endpoints
- Manual inbox workflow
- Post scheduling table
- Ads draft workflow
- Mock Snapchat connection

## Phase 2: Production data

Replace local JSON file storage with:

- PostgreSQL tables: users, media, posts, inbox, brand_settings, optimizations, ad_campaigns, audit_logs, oauth_tokens
- Cloudinary or S3 for media files
- Encrypted secrets/tokens

## Phase 3: Snapchat Public Profile API

Add official OAuth flow:

1. Redirect user to Snapchat OAuth.
2. Receive callback.
3. Store encrypted access/refresh tokens.
4. Let user select Public Profile.
5. Upload encrypted media through the Public Profile API media flow.
6. Create Story / Spotlight / Saved Story posts.
7. Pull analytics back into dashboard.

## Phase 4: Snapchat Ads API

Add these production features:

1. Sync ad accounts.
2. Create campaigns.
3. Create ad squads.
4. Upload media.
5. Create creatives.
6. Create ads.
7. Pause / resume ads.
8. Pull performance metrics.
9. Claude optimization loop: analyze CTR, spend, CPA, replies, and recommend new creatives.

## Phase 5: Messaging

Safe options:

- Manual approval: paste or forward message, Claude suggests reply, human sends.
- Approved Snap Messaging API: use only if Snap grants allowlist access.
- WhatsApp Business API: recommended for full auto-replies and lead qualification.

Do not build personal-account automation, app scraping, or private API login bots.


## Contacts + broadcast integration plan

### Safe default mode

The dashboard stores a local contact list and broadcast drafts. Contacts can be imported manually and marked as opted-in. Broadcasts can target everyone marked opted-in or selected contacts.

### What it does not do

The app does not pull Snapchat private friends, private contacts, or private DMs through Login Kit. That data is not available through normal Snap Kit access. Do not add scripts that log into Snapchat Web/app or use private APIs.

### Approved API mode later

If Snap grants access to the relevant Messaging API, replace the manual `broadcasts` flow with:

1. OAuth token storage
2. Approved profile/account lookup
3. Recipient/conversation sync from allowed endpoints only
4. Message preview in dashboard
5. Human approval button
6. Send through official API
7. Store delivery result + audit log

### Better automation route

For real auto-replies and broadcasts, send Snapchat traffic to WhatsApp Business or your website form. Then automate replies through approved WhatsApp/email/SMS providers where the user opted in.
