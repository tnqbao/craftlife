# CraftLife deployment

Frontend: Cloudflare Pages, Next.js static export.
Build command: `npm run build`; output directory: `out`.
Set `NEXT_PUBLIC_API_URL=https://api-craftlife.gauas.com` during build.
Seed models retain their /models/:slug paths; newly published models use /model?slug= to work on the static host.

Backend: Go image in a registry accessible to the cluster. Build using backend/Dockerfile.
Use a versioned image tag, then:

```sh
helm upgrade --install craftlife deploy/helm/craftlife -n production --atomic --wait \
  --set image.repository=docker.io/gauaslab/craftlife-api --set image.tag=20261230-1
```

Required Secret: craftlife-api-secrets (DATABASE_URL, MINIO_ACCESS_KEY, MINIO_SECRET_KEY, ADMIN_PASSWORD, AUTH_SECRET). Provision through authorized secret management; do not commit secret values. The chart supplies internal MinIO DNS and CORS origins. Ingress hostname api-craftlife.gauas.com must also be routed through the existing master Cloudflare Tunnel to Traefik. No public PostgreSQL access is required.

Verify /healthz and /api/models, then configure the frontend's custom domain.
