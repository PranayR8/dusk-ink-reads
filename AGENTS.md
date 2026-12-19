# Dusk Ink Reads — Agent Guidelines

## Stack & Deployment
- Framework: Astro 5 + Tailwind CSS + Keystatic CMS (/keystatic)
- Runtime & Hosting: Node 24 on Vercel (auto-deploys from GitHub PranayR8/dusk-ink-reads)
- Site config & monetization (Ko-fi): src/site.config.ts

## Rules
- Never modify or delete existing published novellas/chapters unless explicitly asked.
- Always run npm run build after code changes to verify zero Astro/TypeScript errors.
- Check mobile (~390px) and desktop layouts in /browser after UI changes.
- Never commit .env files, secrets, or API keys.
