import { clientIp, LIMITS, sameOrigin } from "@/lib/rate-limit";
import { tooMany } from "@/lib/rate-limit-db";
import { extractGeminiImage, geminiRequestBody, sniffImageType, TRYON_MAX_BYTES, tryOnConfig } from "@/lib/tryon";

export const runtime = "nodejs";
/** Un rendu prend en général 10 à 30 s. */
export const maxDuration = 60;

const json = (body: unknown, status: number) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readImage(v: FormDataEntryValue | null): Promise<{ mimeType: string; base64: string } | null> {
  if (!(v instanceof File) || v.size === 0 || v.size > TRYON_MAX_BYTES) return null;
  const bytes = new Uint8Array(await v.arrayBuffer());
  const mimeType = sniffImageType(bytes);
  return mimeType ? { mimeType, base64: Buffer.from(bytes).toString("base64") } : null;
}

/**
 * Rendu d'essayage par l'IA : reçoit la photo du client avec le dessin déjà
 * posé (aperçu simple) et le dessin original, renvoie la photo retouchée.
 * Rien n'est enregistré : la photo ne fait que passer.
 * Sans clé d'IA (GEMINI_API_KEY), répond 503 et le client garde l'aperçu simple.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req.headers, req.url)) return json({ error: "Envoi refusé" }, 403);
  const config = tryOnConfig(process.env);
  if (!config) return json({ error: "Le rendu par l'IA n'est pas encore activé.", fallback: true }, 503);

  const form = await req.formData().catch(() => null);
  const [composite, design] = await Promise.all([readImage(form?.get("photo") ?? null), readImage(form?.get("design") ?? null)]);
  if (!composite || !design) return json({ error: "Photo illisible ou trop lourde. Réessaie avec une autre photo." }, 422);

  const blocked = await tooMany(req, LIMITS.tryOn, [[LIMITS.tryOnDay, clientIp(req.headers)]]);
  if (blocked) return blocked;

  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${config.model}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKey },
      body: JSON.stringify(geminiRequestBody(composite, design)),
      signal: AbortSignal.timeout(55_000),
    });
    const data = (await res.json().catch(() => null)) as unknown;
    if (!res.ok) {
      console.error("[essayage] erreur de l'IA :", res.status, JSON.stringify(data).slice(0, 500));
      return json({ error: "Le rendu par l'IA n'a pas marché. Voici l'aperçu simple.", fallback: true }, 502);
    }
    const image = extractGeminiImage(data);
    if (!image) {
      console.error("[essayage] réponse sans image :", JSON.stringify(data).slice(0, 500));
      return json({ error: "L'IA n'a pas renvoyé d'image. Voici l'aperçu simple.", fallback: true }, 502);
    }
    return new Response(Buffer.from(image.base64, "base64"), { headers: { "Content-Type": image.mimeType, "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[essayage] IA injoignable :", e);
    return json({ error: "Le rendu par l'IA a pris trop de temps. Voici l'aperçu simple.", fallback: true }, 504);
  }
}
