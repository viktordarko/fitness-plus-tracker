/**
 * Same-site paths only, so `next` can't redirect elsewhere. Control characters and backslashes are refused because
 * browsers drop or rewrite them: "/\t/evil.example" becomes "//evil.example".
 */
export function safeNext(value: string | null | undefined): string {
  const next = value ?? "";
  // oxlint-disable-next-line no-control-regex -- matching control characters is the point (see above)
  return /^\/(?![/\\])/.test(next) && !/[\u0000-\u001f\u007f\\]/.test(next) ? next : "/workouts";
}
