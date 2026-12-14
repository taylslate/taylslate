/** True when a Supabase auth session cookie name is present. Values are never read. */
export function hasAuthSessionCookie(names: readonly string[]): boolean {
  return names.some((name) => /^sb-[^-]+-auth-token(\.\d+)?$/.test(name));
}
