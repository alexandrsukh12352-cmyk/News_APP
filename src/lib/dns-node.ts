import { lookup } from "node:dns/promises";

export async function hostResolvesPrivate(
  host: string,
  isPrivateIp: (ip: string) => boolean,
): Promise<boolean> {
  const resolved = await lookup(host, { all: true });
  return resolved.some((item) => isPrivateIp(item.address));
}
