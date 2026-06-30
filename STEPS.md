# Right steps to make the Snapchat growth panel work

## 1. Deploy it correctly

This app is an Express backend app. For now, deploy the full app to one of these:

- Render
- Railway
- Fly.io
- VPS

Netlify can host a static frontend, but this project uses backend sessions, JSON storage, uploads, and scheduled jobs. Those need a normal Node server or a proper conversion to Netlify Functions + external database/storage.

## 2. Add environment variables

Create `.env` from `.env.example`:

```env
SESSION_SECRET=make-a-long-random-secret
APP_BASE_URL=https://your-domain.com
CLAUDE_API_KEY=sk-ant-your-key
CLAUDE_MODEL=claude-sonnet-4-6
SNAP_CLIENT_ID=
SNAP_CLIENT_SECRET=
SNAP_REDIRECT_URI=https://your-domain.com/api/snapchat/callback
SNAP_AD_ACCOUNT_ID=
```

Restart the server after changing `.env`.

## 3. Create your dashboard account

Open the app and register with:

- Name
- Email
- Password

Then login with email + password.

## 4. Set brand settings first

Go to **Brand settings** and fill in:

- Brand name
- Product/offer
- Audience
- Tone
- Language
- Website
- WhatsApp link
- Main CTA

Claude uses this for replies, captions, broadcast messages, account optimization, and ad copy.

## 5. Add contacts manually

Go to **Contacts & broadcast**.

Add contacts one by one with:

- Display name
- Snapchat username
- Channel
- Email/phone if you have it
- Tags
- Opt-in status
- Notes

Important: normal Snapchat developer access cannot fetch your private friends list or private contacts. This dashboard stores your own contact/lead list.

## 6. Import a contacts list

Paste one contact per line:

```text
@username, Name, tags, yes
@username2, Name 2, warm lead, no
```

Use `yes` only for people who gave permission / are okay receiving updates.

## 7. Send everyone a message safely

Go to **Broadcast draft builder**.

Choose:

- Everyone marked opted-in
- Or selected contacts only

Then either write a message or click **Claude broadcast**.

This saves a broadcast draft. You can copy the message and send it manually, or connect an approved Messaging API later.

## 8. Do not automate private Snapchat DMs without approval

This project intentionally does not log into Snapchat, scrape friends, or auto-DM private users. That can risk account restrictions or bans.

The safe routes are:

- Manual sending with Claude drafts
- WhatsApp Business automation for opted-in leads
- Approved Snap Messaging API access if Snap grants it

## 9. Ads panel

Use **Ads panel** to create ad drafts and Claude ad copy.

To launch ads from the panel later, you need:

- Snap Business Manager
- Snap ad account
- Payment method/funding source
- Snapchat Marketing API access
- OAuth integration
- Ad account ID

## 10. Production upgrade

Before using this with real customers, upgrade:

- JSON database → PostgreSQL/Supabase
- Local uploads → Cloudinary/S3
- Session store → Redis/Postgres session store
- Tokens → encrypted database storage
- Scheduler → queue/worker system
