import Link from "next/link";
import { requirePageUser } from "@/server/auth/require-page-user";
import { privacyNotice } from "@/server/privacy/notice";
import { PageHeading } from "@/components/layout/page-heading";
export default async function PrivacyPage() {
  const { user } = await requirePageUser("/privacy");
  const notice = await privacyNotice();
  return (
    <section className="max-w-3xl">
      <PageHeading
        eyebrow="VOS INFORMATIONS"
        title="Données personnelles"
        description="Comprendre l’usage de vos données et exercer vos droits."
      />
      {!notice.configured && user.role === "ADMIN" && (
        <p
          role="alert"
          className="mb-6 rounded-xl border border-amber-500 p-4 text-sm"
        >
          Notice à configurer : renseignez PRIVACY_NOTICE_PATH et montez le
          fichier UTF-8. Voir docs/PRIVACY.md.
        </p>
      )}
      <div className="rounded-2xl border bg-card p-6 text-sm leading-7 break-words whitespace-pre-wrap">
        {notice.text}
      </div>
      {user.role === "ADMIN" && (
        <Link
          href="/admin/privacy"
          className="mt-6 inline-block text-primary underline"
        >
          Conservation et revue des archives
        </Link>
      )}
    </section>
  );
}
