export interface ParsedArgs {
  dumpPath: string | null;
  checkpointDir: string | null;
  commit: boolean;
  confirm: number | null;
  rss: boolean;
  apple: boolean;
  fresh: boolean;
}

export function parseArgs(argv: string[]): ParsedArgs {
  const args: ParsedArgs = {
    dumpPath: null,
    checkpointDir: null,
    commit: false,
    confirm: null,
    rss: false,
    apple: false,
    fresh: false,
  };
  const rest = [...argv];
  while (rest.length > 0) {
    const token = rest.shift();
    if (!token) break;
    if (token === "--commit") args.commit = true;
    else if (token === "--rss") args.rss = true;
    else if (token === "--apple") args.apple = true;
    else if (token === "--fresh") args.fresh = true;
    else if (token === "--dump" || token.startsWith("--dump=")) args.dumpPath = takeValue(token, rest);
    else if (token === "--checkpoint" || token.startsWith("--checkpoint=")) args.checkpointDir = takeValue(token, rest);
    else if (token === "--confirm" || token.startsWith("--confirm=")) args.confirm = parseWhole(takeValue(token, rest));
    else throw new Error("Unknown flag.");
  }
  return args;
}

function takeValue(token: string, rest: string[]): string {
  const eq = token.indexOf("=");
  const inline = eq === -1 ? null : token.slice(eq + 1);
  const value = inline == null || inline === "" ? rest.shift() : inline;
  if (value == null || value.startsWith("--")) throw new Error("Missing a flag value.");
  return value;
}

function parseWhole(value: string): number {
  if (!/^\d+$/.test(value)) throw new Error("Bad number.");
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) throw new Error("Bad number.");
  return parsed;
}
