/**
 * The address with a slash added when the app was opened at a folder path without one (`/app` instead of `/app/`),
 * so relative requests (`config`, `sync`, icons) reach the relay; `undefined` when nothing needs to change.
 * Behind a proxy that strips the prefix, the relay sees `/` for both and cannot redirect itself.
 */
export function directoryUrl(href: string): string | undefined {
  const url = new URL(href);
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  if (url.pathname.endsWith("/")) return undefined;
  const lastSegment = url.pathname.slice(url.pathname.lastIndexOf("/") + 1);
  if (lastSegment.includes(".")) return undefined;
  url.pathname += "/";
  return url.href;
}
