"use client";
import { useEffect } from "react";

/** Permissions-Policy belongs to the document, not to an App Router segment. */
export function DocumentNavigation() {
  useEffect(() => {
    function navigate(event: MouseEvent) {
      if (
        event.button !== 0 ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.altKey
      )
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>("a[href]")
          : null;
      if (!link || link.target || link.hasAttribute("download")) return;
      const target = new URL(link.href, location.href);
      if (target.origin !== location.origin || target.href === location.href)
        return;
      if (
        (location.pathname === "/scan" || target.pathname === "/scan") &&
        target.pathname !== location.pathname
      ) {
        event.preventDefault();
        event.stopPropagation();
        location.assign(target.href);
      }
    }
    document.addEventListener("click", navigate, true);
    return () => document.removeEventListener("click", navigate, true);
  }, []);
  return null;
}
