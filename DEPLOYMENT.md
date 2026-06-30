# Deployment Notes

## Best deployment for this version

Use Render, Railway, Fly.io, or a VPS because this is an Express backend app.

Build/start settings:

```bash
npm install
npm start
```

Add environment variables from `.env.example` in the platform dashboard.

## Netlify warning

A direct Netlify upload can show static files, but the backend routes may not work unless you convert the API to Netlify Functions and move storage away from local files.

For a Netlify production version, convert to:

- Netlify static frontend
- Netlify Functions for `/api/*`
- Supabase/Postgres or Netlify Blobs for database
- Cloudinary/S3 for media
- External scheduler for post jobs

## Minimum production stack

Recommended:

```text
Frontend + backend: Render or Railway
Database: Supabase Postgres
Media: Cloudinary
AI: Anthropic Claude API
Snapchat: Official OAuth + Public Profile API + Marketing API
```
