# CraftLife

A maker catalog for original 3D models. Next.js App Router, TypeScript, Tailwind CSS, shadcn-style Button, Three.js and Supabase.

## Run locally

npm ci
npm run build
npm run start -- --hostname 0.0.0.0 --port 8096

For development use npm run dev. The original Docker demo on port 8095 is separate and must not be replaced.

Built-in V1 and V2 are available without any account or database. Public assets are in public/assets and public/downloads. The original static site and files are retained in git history and in the repository root.

## Activate publishing

1. Create a Supabase project. In its SQL editor, run supabase/migrations/001_craftlife.sql once.
2. Create an admin user through Supabase Authentication (disable public signup if not needed).
3. In SQL editor, run: insert into public.admin_users (user_id) values ('REPLACE_WITH_AUTH_USER_UUID');
4. Copy .env.example to .env.local and set the project URL and anon/publishable key. Never use a service role key in the browser.
5. Rebuild. Visit /admin and sign in.

Studio supports uploads of GLB, cover photos and downloadable model files, print metadata, BOM and build notes. Published records are public; only admins can insert or update their own records. Storage assets are public even when a model is unpublished; do not upload private material. Bookmarks use device-local storage.

## Vercel

Push the Git repository to GitHub. Import it as a Next.js project in Vercel, configure the two public Supabase environment variables if publishing is required, then deploy. Add craftlife.gauas.com as the custom domain and configure the DNS records Vercel supplies. No server-side secrets or local Tailscale links are required. No live Supabase or Vercel credentials are bundled.

## Models

Both existing Docker designs and all STL/BLEND/GLB files are preserved. V2 board, fan and fit dimensions are assumptions for prototype purposes; thermal and physical print tests are pending.
