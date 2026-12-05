// Kill switch for server-side open_catalog reads. Default on.
// OPEN_CATALOG_READ=off stops the new read path.

type CatalogEnv = {
  OPEN_CATALOG_READ?: string;
};

export function openCatalogReadEnabled(env?: CatalogEnv): boolean {
  const source = env ?? (process.env as CatalogEnv);
  const flag = source.OPEN_CATALOG_READ;
  if (typeof flag === "string" && flag.trim().toLowerCase() === "off") return false;
  return true;
}
