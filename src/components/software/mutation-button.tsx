"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { softwareAction } from "@/app/(app)/software/actions";
import { actionMessage } from "@/lib/action-result";
import { Button } from "@/components/ui/button";
export function MutationButton({
  kind,
  input,
  children,
  confirmation,
  redirectTo,
}: {
  kind: Parameters<typeof softwareAction>[0];
  input: unknown;
  children: React.ReactNode;
  confirmation?: string;
  redirectTo?: string;
}) {
  const [pending, start] = useTransition(),
    [message, setMessage] = useState(""),
    router = useRouter();
  return (
    <div>
      <Button
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (confirmation && !window.confirm(confirmation)) return;
          start(async () => {
            const r = await softwareAction(kind, input);
            setMessage(
              r.error ? actionMessage(r.error) : (r.success ?? "Enregistré."),
            );
            if (!r.error && redirectTo) router.push(redirectTo);
          });
        }}
      >
        {children}
      </Button>
      {message && (
        <p role="status" className="mt-2 max-w-prose text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
