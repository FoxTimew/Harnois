/** Return only to app pages. Never follow an external URL, encoded separator or an authentication loop. */
export function safeReturnUrl(input?: string | null) {
  if (
    !input ||
    !(
      input === "/" ||
      /^\/(profile|admin|dashboard|my-space|assignments|employees|equipment|software|subscriptions|licenses|accounts|invoices|references|scan|my-equipment|my-software|my-accounts)(\/|$|\?)/.test(
        input,
      )
    ) ||
    /[\\\r\n]|%2f|%5c/i.test(input)
  )
    return "/";
  const url = new URL(input, "https://harnois.invalid");
  return url.origin === "https://harnois.invalid" &&
    (url.pathname === "/" ||
      /^\/(profile|admin|dashboard|my-space|assignments|employees|equipment|software|subscriptions|licenses|accounts|invoices|references|scan|my-equipment|my-software|my-accounts)(\/|$)/.test(
        url.pathname,
      ))
    ? `${url.pathname}${url.search}`
    : "/";
}
