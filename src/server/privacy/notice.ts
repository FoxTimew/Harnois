import "server-only";
import { open } from "node:fs/promises";
import { getServerEnv } from "@/server/env";
export const defaultPrivacyNotice = `Harnois sert à gérer le parc informatique, les accès, l’assistance et les arrivées et départs.

Les informations professionnelles et les historiques sont accessibles aux personnes autorisées selon leurs fonctions. Les secrets d’authentification ne figurent jamais dans une copie de données.

L’organisation qui exploite cette installation doit préciser le responsable du traitement, les bases légales, les destinataires, les éventuels transferts, les durées applicables et le contact pour exercer vos droits. Cette notice n’est pas encore personnalisée.

Vous pouvez demander une copie de vos données au responsable de votre organisation. Un administrateur examine les données de tiers avant remise. Les historiques conservés restent des données personnelles.`;
export async function privacyNotice() {
  const path = getServerEnv().PRIVACY_NOTICE_PATH;
  if (!path) return { text: defaultPrivacyNotice, configured: false };
  try {
    const handle = await open(path, "r");
    try {
      const stat = await handle.stat();
      if (!stat.isFile() || stat.size > 65536) throw new Error();
      const bytes = Buffer.alloc(65537);
      const { bytesRead } = await handle.read(bytes, 0, bytes.length, 0);
      if (bytesRead > 65536) throw new Error();
      const text = new TextDecoder("utf-8", { fatal: true })
        .decode(bytes.subarray(0, bytesRead))
        .trim();
      if (!text) throw new Error();
      return { text, configured: true };
    } finally {
      await handle.close();
    }
  } catch {
    return { text: defaultPrivacyNotice, configured: false };
  }
}
