// One switch for every Podscan client in the app.
// True only when a key is set and PODSCAN_LIVE is not off.
// The key value is never returned or logged.

type PodscanEnv = {
  PODSCAN_API_KEY?: string;
  PODSCAN_LIVE?: string;
};

export function podscanLiveEnabled(env?: PodscanEnv): boolean {
  const source = env ?? (process.env as PodscanEnv);
  const key = source.PODSCAN_API_KEY;
  if (typeof key !== "string" || key.trim() === "") return false;
  const flag = source.PODSCAN_LIVE;
  if (typeof flag === "string" && flag.trim().toLowerCase() === "off") return false;
  return true;
}
