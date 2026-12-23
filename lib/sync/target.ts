type Env = Record<string, string | undefined>;

export interface SyncTarget {
  url: string;
  key: string;
}

const LOCAL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function isLocalUrl(url: string): boolean {
  return LOCAL_HOSTS.has(new URL(url).hostname);
}

/** The shell wins over the default env file, like dotenv, but a file named with --env wins over the shell. */
export function resolveSyncTarget(input: { shell: Env; file: Env; fileName: string; fileWins: boolean }): SyncTarget {
  const env = input.fileWins ? { ...input.shell, ...input.file } : { ...input.file, ...input.shell };
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_SECRET_KEY;
  if (!url || !key) {
    throw new Error(`NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set (${input.fileName}).`);
  }
  if (!URL.canParse(url)) throw new Error(`NEXT_PUBLIC_SUPABASE_URL is not a valid URL (${input.fileName}).`);
  return { url, key };
}
