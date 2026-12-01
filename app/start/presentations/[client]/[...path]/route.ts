import { createHash } from "node:crypto";
import { requireDetailEngineUser } from "../../../../lib/auth";
import { createSupabaseServerClient } from "../../../../lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request, context: { params: Promise<{client: string; path: string[]}> }) {
  const {client, path} = await context.params;
  const user = await requireDetailEngineUser(new URL(request.url).pathname);
  if (!user) return new Response(null, {status: 403});
  if (!/^[0-9a-f-]{36}$/.test(client) || path.some(part => !/^[a-z0-9][a-z0-9._-]*$/i.test(part))) return new Response(null, {status: 404});
  const db = await createSupabaseServerClient();
  const {data, error} = await db.from("sales_presentation_assets").select("content_b64,mime").eq("client_id", client).eq("path", path.join("/")).maybeSingle();
  if(error || !data) return new Response(null,{status:error ? 503 : 404});
  const bytes = Buffer.from(data.content_b64, "base64");
  const headers = new Headers({"Content-Type":data.mime,"Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer"});
  if(data.mime === "text/html") {
    const hashes = Array.from(bytes.toString().matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi), match => "'sha256-"+createHash("sha256").update(match[1]).digest("base64")+"'");
    headers.set("Content-Security-Policy", "default-src 'none'; script-src "+hashes.join(" ")+"; img-src 'self' data: https:; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; frame-src 'self' https://www.google.com; connect-src https://vpic.nhtsa.dot.gov; base-uri 'none'; form-action 'none'; frame-ancestors 'self'");
  }
  return new Response(new Uint8Array(bytes), {headers});
}
