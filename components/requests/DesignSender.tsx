"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { uploadImage } from "@/lib/upload";
import type { ImageAsset } from "@/lib/types";

/**
 * Le tatoueur envoie un dessin au client : le client le retrouve dans
 * « Mes tatouages » et peut l'essayer sur sa peau en photo.
 * Le dessin part en arrière-plan dès qu'il est choisi.
 */
export function DesignSender({ clientName, onSend, disabled }: { clientName: string; onSend: (image: ImageAsset, title: string) => Promise<string | null>; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [uploading, setUploading] = useState<Promise<ImageAsset> | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    setPreview(URL.createObjectURL(file));
    const p = uploadImage(file, "Dessin du tatoueur");
    p.catch(() => {});
    setUploading(p);
  }

  function reset() {
    setPreview(null);
    setUploading(null);
    setTitle("");
    if (input.current) input.current.value = "";
  }

  async function send() {
    if (!uploading) return;
    setBusy(true);
    setError(null);
    try {
      const image = await uploading;
      const err = await onSend(image, title.trim());
      if (err) setError(err);
      else reset();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Envoi du dessin impossible. Réessaie.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-border bg-surface p-3">
      <input ref={input} type="file" accept="image/*" className="sr-only" id="design-file" onChange={(e) => pick(e.target.files?.[0])} disabled={disabled} />
      {!preview ? (
        <label htmlFor="design-file" className="tap flex min-h-12 cursor-pointer items-center gap-3">
          <Icon name="image" size={22} />
          <span className="flex-1">
            <span className="block font-semibold">Envoyer un dessin</span>
            <span className="block text-sm text-muted">{clientName} pourra l&apos;essayer sur sa peau, en photo.</span>
          </span>
          <Icon name="plus" size={20} />
        </label>
      ) : (
        <div className="space-y-3">
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- aperçu local (blob:) avant l'envoi */}
            <img src={preview} alt="Dessin à envoyer" className="size-24 shrink-0 rounded-xl border border-border bg-white object-contain" />
            <label className="block flex-1 text-sm">
              <span className="font-medium">Nom du dessin (facultatif)</span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value.slice(0, 80))}
                placeholder="Ex. : Rose et dague, version 2"
                className="mt-1 h-11 w-full rounded-xl border border-border bg-bg px-3 text-[15px]"
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-sm font-medium text-accent">
              {error}
            </p>
          )}
          <div className="flex gap-2">
            <Button variant="outline" onClick={reset} disabled={busy}>
              Annuler
            </Button>
            <Button className="ml-auto" onClick={send} disabled={busy || disabled}>
              {busy ? "Envoi…" : "Envoyer le dessin"} <Icon name="send" size={16} />
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
