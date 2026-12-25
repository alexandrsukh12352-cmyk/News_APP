const REPO = "alexandrsukh12352-cmyk/News_APP";

export type AppUpdate = { version: string; url: string };

type Release = {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  assets?: { name?: string; browser_download_url?: string }[];
};

export function isNewer(latest: string, current: string): boolean {
  const parts = (value: string) => value.replace(/^v/i, "").split(".").map((part) => Number.parseInt(part, 10) || 0);
  const [left, right] = [parts(latest), parts(current)];
  for (let index = 0; index < 3; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0);
    if (diff) return diff > 0;
  }
  return false;
}

/** The APK of a newer release. A release without an APK is not an update for a phone. */
export function apkUpdate(release: Release, current: string): AppUpdate | null {
  const version = (release.tag_name || "").replace(/^v/i, "");
  if (release.draft || release.prerelease || !isNewer(version, current)) return null;
  const url = release.assets?.find((asset) => asset.name?.toLowerCase().endsWith(".apk"))?.browser_download_url;
  return url?.startsWith(`https://github.com/${REPO}/`) ? { version, url } : null;
}

export async function findApkUpdate(current: string): Promise<AppUpdate | null> {
  const response = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
    headers: { accept: "application/vnd.github+json" },
  });
  return response.ok ? apkUpdate((await response.json()) as Release, current) : null;
}
