import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TryOn } from "@/components/tryon/TryOn";
import { findPublicFlash } from "@/lib/accounts/flash-lookup";
import { artists } from "@/lib/data";
import { canRequestFlash } from "@/lib/flashes";
import { initialWidthFor } from "@/lib/tryon";

export const metadata: Metadata = { title: "Essayer un flash", robots: { index: false, follow: false } };

/** Essayage d'un flash du profil (?flash=<id>) avant de le réserver. */
export default async function TryFlashPage({ params, searchParams }: PageProps<"/tatoueurs/[slug]/essayer">) {
  const { slug } = await params;
  const { flash: flashId } = await searchParams;
  const a = await artists.getBySlug(slug);
  if (!a || typeof flashId !== "string") notFound();
  const flash = await findPublicFlash(a, flashId);
  if (!flash) notFound();
  const open = canRequestFlash(flash);
  return (
    <TryOn
      design={flash.image}
      designKey={`flash:${a.id}:${flash.id}`}
      title={`${flash.title} · ${flash.price} €`}
      initialWidth={initialWidthFor(flash.size)}
      backHref={`/tatoueurs/${a.slug}#flashs`}
      target={{
        kind: "flash",
        artistName: a.name,
        artistSlug: a.slug,
        flashId: flash.id,
        requestHref: open ? `/tatoueurs/${a.slug}/demande?flash=${encodeURIComponent(flash.id)}` : null,
      }}
    />
  );
}
