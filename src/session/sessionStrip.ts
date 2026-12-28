import { $ } from "../dom";

/**
 * Tells the styles how large the strip with timer, private writing and votes is, as `--strip-width` and
 * `--strip-height`, so what lies below or beside it makes room. Where it is no box of its own, both are 0.
 */
export function measureSessionStrip(): void {
  const strip = $<HTMLElement>("#session-strip");
  new ResizeObserver(() => {
    const { width, height } = strip.getBoundingClientRect();
    document.documentElement.style.setProperty("--strip-width", `${Math.ceil(width)}px`);
    document.documentElement.style.setProperty("--strip-height", `${Math.ceil(height)}px`);
  }).observe(strip);
}
