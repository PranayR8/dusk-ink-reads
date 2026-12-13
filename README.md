# Dusk Ink Reads

Serialized web fiction platform built with **Astro 4**, **Tailwind CSS**, and **Keystatic CMS**, pre-loaded with 6 complete 8-chapter novellas (48 chapters) and custom editorial cover art.

## Local Development

```bash
npm install
npm run dev
```

- Reader site: `http://localhost:4321`
- Local Keystatic CMS editor: `http://localhost:4321/keystatic`

## Customizing Links (Ko-fi, Newsletter, Socials)

Edit `src/site.config.ts` to plug in your Ko-fi URL, email newsletter form endpoint (Buttondown, Formspree, or ConvertKit), and TikTok/social handle.

## Deploying to Vercel

1. Push this folder to a new GitHub repository (`dusk-ink-reads`).
2. In Vercel (`DuskInkReads` team), click **Add New → Project** and import `dusk-ink-reads`.
3. Leave build settings at defaults (Astro is auto-detected) and click **Deploy**.
4. In **Project Settings → Domains**, add `duskinkreads.com`.
5. (Optional) To publish new chapters from your browser at `https://duskinkreads.com/keystatic`, add `PUBLIC_GITHUB_OWNER` and `PUBLIC_GITHUB_REPO` in Vercel Environment Variables and redeploy.
