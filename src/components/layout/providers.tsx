"use client";
import { ThemeProvider, useTheme } from "next-themes";
import { Toaster } from "sonner";
import { setNonce } from "get-nonce";
import { DocumentNavigation } from "./document-navigation";
function Notifications() {
  const { resolvedTheme } = useTheme();
  return (
    <Toaster
      theme={resolvedTheme === "dark" ? "dark" : "light"}
      richColors
      closeButton
      toastOptions={{ closeButtonAriaLabel: "Fermer la notification" }}
      position="top-right"
    />
  );
}
export function Providers({
  children,
  nonce,
}: {
  children: React.ReactNode;
  nonce?: string;
}) {
  // Only in the browser: module-global state must never mix concurrent SSR requests.
  // router.refresh may carry a new RSC nonce; the document's CSP has not changed.
  const documentNonce =
    typeof window === "undefined"
      ? nonce
      : (document.querySelector<HTMLScriptElement>("script[nonce]")?.nonce ??
        nonce);
  if (typeof window !== "undefined" && documentNonce) setNonce(documentNonce);
  return (
    <ThemeProvider
      nonce={documentNonce}
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
    >
      <Notifications />
      <DocumentNavigation />
      {children}
    </ThemeProvider>
  );
}
