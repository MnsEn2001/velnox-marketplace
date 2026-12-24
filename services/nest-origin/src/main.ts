import { createOrigin, originAddress } from "./app.js";

async function main() {
  const { host, port } = originAddress(process.env);
  const app = await createOrigin();
  app.enableShutdownHooks();
  await app.listen(port, host);
  console.log(JSON.stringify({ event: "nest_origin_listening", host, port }));
}

void main().catch(() => {
  console.error("Nest origin failed to start; verify HOST, PORT and availability.");
  process.exitCode = 1;
});
