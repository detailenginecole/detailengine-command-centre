import { getVercelOidcToken } from "@vercel/oidc";

const endpoint = "https://pcegpghnijnesltfbbaa.supabase.co/functions/v1/detailengine-app-secret";
type Operation = "read" | "status";
type AppSecret = "openai_api_key" | "foreplay_api_key" | "higgsfield_api_key" |
  "google_maps_places_api_key" | "command_centre_sync_secret";

export class AppSecretUnavailable extends Error {
  constructor() { super("Supabase application secret lookup could not be verified."); }
}

async function request(operation: Operation, keys: readonly AppSecret[]) {
  if (typeof window !== "undefined") throw new AppSecretUnavailable();
  const environment = process.env.VERCEL_ENV;
  if (environment !== "production" && environment !== "preview") {
    if (process.env.VERCEL) throw new AppSecretUnavailable();
    return null;
  }
  const publishable = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_CREATIVE_SUPABASE_PUBLISHABLE_KEY;
  if (!publishable) throw new AppSecretUnavailable();
  try {
    const token = await getVercelOidcToken();
    const response = await fetch(endpoint, {
      method: "POST",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: {
        apikey: publishable,
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({ operation, keys }),
    });
    if (operation === "read" && response.status === 404) {
      const status = await response.json() as { error?: string };
      if (status.error === "secret_not_configured") return null;
    }
    if (!response.ok) throw new AppSecretUnavailable();
    return await response.json() as { value?: string; configured?: Partial<Record<AppSecret, boolean>> };
  } catch {
    throw new AppSecretUnavailable();
  }
}

export async function readAppSecret(key: AppSecret): Promise<string | null> {
  const result = await request("read", [key]);
  if (!result) return null;
  if (typeof result.value !== "string" || !result.value.trim()) throw new AppSecretUnavailable();
  return result.value;
}

export async function appSecretStatus(keys: readonly AppSecret[]) {
  const result = await request("status", keys);
  return result?.configured ?? {};
}
