import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { RequestWizard } from "@/components/request/RequestWizard";
import { findPublicFlash } from "@/lib/accounts/flash-lookup";
import { artists } from "@/lib/data";
import { canRequestFlash, type Flash } from "@/lib/flashes";
import { accountIdFromArtistId } from "@/lib/requests/model";

export const metadata: Metadata = { title: "Demander un projet", robots: { index: false } };

export default async function RequestPage({ params, searchParams }: PageProps<"/tatoueurs/[slug]/demande">) {
  const { slug } = await params;
  const a = await artists.getBySlug(slug);
  if (!a) notFound();
  const { flash: flashId } = await searchParams;
  const flash = typeof flashId === "string" ? await findFlash(a, flashId) : null;
  return (
    <Suspense>
      <RequestWizard artist={{ id: a.id, slug: a.slug, name: a.name, avatar: a.avatar, styles: a.styles, priceFrom: a.priceFrom, nextSlots: a.nextSlots, real: accountIdFromArtistId(a.id) != null }} flash={flash} />
    </Suspense>
  );
}

/** Flash choisi sur le profil (« Je le veux »), s'il est toujours disponible. */
async function findFlash(a: { id: string; styles: Flash["style"][]; priceFrom: number }, id: string): Promise<Flash | null> {
  const flash = await findPublicFlash(a, id);
  return flash && canRequestFlash(flash) ? flash : null;
}
