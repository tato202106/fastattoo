import { isTokenFormat } from "@/lib/auth/password";
import { sameOrigin } from "@/lib/rate-limit";
import { designsForClient } from "@/lib/requests/db";

export const runtime = "nodejs";

/**
 * « Mes tatouages » : dessins envoyés par les tatoueurs dans les conversations
 * du client. Le client n'a pas de compte : il donne les liens privés de ses
 * demandes, gardés sur son appareil. Rien n'est marqué comme lu.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req.headers, req.url)) return Response.json({ error: "Envoi refusé" }, { status: 403 });
  const body = (await req.json().catch(() => null)) as { tokens?: unknown } | null;
  const tokens = [...new Set((Array.isArray(body?.tokens) ? body.tokens : []).filter((t): t is string => typeof t === "string" && isTokenFormat(t)))].slice(0, 50);
  if (tokens.length === 0 || !process.env.DATABASE_URL) return Response.json({ designs: [] });
  try {
    return Response.json({ designs: await designsForClient(tokens) }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[mes-tatouages] lecture impossible :", e);
    return Response.json({ error: "Chargement impossible. Réessaie dans un instant." }, { status: 500 });
  }
}
