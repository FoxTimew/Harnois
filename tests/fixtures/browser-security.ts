import { test as base, expect } from "@playwright/test";
export * from "@playwright/test";
export const test = base.extend<{ securityEvidence: void }>({
  securityEvidence: [
    async ({ page }, use, info) => {
      const consoleViolations: string[] = [],
        documents = new Set<string>();
      const cookies = new Set<string>();
      const pending: Promise<void>[] = [];
      await page.addInitScript(() => {
        (window as unknown as { cspViolations: string[] }).cspViolations = [];
        document.addEventListener("securitypolicyviolation", (event) => {
          (window as unknown as { cspViolations: string[] }).cspViolations.push(
            event.effectiveDirective,
          );
          console.error(`HARNOIS_CSP_VIOLATION:${event.effectiveDirective}`);
        });
      });
      page.on("console", (message) => {
        if (
          /HARNOIS_CSP_VIOLATION|content security policy|violates.*directive/i.test(
            message.text(),
          )
        )
          consoleViolations.push(message.text().split("\n")[0]);
      });
      page.on("response", (response) => {
        const task = (async () => {
          const path = new URL(response.url()).pathname;
          if (response.request().resourceType() === "document")
            documents.add(path);
          for (const header of await response.headersArray())
            if (header.name.toLowerCase() === "set-cookie") {
              const first = header.value.indexOf("="),
                semicolon = header.value.indexOf(";");
              // Values never enter test reports or logs.
              cookies.add(
                `${path} | ${header.value.slice(0, first)}=<redacted>${semicolon >= 0 ? header.value.slice(semicolon) : ""}`,
              );
            }
        })();
        pending.push(task);
      });
      await use();
      await Promise.all(pending);
      await info.attach("security-evidence", {
        body: JSON.stringify(
          {
            documents: [...documents],
            cookies: [...cookies],
            cspConsoleErrors: consoleViolations,
          },
          null,
          2,
        ),
        contentType: "application/json",
      });
      expect(
        consoleViolations,
        "No CSP violation during the complete browser journey",
      ).toEqual([]);
    },
    { auto: true },
  ],
});
