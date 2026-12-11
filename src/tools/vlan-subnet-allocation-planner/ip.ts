export interface CidrInfo {
  ip: string;
  network: string;
  prefix: number;
  netmask: string;
  wildcard: string;
  broadcast: string;
  firstUsable: string;
  lastUsable: string;
  usableHosts: number;
  totalAddresses: number;
  ipLong: number;
  networkLong: number;
  broadcastLong: number;
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;

export function isValidIpv4(ip: string): boolean {
  const m = IPV4_RE.exec(ip.trim());
  if (!m) return false;
  for (let i = 1; i <= 4; i += 1) {
    const part = m[i];
    if (part === undefined) return false;
    const n = Number(part);
    if (!Number.isInteger(n) || n < 0 || n > 255) return false;
  }
  return true;
}

export function ipToLong(ip: string): number {
  if (!isValidIpv4(ip)) throw new Error(`Invalid IPv4 address: ${ip}`);
  const parts = ip.trim().split(".").map((p) => Number(p));
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;
  const c = parts[2] ?? 0;
  const d = parts[3] ?? 0;
  return (((a << 24) >>> 0) + ((b << 16) >>> 0) + ((c << 8) >>> 0) + (d >>> 0)) >>> 0;
}

export function longToIp(value: number): string {
  const n = value >>> 0;
  return [
    (n >>> 24) & 0xff,
    (n >>> 16) & 0xff,
    (n >>> 8) & 0xff,
    n & 0xff,
  ].join(".");
}

export function parseCidr(cidr: string): CidrInfo {
  const trimmed = cidr.trim();
  const slash = trimmed.indexOf("/");
  if (slash <= 0) throw new Error(`Invalid CIDR: ${cidr}`);
  const ipPart = trimmed.slice(0, slash);
  const prefixPart = trimmed.slice(slash + 1);
  if (!isValidIpv4(ipPart)) throw new Error(`Invalid IPv4 in CIDR: ${cidr}`);
  const prefix = Number(prefixPart);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid prefix length: ${prefixPart}`);
  }
  const ipLong = ipToLong(ipPart);
  const maskLong = prefix === 0 ? 0 : ((0xffffffff << (32 - prefix)) >>> 0);
  const networkLong = (ipLong & maskLong) >>> 0;
  const broadcastLong = (networkLong | (~maskLong >>> 0)) >>> 0;
  const totalAddresses = broadcastLong - networkLong + 1;

  let firstUsable: string;
  let lastUsable: string;
  let usableHosts: number;

  if (prefix === 32) {
    firstUsable = longToIp(networkLong);
    lastUsable = longToIp(networkLong);
    usableHosts = 1;
  } else if (prefix === 31) {
    firstUsable = longToIp(networkLong);
    lastUsable = longToIp(broadcastLong);
    usableHosts = 2;
  } else {
    firstUsable = longToIp(networkLong + 1);
    lastUsable = longToIp(broadcastLong - 1);
    usableHosts = totalAddresses - 2;
  }

  return {
    ip: ipPart,
    network: longToIp(networkLong),
    prefix,
    netmask: longToIp(maskLong),
    wildcard: longToIp(~maskLong >>> 0),
    broadcast: longToIp(broadcastLong),
    firstUsable,
    lastUsable,
    usableHosts,
    totalAddresses,
    ipLong,
    networkLong,
    broadcastLong,
  };
}

export function prefixForHosts(hosts: number): number {
  if (!Number.isFinite(hosts) || hosts < 1) {
    throw new Error(`Invalid host count: ${hosts}`);
  }
  if (hosts <= 2) return 31;
  let size = 2;
  let prefix = 31;
  while (size - 2 < hosts) {
    if (prefix === 0) return 0;
    prefix -= 1;
    size *= 2;
  }
  return prefix;
}

export function cidrAt(networkLong: number, prefix: number): CidrInfo {
  return parseCidr(`${longToIp(networkLong)}/${prefix}`);
}

export function normalizeBaseCidr(cidr: string): CidrInfo {
  const info = parseCidr(cidr);
  return cidrAt(info.networkLong, info.prefix);
}

export function subnetSizeForPrefix(prefix: number): number {
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > 32) {
    throw new Error(`Invalid prefix: ${prefix}`);
  }
  return prefix === 0 ? 0x100000000 : Math.pow(2, 32 - prefix);
}