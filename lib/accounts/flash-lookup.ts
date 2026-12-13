import "server-only";
import { demoFlashes, type Flash } from "@/lib/flashes";
import { accountIdFromArtistId } from "@/lib/requests/model";
import { isDemoArtist } from "@/lib/showcase";
import { listPublicFlashes } from "./flashes-db";

/** Un flash montré sur le profil (disponible ou réservé), ou null. */
export async function findPublicFlash(a: { id: string; styles: Flash["style"][]; priceFrom: number }, id: string): Promise<Flash | null> {
  let list: Flash[] = [];
  if (isDemoArtist(a)) list = demoFlashes(a);
  else {
    const accountId = accountIdFromArtistId(a.id);
    if (accountId != null && process.env.DATABASE_URL) list = await listPublicFlashes(accountId).catch(() => []);
  }
  return list.find((f) => f.id === id) ?? null;
}
