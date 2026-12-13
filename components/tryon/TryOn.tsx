"use client";

import clsx from "clsx";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, buttonClass } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { Picture } from "@/components/ui/Picture";
import { imageUrl } from "@/lib/images";
import {
  clampPlacement,
  DEFAULT_PLACEMENT,
  fitWithin,
  flashRenderKey,
  renderCounterKey,
  rendersLeft,
  TRYON_RENDERS_PER_DESIGN,
  type Placement,
} from "@/lib/tryon";
import type { ImageAsset } from "@/lib/types";
import { uploadImage } from "@/lib/upload";

/** Ce qu'on peut faire après l'essayage : réserver le flash, ou renvoyer le rendu au tatoueur. */
export type TryOnTarget =
  | { kind: "flash"; artistName: string; artistSlug: string; flashId: string; requestHref: string | null }
  | { kind: "design"; artistName: string; token: string; closed: boolean };

type Step = "photo" | "place" | "rendering" | "result";

interface Photo {
  canvas: HTMLCanvasElement;
  url: string;
  width: number;
  height: number;
}

interface Result {
  url: string;
  blob: Blob;
  ai: boolean;
  notice: string | null;
}

const DESIGN_OPACITY = 0.92;

async function loadPhoto(file: File): Promise<Photo> {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error("photo");
  return { canvas, url: URL.createObjectURL(blob), width, height };
}

/** Photo + dessin fondu dessus (multiplication : le papier blanc du dessin disparaît, l'encre reste). */
async function compose(photo: Photo, design: HTMLImageElement, p: Placement): Promise<Blob> {
  const canvas = document.createElement("canvas");
  canvas.width = photo.width;
  canvas.height = photo.height;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(photo.canvas, 0, 0);
  const w = p.width * photo.width;
  const h = w * (design.naturalHeight / design.naturalWidth);
  ctx.save();
  ctx.translate(p.x * photo.width, p.y * photo.height);
  ctx.rotate((p.rotation * Math.PI) / 180);
  ctx.globalCompositeOperation = "multiply";
  ctx.globalAlpha = DESIGN_OPACITY;
  ctx.drawImage(design, -w / 2, -h / 2, w, h);
  ctx.restore();
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.9));
  if (!blob) throw new Error("composition");
  return blob;
}

function readCounter(key: string): number {
  try {
    return Number(localStorage.getItem(key) ?? 0) || 0;
  } catch {
    return 0;
  }
}

/**
 * Essayage d'un tatouage : photo de la zone → placement du dessin au doigt
 * → rendu par l'IA (ou aperçu simple) → réserver le flash / envoyer le rendu.
 */
export function TryOn({
  design,
  designKey,
  title,
  initialWidth = DEFAULT_PLACEMENT.width,
  backHref,
  target,
}: {
  design: ImageAsset;
  /** Identifiant stable du dessin (compteur de rendus sur l'appareil). */
  designKey: string;
  title: string;
  initialWidth?: number;
  backHref: string;
  target: TryOnTarget;
}) {
  const [step, setStep] = useState<Step>("photo");
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [placement, setPlacement] = useState<Placement>({ ...DEFAULT_PLACEMENT, width: initialWidth });
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [used, setUsed] = useState(0);
  const [designRatio, setDesignRatio] = useState(design.height / design.width);
  const designImg = useRef<Promise<HTMLImageElement> | null>(null);
  const designSrc = imageUrl(design, "large", "webp");
  const counterKey = renderCounterKey(designKey);
  const left = rendersLeft(used);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- compteur lu une fois sur l'appareil
    setUsed(readCounter(counterKey));
  }, [counterKey]);

  // Dessin chargé une fois (même origine : la photo composée reste exportable).
  useEffect(() => {
    const img = new Image();
    img.decoding = "async";
    const loaded = new Promise<HTMLImageElement>((resolve, reject) => {
      img.onload = () => {
        if (img.naturalWidth > 0) setDesignRatio(img.naturalHeight / img.naturalWidth);
        resolve(img);
      };
      img.onerror = () => reject(new Error("dessin"));
    });
    loaded.catch(() => {});
    designImg.current = loaded;
    img.src = designSrc;
  }, [designSrc]);

  // Libère les images locales en quittant.
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo]);
  useEffect(() => () => void (result && URL.revokeObjectURL(result.url)), [result]);

  async function pick(file: File | undefined) {
    if (!file) return;
    setError(null);
    try {
      const p = await loadPhoto(file);
      setPhoto(p);
      setResult(null);
      setPlacement({ ...DEFAULT_PLACEMENT, width: initialWidth });
      setStep("place");
    } catch {
      setError("Impossible d'ouvrir cette photo. Essaie avec une autre (JPEG ou PNG).");
    }
  }

  async function generate() {
    if (!photo) return;
    setError(null);
    setStep("rendering");
    let composite: Blob;
    try {
      // Le dessin peut encore être en chargement (première ouverture) : on l'attend.
      const img = await Promise.race([designImg.current, new Promise<never>((_, reject) => setTimeout(() => reject(new Error("délai")), 20_000))]);
      if (!img) throw new Error("dessin");
      composite = await compose(photo, img, clampPlacement(placement));
    } catch {
      setError("Impossible de charger le dessin ou de préparer l'image. Vérifie ta connexion et réessaie.");
      setStep("place");
      return;
    }
    const simple = (notice: string | null): Result => ({ url: URL.createObjectURL(composite), blob: composite, ai: false, notice });

    if (left <= 0) {
      setResult(simple(`Tu as utilisé tes ${TRYON_RENDERS_PER_DESIGN} rendus par l'IA pour ce dessin : voici l'aperçu simple.`));
      setStep("result");
      return;
    }
    try {
      const designBlob = await fetch(designSrc).then((r) => (r.ok ? r.blob() : Promise.reject(new Error("dessin"))));
      const form = new FormData();
      form.append("photo", composite, "photo.jpg");
      form.append("design", designBlob, "dessin.webp");
      const res = await fetch("/api/essayage", { method: "POST", body: form });
      if (res.ok && res.headers.get("content-type")?.startsWith("image/")) {
        const blob = await res.blob();
        const n = used + 1;
        setUsed(n);
        try {
          localStorage.setItem(counterKey, String(n));
        } catch {
          /* ignore */
        }
        setResult({ url: URL.createObjectURL(blob), blob, ai: true, notice: null });
      } else {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        // IA pas encore activée : l'aperçu simple est le résultat normal, sans message d'erreur.
        setResult(simple(res.status === 503 ? null : (data.error ?? "Le rendu par l'IA n'a pas marché. Voici l'aperçu simple.")));
      }
    } catch {
      setResult(simple("Le rendu par l'IA n'a pas pu se faire (connexion ?). Voici l'aperçu simple."));
    }
    setStep("result");
  }

  return (
    <main className="mx-auto max-w-xl px-4 pt-safe pb-10 lg:pt-8">
      <div className="flex items-center gap-2">
        {step === "photo" ? (
          <Link href={backHref} aria-label="Retour" className="tap -ml-2 inline-flex size-11 items-center justify-center">
            <Icon name="back" size={22} />
          </Link>
        ) : (
          <button
            type="button"
            aria-label="Étape précédente"
            onClick={() => setStep(step === "result" ? "place" : "photo")}
            disabled={step === "rendering"}
            className="tap -ml-2 inline-flex size-11 items-center justify-center disabled:opacity-40"
          >
            <Icon name="back" size={22} />
          </button>
        )}
        <h1 className="font-display text-[28px] leading-tight">
          {step === "photo" ? "Essaie ce tatouage" : step === "place" ? "Place ton tatouage" : step === "rendering" ? "Rendu en cours" : "Ton rendu"}
        </h1>
      </div>

      {step === "photo" && <PhotoStep design={design} title={title} artistName={target.artistName} onPick={pick} error={error} />}

      {step === "place" && photo && (
        <section className="mt-3 space-y-4">
          <Stage photo={photo} designSrc={designSrc} designRatio={designRatio} placement={placement} onChange={setPlacement} />
          <PlacementControls placement={placement} onChange={setPlacement} onReset={() => setPlacement({ ...DEFAULT_PLACEMENT, width: initialWidth })} />
          <p className="text-[15px] text-muted">Déplace le dessin avec un doigt. Avec deux doigts, agrandis-le et tourne-le. Puis lance le rendu.</p>
          {error && (
            <p role="alert" className="text-sm font-medium text-accent">
              {error}
            </p>
          )}
          <Button size="lg" className="w-full" onClick={generate}>
            <Icon name="sparkle" size={20} /> Générer le rendu
          </Button>
          <p className="text-center text-sm text-muted">
            {left > 0 ? `${left} rendu${left > 1 ? "s" : ""} par l'IA restant${left > 1 ? "s" : ""} pour ce dessin` : "Rendus par l'IA épuisés pour ce dessin : tu auras l'aperçu simple."}
          </p>
          <PhotoInput id="tryon-retake" capture onPick={pick}>
            <span className={buttonClass("outline", "md", "w-full")}>
              <Icon name="camera" size={18} /> Reprendre la photo
            </span>
          </PhotoInput>
        </section>
      )}

      {step === "rendering" && photo && (
        <section className="mt-3">
          <div className="relative overflow-hidden rounded-2xl border border-border" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element -- photo locale (blob:) */}
            <img src={photo.url} alt="" className="absolute inset-0 h-full w-full object-cover opacity-50" />
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-white/40 p-6 text-center" role="status" aria-live="polite">
              <span className="size-10 animate-spin rounded-full border-4 border-fg border-t-transparent" aria-hidden="true" />
              <p className="font-semibold">On tatoue ton dessin sur la photo…</p>
              <p className="text-sm text-muted">Ça prend en général 10 à 30 secondes.</p>
            </div>
          </div>
        </section>
      )}

      {step === "result" && result && photo && (
        <ResultStep
          result={result}
          photo={photo}
          target={target}
          title={title}
          onReplace={() => setStep("place")}
          onRetake={pick}
        />
      )}
    </main>
  );
}

/** Bouton d'envoi de photo : appareil photo arrière (capture) ou galerie. */
function PhotoInput({ id, capture, onPick, children }: { id: string; capture?: boolean; onPick: (f: File | undefined) => void; children: React.ReactNode }) {
  return (
    <label htmlFor={id} className="block cursor-pointer">
      <input
        id={id}
        type="file"
        accept="image/*"
        {...(capture ? { capture: "environment" as const } : {})}
        className="sr-only"
        onChange={(e) => {
          onPick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {children}
    </label>
  );
}

function PhotoStep({ design, title, artistName, onPick, error }: { design: ImageAsset; title: string; artistName: string; onPick: (f: File | undefined) => void; error: string | null }) {
  return (
    <section className="mt-3 space-y-5">
      <div className="flex items-center gap-3 rounded-2xl border border-border bg-surface p-3">
        <div className="relative size-20 shrink-0 overflow-hidden rounded-xl bg-white">
          <Picture image={design} usage="list" fill sizes="80px" imgClassName="object-contain!" alt={title} />
        </div>
        <div className="min-w-0">
          <p className="truncate font-semibold">{title}</p>
          <p className="truncate text-sm text-muted">{artistName}</p>
        </div>
      </div>
      <p className="text-[16px] leading-relaxed">Prends en photo la partie du corps où tu veux ce tatouage : tu verras le dessin directement sur ta peau.</p>
      <div className="space-y-2">
        <PhotoInput id="tryon-camera" capture onPick={onPick}>
          <span className={buttonClass("primary", "lg", "w-full")}>
            <Icon name="camera" size={20} /> Prendre une photo
          </span>
        </PhotoInput>
        <PhotoInput id="tryon-gallery" onPick={onPick}>
          <span className={buttonClass("outline", "lg", "w-full")}>
            <Icon name="image" size={20} /> Choisir dans ma galerie
          </span>
        </PhotoInput>
      </div>
      {error && (
        <p role="alert" className="text-sm font-medium text-accent">
          {error}
        </p>
      )}
      <ul className="space-y-1.5 text-[15px] text-muted">
        <li className="flex gap-2">
          <Icon name="check" size={18} className="mt-0.5 shrink-0" /> Bonne lumière, sans contre-jour
        </li>
        <li className="flex gap-2">
          <Icon name="check" size={18} className="mt-0.5 shrink-0" /> Zone bien à plat et nette, toute dans l&apos;image
        </li>
        <li className="flex gap-2">
          <Icon name="lock" size={18} className="mt-0.5 shrink-0" />
          <span>
            Ta photo n&apos;est pas enregistrée sur Fastattoo, sauf si tu choisis de l&apos;envoyer au tatoueur. Pour le rendu par l&apos;IA, elle est traitée par Google
            (Gemini), qui ne s&apos;en sert pas pour entraîner ses modèles.
          </span>
        </li>
      </ul>
    </section>
  );
}

/** Photo + dessin déplaçable : un doigt pour déplacer, deux doigts pour agrandir et tourner. */
function Stage({
  photo,
  designSrc,
  designRatio,
  placement,
  onChange,
}: {
  photo: Photo;
  designSrc: string;
  designRatio: number;
  placement: Placement;
  onChange: (update: (p: Placement) => Placement) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());

  function onPointerDown(e: React.PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  }

  function onPointerMove(e: React.PointerEvent) {
    const map = pointers.current;
    const prev = map.get(e.pointerId);
    const box = ref.current?.getBoundingClientRect();
    if (!prev || !box) return;
    const before = [...map.values()];
    map.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const after = [...map.values()];
    if (after.length === 1) {
      const dx = (e.clientX - prev.x) / box.width;
      const dy = (e.clientY - prev.y) / box.height;
      onChange((p) => clampPlacement({ ...p, x: p.x + dx, y: p.y + dy }));
      return;
    }
    const [a0, b0] = before as [{ x: number; y: number }, { x: number; y: number }];
    const [a1, b1] = after as [{ x: number; y: number }, { x: number; y: number }];
    const d0 = Math.hypot(b0.x - a0.x, b0.y - a0.y);
    const d1 = Math.hypot(b1.x - a1.x, b1.y - a1.y);
    const angle0 = Math.atan2(b0.y - a0.y, b0.x - a0.x);
    const angle1 = Math.atan2(b1.y - a1.y, b1.x - a1.x);
    const mid0 = { x: (a0.x + b0.x) / 2, y: (a0.y + b0.y) / 2 };
    const mid1 = { x: (a1.x + b1.x) / 2, y: (a1.y + b1.y) / 2 };
    onChange((p) =>
      clampPlacement({
        x: p.x + (mid1.x - mid0.x) / box.width,
        y: p.y + (mid1.y - mid0.y) / box.height,
        width: d0 > 0 ? p.width * (d1 / d0) : p.width,
        rotation: p.rotation + ((angle1 - angle0) * 180) / Math.PI,
      }),
    );
  }

  function onPointerUp(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId);
  }

  const overlay: React.CSSProperties = {
    left: `${placement.x * 100}%`,
    top: `${placement.y * 100}%`,
    width: `${placement.width * 100}%`,
    aspectRatio: `1 / ${designRatio}`,
    transform: `translate(-50%, -50%) rotate(${placement.rotation}deg)`,
  };

  return (
    <div
      ref={ref}
      className="relative mx-auto touch-none overflow-hidden rounded-2xl border border-border bg-surface-2 select-none"
      style={{ aspectRatio: `${photo.width} / ${photo.height}`, width: `min(100%, calc(58dvh * ${photo.width / photo.height}))` }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      role="application"
      aria-label="Photo de la zone avec le dessin. Utilise les boutons sous la photo pour déplacer, agrandir ou tourner le dessin."
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- photo locale (blob:) */}
      <img src={photo.url} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute" style={overlay}>
        {/* eslint-disable-next-line @next/next/no-img-element -- dessin superposé, fondu en multiplication */}
        <img src={designSrc} alt="" draggable={false} className="h-full w-full mix-blend-multiply" style={{ opacity: DESIGN_OPACITY }} />
        <span className="absolute -inset-1 border-2 border-dashed border-white mix-blend-difference" aria-hidden="true" />
      </div>
    </div>
  );
}

/** Mêmes réglages qu'au doigt, avec des boutons (précision, accessibilité, ordinateur). */
function PlacementControls({ placement, onChange, onReset }: { placement: Placement; onChange: (p: Placement) => void; onReset: () => void }) {
  const set = (patch: Partial<Placement>) => onChange(clampPlacement({ ...placement, ...patch }));
  const base = "tap size-11 items-center justify-center rounded-full border border-border bg-surface text-lg font-semibold";
  const btn = clsx(base, "inline-flex");
  // Flèches : utiles à l'ordinateur ; sur téléphone, le doigt suffit.
  const arrow = clsx(base, "hidden sm:inline-flex");
  const step = 0.03;
  return (
    <div className="flex flex-wrap items-center justify-center gap-2" aria-label="Réglages du dessin">
      <button type="button" className={btn} aria-label="Réduire" onClick={() => set({ width: placement.width / 1.12 })}>
        −
      </button>
      <button type="button" className={btn} aria-label="Agrandir" onClick={() => set({ width: placement.width * 1.12 })}>
        +
      </button>
      <button type="button" className={btn} aria-label="Tourner vers la gauche" onClick={() => set({ rotation: placement.rotation - 10 })}>
        ↺
      </button>
      <button type="button" className={btn} aria-label="Tourner vers la droite" onClick={() => set({ rotation: placement.rotation + 10 })}>
        ↻
      </button>
      <span className="mx-1 hidden h-6 w-px bg-border sm:block" aria-hidden="true" />
      <button type="button" className={arrow} aria-label="Monter" onClick={() => set({ y: placement.y - step })}>
        ↑
      </button>
      <button type="button" className={arrow} aria-label="Descendre" onClick={() => set({ y: placement.y + step })}>
        ↓
      </button>
      <button type="button" className={arrow} aria-label="Vers la gauche" onClick={() => set({ x: placement.x - step })}>
        ←
      </button>
      <button type="button" className={arrow} aria-label="Vers la droite" onClick={() => set({ x: placement.x + step })}>
        →
      </button>
      <button type="button" className="tap inline-flex h-11 items-center px-3 text-sm text-muted underline" onClick={onReset}>
        Recentrer
      </button>
    </div>
  );
}

function ResultStep({
  result,
  photo,
  target,
  title,
  onReplace,
  onRetake,
}: {
  result: Result;
  photo: Photo;
  target: TryOnTarget;
  title: string;
  onReplace: () => void;
  onRetake: (f: File | undefined) => void;
}) {
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const renderFile = () => new File([result.blob], "essayage.jpg", { type: result.blob.type || "image/jpeg" });

  async function sendToArtist() {
    if (target.kind !== "design") return;
    setSending(true);
    setError(null);
    try {
      const image = await uploadImage(renderFile(), "Rendu de l'essayage");
      const res = await fetch(`/api/demandes/${target.token}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: `Voici le rendu de « ${title} » sur ma peau.`, attachment: { kind: "render", image } }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Envoi impossible. Réessaie.");
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Envoi impossible. Réessaie.");
    } finally {
      setSending(false);
    }
  }

  async function bookFlash() {
    if (target.kind !== "flash" || !target.requestHref) return;
    setSending(true);
    setError(null);
    // Le rendu part avec la demande ; s'il ne s'envoie pas, la demande reste possible sans lui.
    try {
      const image = await uploadImage(renderFile(), "Rendu de l'essayage");
      sessionStorage.setItem(flashRenderKey(target.artistSlug, target.flashId), JSON.stringify(image));
    } catch {
      /* la demande part sans le rendu */
    }
    window.location.assign(target.requestHref);
  }

  return (
    <section className="mt-3 space-y-4">
      <div className="relative overflow-hidden rounded-2xl border border-border bg-surface-2" style={{ aspectRatio: `${photo.width} / ${photo.height}` }}>
        {/* eslint-disable-next-line @next/next/no-img-element -- rendu local (blob:) */}
        <img src={result.url} alt={`Rendu du tatouage « ${title} » sur ta photo`} className="absolute inset-0 h-full w-full object-contain" />
        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full bg-fg px-3 py-1.5 text-xs font-semibold text-bg">
          <Icon name={result.ai ? "sparkle" : "image"} size={14} /> {result.ai ? "Rendu IA" : "Aperçu"}
        </span>
      </div>
      {result.notice && (
        <p role="status" className="rounded-xl bg-surface-2 p-3 text-sm">
          {result.notice}
        </p>
      )}
      <p className="text-sm text-muted">Aperçu indicatif : le résultat final dépend de ta peau et du travail du tatoueur.</p>

      {target.kind === "flash" ? (
        target.requestHref ? (
          <div className="space-y-1.5">
            <Button size="lg" className="w-full" onClick={bookFlash} disabled={sending}>
              <Icon name="calendar" size={20} /> {sending ? "Un instant…" : "Réserver ce flash"}
            </Button>
            <p className="text-center text-sm text-muted">Ton rendu est joint à ta demande. {target.artistName} te répond pour fixer la date.</p>
          </div>
        ) : (
          <p className="rounded-xl bg-surface-2 p-3 text-center text-[15px]">Ce flash est déjà pris : il ne peut plus être réservé.</p>
        )
      ) : sent ? (
        <div className="rounded-2xl bg-success/10 p-4">
          <p className="flex items-center gap-2 font-semibold text-success">
            <Icon name="check" size={20} strokeWidth={3} /> Rendu envoyé à {target.artistName}
          </p>
          <Link href={`/demande/${target.token}`} className="mt-1 inline-flex h-11 items-center text-[15px] font-medium underline">
            Voir la conversation
          </Link>
        </div>
      ) : target.closed ? (
        <p className="rounded-xl bg-surface-2 p-3 text-center text-[15px]">Cette conversation est close : tu peux garder le rendu en le téléchargeant.</p>
      ) : (
        <div className="space-y-1.5">
          <Button size="lg" className="w-full" onClick={sendToArtist} disabled={sending}>
            <Icon name="send" size={20} /> {sending ? "Envoi…" : `Envoyer le rendu à ${target.artistName}`}
          </Button>
          <p className="text-center text-sm text-muted">Pour valider la place et la taille avant la séance.</p>
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-accent">
          {error}
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <a href={result.url} download="essayage-fastattoo.jpg" className={buttonClass("outline", "md", "w-full")}>
          <Icon name="download" size={18} /> Télécharger
        </a>
        <Button variant="outline" className="w-full" onClick={onReplace}>
          <Icon name="edit" size={18} /> Replacer
        </Button>
      </div>
      <PhotoInput id="tryon-other" capture onPick={onRetake}>
        <span className={buttonClass("ghost", "md", "w-full")}>
          <Icon name="camera" size={18} /> Essayer avec une autre photo
        </span>
      </PhotoInput>
      <p className="text-center text-xs text-muted">
        Ta photo n&apos;est pas enregistrée sur Fastattoo{target.kind === "design" ? ", sauf si tu envoies le rendu" : ", sauf si tu la joins à ta demande"}.
      </p>
    </section>
  );
}
