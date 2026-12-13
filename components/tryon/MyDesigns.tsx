"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Picture } from "@/components/ui/Picture";
import { Skeleton } from "@/components/ui/Skeleton";
import { formatShortDay } from "@/lib/dates";
import type { ClientDesign } from "@/lib/requests/db";
import { useApp } from "@/lib/store/app";
import { useHydrated } from "@/lib/store/hydration";

/**
 * Les dessins que les tatoueurs ont envoyés au client, retrouvés grâce aux
 * liens privés de ses demandes gardés sur son appareil.
 */
export function MyDesigns() {
  const hydrated = useHydrated();
  const sent = useApp((s) => s.sentRequests ?? []);
  const tokens = sent.map((r) => r.token).join(",");
  const [designs, setDesigns] = useState<ClientDesign[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hydrated) return;
    const list = tokens ? tokens.split(",") : [];
    if (list.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- aucune demande sur cet appareil
      setDesigns([]);
      return;
    }
    let cancelled = false;
    fetch("/api/mes-tatouages", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tokens: list }) })
      .then(async (r) => {
        const data = (await r.json().catch(() => ({}))) as { designs?: ClientDesign[]; error?: string };
        if (cancelled) return;
        if (!r.ok) setError(data.error ?? "Chargement impossible. Réessaie dans un instant.");
        setDesigns(data.designs ?? []);
      })
      .catch(() => {
        if (!cancelled) {
          setError("Connexion impossible. Vérifie ta connexion et réessaie.");
          setDesigns([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, tokens]);

  if (designs == null) {
    return (
      <div className="grid grid-cols-1 gap-4 px-4 sm:grid-cols-2 lg:px-0">
        <Skeleton className="h-72" />
        <Skeleton className="h-72" />
      </div>
    );
  }

  return (
    <div className="space-y-4 px-4 lg:px-0">
      <p className="text-[15px] text-muted">Les dessins que ton tatoueur t&apos;a envoyés. Essaie-les sur ta peau, en photo, avant la séance.</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-accent">
          {error}
        </p>
      )}
      {designs.length === 0 && !error ? (
        <div className="flex flex-col items-center rounded-2xl border border-border px-6 py-10 text-center">
          <span className="inline-flex size-14 items-center justify-center rounded-full bg-accent-soft">
            <Icon name="image" size={26} />
          </span>
          <p className="mt-3 font-semibold">Aucun dessin pour l&apos;instant</p>
          <p className="mt-1 max-w-xs text-sm text-muted">
            Quand ton tatoueur t&apos;enverra un dessin dans votre conversation, il apparaîtra ici. Tu peux déjà essayer les flashs sur le profil des tatoueurs.
          </p>
          <Link href="/explorer" className={buttonClass("primary", "md", "mt-5")}>
            Trouver un tatoueur
          </Link>
        </div>
      ) : (
        <ul className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {designs.map((d) => (
            <li key={`${d.token}-${d.messageId}`} className="overflow-hidden rounded-2xl border border-border bg-surface">
              <div className="relative aspect-[4/3] bg-white">
                <Picture image={d.image} usage="profile" fill sizes="(min-width: 640px) 320px, 100vw" imgClassName="object-contain!" alt={d.title || "Dessin du tatoueur"} />
              </div>
              <div className="space-y-1 p-3">
                <p className="truncate font-semibold">{d.title || "Dessin"}</p>
                <p className="truncate text-sm text-muted">
                  Envoyé par {d.artistName} · {formatShortDay(d.at.slice(0, 10))}
                </p>
                <Link href={`/demande/${d.token}/essayer?dessin=${d.messageId}&depuis=liste`} className={buttonClass("primary", "md", "mt-2 w-full")}>
                  <Icon name="camera" size={18} /> Voir le rendu
                </Link>
                <Link href={`/demande/${d.token}`} className="tap inline-flex h-11 w-full items-center justify-center text-sm text-muted">
                  Voir la conversation
                </Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
