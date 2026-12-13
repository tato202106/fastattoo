import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TryOn } from "@/components/tryon/TryOn";
import { isTokenFormat } from "@/lib/auth/password";
import { designForClient } from "@/lib/requests/db";

export const metadata: Metadata = { title: "Essayer mon tatouage", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** Essayage d'un dessin envoyé par le tatoueur (?dessin=<id du message>), depuis le lien privé du client. */
export default async function TryDesignPage({ params, searchParams }: PageProps<"/demande/[jeton]/essayer">) {
  const { jeton } = await params;
  const { dessin, depuis } = await searchParams;
  const messageId = Number(dessin);
  if (!isTokenFormat(jeton) || !Number.isInteger(messageId) || messageId <= 0 || !process.env.DATABASE_URL) notFound();
  const design = await designForClient(jeton, messageId).catch((e) => {
    console.error("[essayage] dessin introuvable :", e);
    return null;
  });
  if (!design) notFound();
  return (
    <TryOn
      design={design.image}
      designKey={`dessin:${design.messageId}`}
      title={design.title || "Dessin de ton tatoueur"}
      backHref={depuis === "liste" ? "/mes-tatouages" : `/demande/${jeton}`}
      target={{ kind: "design", artistName: design.artistName, token: jeton, closed: design.closed }}
    />
  );
}
