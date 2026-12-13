import { describe, expect, it } from "vitest";
import {
  clampPlacement,
  DEFAULT_TRYON_MODEL,
  extractGeminiImage,
  fitWithin,
  flashRenderKey,
  geminiRequestBody,
  initialWidthFor,
  renderCounterKey,
  rendersLeft,
  sniffImageType,
  TRYON_RENDERS_PER_DESIGN,
  tryOnConfig,
} from "@/lib/tryon";

describe("essayage virtuel", () => {
  it("garde le dessin sur la photo, à une taille raisonnable", () => {
    expect(clampPlacement({ x: 1.4, y: -0.2, width: 9, rotation: 190 })).toEqual({ x: 1, y: 0, width: 1.5, rotation: -170 });
    expect(clampPlacement({ x: 0.3, y: 0.6, width: 0.001, rotation: -540 })).toEqual({ x: 0.3, y: 0.6, width: 0.05, rotation: 180 });
    expect(clampPlacement({ x: Number.NaN, y: 0.5, width: Number.NaN, rotation: Number.NaN })).toEqual({ x: 0.5, y: 0.5, width: 0.35, rotation: 0 });
  });

  it("part d'une taille qui suit celle du flash", () => {
    expect(initialWidthFor("small")).toBeLessThan(initialWidthFor("medium"));
    expect(initialWidthFor("medium")).toBeLessThan(initialWidthFor("large"));
    expect(initialWidthFor(undefined)).toBe(initialWidthFor("medium"));
  });

  it("réduit les photos trop grandes sans les agrandir", () => {
    expect(fitWithin(4032, 3024)).toEqual({ width: 1536, height: 1152 });
    expect(fitWithin(3000, 4000, 1000)).toEqual({ width: 750, height: 1000 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });

  it("compte les rendus par l'IA restants pour un dessin", () => {
    expect(rendersLeft(0)).toBe(TRYON_RENDERS_PER_DESIGN);
    expect(rendersLeft(2)).toBe(TRYON_RENDERS_PER_DESIGN - 2);
    expect(rendersLeft(99)).toBe(0);
    expect(rendersLeft(Number.NaN)).toBe(TRYON_RENDERS_PER_DESIGN);
    expect(renderCounterKey("flash:acc-1:7")).toBe("ft-essayage:flash:acc-1:7");
    expect(flashRenderKey("lea-ink", "12")).toBe("ft-essayage-rendu:lea-ink:12");
  });

  it("n'active l'IA qu'avec une clé, et refuse un nom de modèle douteux", () => {
    expect(tryOnConfig({})).toBeNull();
    expect(tryOnConfig({ GEMINI_API_KEY: "  " })).toBeNull();
    expect(tryOnConfig({ GEMINI_API_KEY: "k1" })).toEqual({ apiKey: "k1", model: DEFAULT_TRYON_MODEL });
    expect(tryOnConfig({ GOOGLE_API_KEY: "k2", TRYON_AI_MODEL: "gemini-3.1-flash-lite-image" })).toEqual({ apiKey: "k2", model: "gemini-3.1-flash-lite-image" });
    expect(tryOnConfig({ GEMINI_API_KEY: "k3", TRYON_AI_MODEL: "../../evil?x=1" })?.model).toBe(DEFAULT_TRYON_MODEL);
  });

  it("envoie la photo composée puis le dessin original, et ne demande qu'une image en retour", () => {
    const body = geminiRequestBody({ mimeType: "image/jpeg", base64: "AAA" }, { mimeType: "image/webp", base64: "BBB" });
    const parts = body.contents[0]!.parts;
    expect(parts[0]).toHaveProperty("text");
    expect(parts[1]).toEqual({ inline_data: { mime_type: "image/jpeg", data: "AAA" } });
    expect(parts[2]).toEqual({ inline_data: { mime_type: "image/webp", data: "BBB" } });
    expect(body.generationConfig.responseModalities).toEqual(["IMAGE"]);
  });

  it("retrouve l'image dans la réponse de l'IA", () => {
    const data = "x".repeat(200);
    const response = { candidates: [{ content: { parts: [{ text: "Voici" }, { inlineData: { mimeType: "image/png", data } }] } }] };
    expect(extractGeminiImage(response)).toEqual({ mimeType: "image/png", base64: data });
    expect(extractGeminiImage({ candidates: [{ content: { parts: [{ inline_data: { mime_type: "image/jpeg", data } }] } }] })).toEqual({ mimeType: "image/jpeg", base64: data });
    expect(extractGeminiImage({ candidates: [{ content: { parts: [{ text: "refus" }] } }] })).toBeNull();
    expect(extractGeminiImage({ promptFeedback: { blockReason: "SAFETY" } })).toBeNull();
    expect(extractGeminiImage(null)).toBeNull();
  });

  it("reconnaît les vrais fichiers image, quel que soit le nom annoncé", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(sniffImageType(new TextEncoder().encode("RIFF1234WEBPVP8 "))).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("<svg xmlns="))).toBeNull();
  });
});
