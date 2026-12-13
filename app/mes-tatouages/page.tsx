import type { Metadata } from "next";
import { PageHeader } from "@/components/account/LoginGate";
import { MyDesigns } from "@/components/tryon/MyDesigns";

export const metadata: Metadata = { title: "Mes tatouages", robots: { index: false, follow: false } };

/** Dessins envoyés par les tatoueurs au client, à essayer sur sa peau en photo. */
export default function MyTattoosPage() {
  return (
    <main className="mx-auto max-w-2xl pb-nav">
      <PageHeader title="Mes tatouages" />
      <MyDesigns />
    </main>
  );
}
