# Velnox App Router migration preview

A separate TypeScript/Next.js static export, not a replacement for the Vite apps. It provides role-specific navigation and honest unavailable-state panels. It does not send requests, accept passwords, use service secrets, or record payment data. Existing Vite buyer, seller and company flows remain the working implementations.

Install and build from this directory with Node 22+:

```sh
npm ci
VELNOX_PORTAL=shop npm run build
```

Set `VELNOX_PORTAL` to `seller` or `center` for the other sites. Each build exports only that role's root at `out/`. Build jobs can run in separate checkouts. For Cloudflare Pages use project root `platform/web-next`, build command `npm run build`, output `out`, and set the role as a build variable. Do not repoint live domains until the corresponding routes, authorization, and feature parity pass acceptance.

Do not add credentials, cookies, or private access data to the static bundle. Roll back simply by leaving the existing Vite build configuration in place.
