# SnapDash Growth Panel

A real starter dashboard for Snapchat content and growth workflows.

## What is included

- Register / login / logout
- Protected dashboard
- Brand settings used by AI
- Claude-powered reply suggestions
- Claude-powered Snapchat caption generation
- Snapchat account/profile optimization plans
- Media upload library
- Post scheduler queue
- Contacts / lead list manager
- Broadcast draft builder for opted-in or selected contacts
- Claude-powered broadcast message generator
- Snapchat ads draft builder
- Claude-powered ad copy generator
- Mock Snapchat Public Profile connection
- Audit logs

## Important compliance note

This project does **not** log into a personal Snapchat account, scrape DMs, or automate the mobile app. Those workflows can risk account bans. The code is designed around official API access and manual approval for replies.

For private Snapchat messages, the dashboard lets you paste messages and generate reply options. It also lets you manually save contacts and create broadcast drafts for opted-in contacts. Full automated messaging or reading private friends/DMs requires approved API access from Snap and should not be done with app scraping or private APIs.

## Run locally

```bash
npm install
cp .env.example .env
npm run dev
```

Open:

```text
http://localhost:3000
```

## Add Claude API

1. Create an API key in Anthropic Console.
2. Add it to `.env`:

```env
CLAUDE_API_KEY=sk-ant-...
CLAUDE_MODEL=claude-sonnet-4-6
```

3. Restart the server:

```bash
npm run dev
```

Then the dashboard can generate:

- Reply options
- Captions
- Broadcast messages
- Profile optimization plans
- Ad copy

If no Claude key is set, the dashboard falls back to simple templates.

## Snapchat APIs

### Public Profile posting

The dashboard has scheduling and post queue logic. Actual auto-posting requires Snapchat Public Profile API access/allowlisting and a proper OAuth integration.

### Ads

The Ads panel creates campaign drafts and Claude ad copy. Actual launch/edit/sync with Snapchat Ads requires:

- Snap Business Manager
- OAuth app
- Snapchat Marketing API access
- Ad account ID
- Approved scopes

The placeholder connector is in:

```text
services/snapchatAds.js
```

## Production deployment recommendation

This version is an Express server. Deploy it to:

- Render
- Railway
- Fly.io
- VPS

Netlify can host the frontend, but this Express backend, local JSON database, and local uploads are not production-safe on Netlify Functions without conversion.

For production use, upgrade storage to:

- PostgreSQL or Supabase for database
- Cloudinary or S3 for media
- Redis/BullMQ or a managed scheduler for scheduled jobs
- Encrypted token storage for Snapchat OAuth tokens

## Environment variables

See `.env.example`.


## Contacts and broadcast module

New routes included:

```text
GET    /api/contacts
POST   /api/contacts
POST   /api/contacts/import
PATCH  /api/contacts/:id
DELETE /api/contacts/:id
POST   /api/ai/broadcast-copy
GET    /api/broadcasts
POST   /api/broadcasts
PATCH  /api/broadcasts/:id
DELETE /api/broadcasts/:id
```

Import format:

```text
@username, Name, tags, yes
@username2, Name 2, cold lead, no
```

Broadcasts are saved as manual-ready drafts. The app does not auto-DM private Snapchat friends unless you later replace the connector with approved official API access.

## What to do next

See `STEPS.md` for the exact setup flow.
