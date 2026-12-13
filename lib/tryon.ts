/**
 * Essayage virtuel d'un tatouage (logique pure, testée).
 *
 * Parcours : le client prend en photo la zone à tatouer, place le dessin
 * dessus avec ses doigts, puis l'IA « tatoue » le dessin sur la peau
 * (courbes, lumière, grain). Sans IA configurée, ou si elle échoue, le client
 * garde l'aperçu simple calculé dans son navigateur (dessin fondu sur la photo).
 */

/** Rendus IA proposés par dessin et par appareil (chaque rendu coûte quelques centimes). */
export const TRYON_RENDERS_PER_DESIGN = 3;
/** Taille maximale (côté le plus long) des images envoyées à l'IA. */
export const TRYON_MAX_DIM = 1536;
/** Poids maximal accepté par image envoyée au serveur. */
export const TRYON_MAX_BYTES = 6 * 1024 * 1024;
export const TRYON_ACCEPTED_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Modèle d'image par défaut (Gemini API, édition d'image). Réglable avec TRYON_AI_MODEL. */
export const DEFAULT_TRYON_MODEL = "gemini-3.1-flash-image";

/** Position du dessin sur la photo, en fractions de la photo (indépendant de la taille d'écran). */
export interface Placement {
  /** Centre du dessin, 0–1 de la largeur et de la hauteur de la photo. */
  x: number;
  y: number;
  /** Largeur du dessin, en fraction de la largeur de la photo. */
  width: number;
  /** Rotation en degrés. */
  rotation: number;
}

export const DEFAULT_PLACEMENT: Placement = { x: 0.5, y: 0.5, width: 0.35, rotation: 0 };
export const MIN_WIDTH = 0.05;
export const MAX_WIDTH = 1.5;

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Garde le dessin sur la photo (au moins son centre), à une taille raisonnable, rotation entre −180° et 180°. */
export function clampPlacement(p: Placement): Placement {
  const fin = (v: number, d: number) => (Number.isFinite(v) ? v : d);
  let rotation = fin(p.rotation, 0) % 360;
  if (rotation > 180) rotation -= 360;
  if (rotation <= -180) rotation += 360;
  return {
    x: clamp(fin(p.x, 0.5), 0, 1),
    y: clamp(fin(p.y, 0.5), 0, 1),
    width: clamp(fin(p.width, DEFAULT_PLACEMENT.width), MIN_WIDTH, MAX_WIDTH),
    rotation: Math.round(rotation * 10) / 10,
  };
}

/** Taille de départ du dessin selon la taille annoncée du flash (la photo cadre en général un avant-bras). */
export function initialWidthFor(size: "small" | "medium" | "large" | undefined): number {
  return size === "small" ? 0.22 : size === "large" ? 0.55 : 0.35;
}

/** Dimensions réduites pour que le plus grand côté tienne dans `max` (sans agrandir). */
export function fitWithin(width: number, height: number, max = TRYON_MAX_DIM): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Rendus IA restants pour un dessin, d'après le nombre déjà faits sur cet appareil. */
export function rendersLeft(used: number): number {
  return Math.max(0, TRYON_RENDERS_PER_DESIGN - Math.max(0, Math.floor(used || 0)));
}

/** Clé de stockage local du compteur de rendus d'un dessin. */
export function renderCounterKey(designId: string): string {
  return `ft-essayage:${designId.slice(0, 120)}`;
}

/** Configuration de l'IA, lue dans l'environnement ; null si aucune clé (essayage en aperçu simple). */
export function tryOnConfig(env: Record<string, string | undefined>): { apiKey: string; model: string } | null {
  const apiKey = (env.GEMINI_API_KEY || env.GOOGLE_API_KEY || env.GOOGLE_GENERATIVE_AI_API_KEY || "").trim();
  if (!apiKey) return null;
  const model = (env.TRYON_AI_MODEL || "").trim();
  return { apiKey, model: /^[a-z0-9][a-z0-9.\-]{2,80}$/i.test(model) ? model : DEFAULT_TRYON_MODEL };
}

/**
 * Consigne donnée à l'IA. La 1re image est la photo avec le dessin déjà posé
 * à la bonne place (aperçu simple) ; la 2de est le dessin original, pour
 * qu'elle en respecte chaque trait.
 */
export const TRYON_PROMPT = [
  "You are editing a photo for a tattoo preview.",
  "Image 1 is a photo of a person's skin with a tattoo design roughly overlaid at the exact place, size and angle the person chose.",
  "Image 2 is the original tattoo design.",
  "Make the design in image 1 look like a real, healed tattoo inked into the skin: follow the curvature of the body, the lighting, shadows and skin texture, and remove the flat 'sticker' look and any paper background of the design.",
  "Keep the design faithful to image 2: same lines, shapes, proportions and colors. Do not add, remove or redraw elements, and do not add any text.",
  "Keep its position, size and rotation exactly as in image 1.",
  "Do not change anything else in the photo: same framing, person, body, background and colors. Return only the edited photo.",
].join(" ");

/** Corps de la requête generateContent de l'API Gemini (photo composée + dessin). */
export function geminiRequestBody(composite: { mimeType: string; base64: string }, design: { mimeType: string; base64: string }) {
  return {
    contents: [
      {
        role: "user",
        parts: [
          { text: TRYON_PROMPT },
          { inline_data: { mime_type: composite.mimeType, data: composite.base64 } },
          { inline_data: { mime_type: design.mimeType, data: design.base64 } },
        ],
      },
    ],
    generationConfig: { responseModalities: ["IMAGE"] },
  };
}

/** Image renvoyée par l'API Gemini (premier morceau image de la réponse), ou null. */
export function extractGeminiImage(json: unknown): { mimeType: string; base64: string } | null {
  const candidates = (json as { candidates?: unknown[] } | null)?.candidates;
  if (!Array.isArray(candidates)) return null;
  for (const c of candidates) {
    const parts = (c as { content?: { parts?: unknown[] } })?.content?.parts;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      const p = part as Record<string, Record<string, unknown> | undefined>;
      const data = p.inlineData ?? p.inline_data;
      const base64 = data?.data;
      const mimeType = (data?.mimeType ?? data?.mime_type) as unknown;
      if (typeof base64 === "string" && base64.length > 100 && typeof mimeType === "string" && mimeType.startsWith("image/")) return { mimeType, base64 };
    }
  }
  return null;
}

/** Type d'image accepté par l'essayage, d'après le type annoncé et les premiers octets du fichier. */
export function sniffImageType(bytes: Uint8Array): (typeof TRYON_ACCEPTED_TYPES)[number] | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  return null;
}

/** Clé (sessionStorage) du rendu à joindre à la demande d'un flash après l'essayage. */
export function flashRenderKey(artistSlug: string, flashId: string): string {
  return `ft-essayage-rendu:${artistSlug}:${flashId}`;
}
