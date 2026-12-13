import path from "node:path";
import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, loginAs, stubTiles } from "./helpers";

const PHOTO = path.join(__dirname, "fixtures", "bras.jpg");

test.beforeEach(async ({ page }) => stubTiles(page));

test("essayage d'un flash : photo, placement, aperçu, puis réservation avec le rendu joint", async ({ page }) => {
  await page.goto("/tatoueurs/hugo-kaze");
  await page.getByRole("link", { name: "Essayer sur moi" }).first().click();
  await expect(page.getByRole("heading", { name: "Essaie ce tatouage" })).toBeVisible();
  await expectNoHorizontalScroll(page);

  await page.setInputFiles("#tryon-gallery", PHOTO);
  await expect(page.getByRole("heading", { name: "Place ton tatouage" })).toBeVisible();
  await page.getByRole("button", { name: "Agrandir" }).click();
  await page.getByRole("button", { name: "Tourner vers la droite" }).click();
  await expectNoHorizontalScroll(page);

  // Sans clé d'IA (tests), le serveur répond 503 : l'aperçu simple est le résultat, sans message d'erreur.
  await page.getByRole("button", { name: "Générer le rendu" }).click();
  await expect(page.getByRole("heading", { name: "Ton rendu" })).toBeVisible();
  await expect(page.getByText("Aperçu", { exact: true })).toBeVisible();
  await expect(page.getByRole("img", { name: /Rendu du tatouage/ })).toBeVisible();

  await page.getByRole("button", { name: "Réserver ce flash" }).click();
  await expect(page).toHaveURL(/\/tatoueurs\/hugo-kaze\/demande\?flash=/);
  await expect(page.getByText("Flash choisi")).toBeVisible();
  // Le rendu est joint à la demande (brouillon gardé dans l'onglet).
  await expect
    .poll(() =>
      page.evaluate(() =>
        ((JSON.parse(sessionStorage.getItem("fastattoo-draft-hugo-kaze") ?? "{}").inspirations ?? []) as { base: string }[]).some((i) => i.base.startsWith("/media/u/")),
      ),
    )
    .toBe(true);
});

test("essayage : le rendu IA s'affiche quand l'IA répond", async ({ page }) => {
  await page.route("**/api/essayage", async (route) => {
    const body = await page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 40;
      c.height = 60;
      const ctx = c.getContext("2d")!;
      ctx.fillStyle = "#b07050";
      ctx.fillRect(0, 0, 40, 60);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, "image/png"));
      return Array.from(new Uint8Array(await blob!.arrayBuffer()));
    });
    await route.fulfill({ status: 200, contentType: "image/png", body: Buffer.from(body) });
  });
  await page.goto("/tatoueurs/hugo-kaze");
  await page.getByRole("link", { name: "Essayer sur moi" }).first().click();
  await page.setInputFiles("#tryon-gallery", PHOTO);
  await page.getByRole("button", { name: "Générer le rendu" }).click();
  await expect(page.getByText("Rendu IA")).toBeVisible();
  await page.getByRole("button", { name: "Replacer" }).click();
  await expect(page.getByText(/2 rendus par l'IA restants/)).toBeVisible();
});

test("« Voir mes tatouages » : dessins envoyés par le tatoueur, depuis le profil client", async ({ page }) => {
  await loginAs(page, "client");
  await page.addInitScript(() => {
    const raw = JSON.parse(localStorage.getItem("fastattoo-v1") ?? "{}");
    raw.state = raw.state ?? {};
    raw.state.sentRequests = [
      { token: "a".repeat(43), artistName: "Studio Noir", artistSlug: "", artistAvatar: { id: "x", base: "/media/avatar/1/SN", width: 400, height: 400, color: "#222", alt: "" }, description: "Rose", at: Date.now() },
    ];
    localStorage.setItem("fastattoo-v1", JSON.stringify(raw));
  });
  await page.route("**/api/mes-tatouages", (route) =>
    route.fulfill({
      json: {
        designs: [
          {
            token: "a".repeat(43),
            messageId: 7,
            at: "2026-12-12T10:00:00.000Z",
            title: "Rose et dague",
            image: { id: "art", base: "/media/art/old-school/20001", width: 800, height: 800, color: "#eee", alt: "" },
            artistName: "Studio Noir",
            artistSlug: "",
            closed: false,
          },
        ],
      },
    }),
  );
  await page.goto("/profil");
  await page.getByRole("link", { name: "Voir mes tatouages" }).click();
  await expect(page).toHaveURL(/\/mes-tatouages$/);
  await expect(page.getByText("Rose et dague")).toBeVisible();
  await expect(page.getByText(/Envoyé par Studio Noir/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Voir le rendu" })).toHaveAttribute("href", `/demande/${"a".repeat(43)}/essayer?dessin=7&depuis=liste`);
  await expectNoHorizontalScroll(page);
});
