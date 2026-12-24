# NestJS origin foundation

Runs independently of the existing Bun/Vite/Worker applications. It is not a
replacement endpoint for marketplace traffic yet. Requires Node 22 and npm.

```sh
cd services/nest-origin
npm ci
npm test
npm start
```

Defaults to `127.0.0.1:8080`; set `HOST=0.0.0.0` explicitly for a private
container network. `GET /health/live` confirms the process responds.
`GET /health/ready` confirms Nest HTTP is able to accept requests, with
`scope: "http-only"` and no dependency checks. Neither endpoint verifies
PostgreSQL, Redis, Stripe or marketplace routes. Do not use this readiness to
switch marketplace traffic before adding and verifying those integrations.
