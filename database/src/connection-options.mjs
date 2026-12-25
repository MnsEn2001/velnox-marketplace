// Explicit local-only plaintext; all remote connections require verified TLS.
// Strip URL SSL parameters so pg cannot override rejectUnauthorized with parser defaults.
export function databaseConnectionOptions(raw) {
  if (!raw) throw new Error("DATABASE_URL is required");
  const url=new URL(raw);
  if (!["postgres:","postgresql:"].includes(url.protocol) || !url.hostname) throw new Error("Invalid database URL");
  const local=["localhost","127.0.0.1","[::1]"].includes(url.hostname);
  // Reject query-based endpoint overrides and untrusted CA/key files.
  for(const key of url.searchParams.keys()) {
    if(!["sslmode","channel_binding","application_name"].includes(key)) throw new Error("Unsupported database URL option");
  }
  const mode=url.searchParams.get("sslmode");
  if (!local && mode && !["require","verify-ca","verify-full"].includes(mode)) throw new Error("Remote database requires TLS");
  url.searchParams.delete("sslmode");
  return {connectionString:url.href,ssl:local&&mode==="disable"?false:{rejectUnauthorized:true},connectionTimeoutMillis:5000,query_timeout:15000};
}
