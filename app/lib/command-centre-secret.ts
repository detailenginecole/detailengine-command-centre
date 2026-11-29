import { readAppSecret } from "./app-secret";

export async function commandCentreSyncSecret() {
  if (!process.env.VERCEL && !process.env.VERCEL_ENV) {
    return process.env.DETAILENGINE_SYNC_SECRET?.trim() || null;
  }
  return readAppSecret("command_centre_sync_secret");
}
