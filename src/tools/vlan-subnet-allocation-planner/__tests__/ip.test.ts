import { describe, expect, it } from "vitest";
import {
  ipToLong,
  isValidIpv4,
  longToIp,
  normalizeBaseCidr,
  parseCidr,
  prefixForHosts,
  subnetSizeForPrefix,
} from "../ip";

describe("ip utilities", () => {
  it("validates IPv4 addresses", () => {
    expect(isValidIpv4("10.0.0.1")).toBe(true);
    expect(isValidIpv4("256.0.0.1")).toBe(false);
    expect(isValidIpv4("10.0.0")).toBe(false);
    expect(isValidIpv4("a.b.c.d")).toBe(false);
  });

  it("round-trips ip <-> long", () => {
    const ip = "192.168.1.1";
    expect(longToIp(ipToLong(ip))).toBe(ip);
  });

  it("parses a /16 network", () => {
    const info = parseCidr("10.0.5.7/16");
    expect(info.network).toBe("10.0.0.0");
    expect(info.broadcast).toBe("10.0.255.255");
    expect(info.netmask).toBe("255.255.0.0");
    expect(info.wildcard).toBe("0.0.255.255");
    expect(info.totalAddresses).toBe(65536);
    expect(info.usableHosts).toBe(65534);
  });

  it("handles /31 and /32", () => {
    const p31 = parseCidr("10.0.0.0/31");
    expect(p31.usableHosts).toBe(2);
    expect(p31.firstUsable).toBe("10.0.0.0");
    expect(p31.lastUsable).toBe("10.0.0.1");
    const p32 = parseCidr("10.0.0.5/32");
    expect(p32.usableHosts).toBe(1);
    expect(p32.firstUsable).toBe("10.0.0.5");
  });

  it("normalizes base CIDR", () => {
    const info = normalizeBaseCidr("10.0.5.7/24");
    expect(info.network).toBe("10.0.5.0");
  });

  it("computes prefix for host counts", () => {
    expect(prefixForHosts(1)).toBe(31);
    expect(prefixForHosts(2)).toBe(31);
    expect(prefixForHosts(3)).toBe(29);
    expect(prefixForHosts(14)).toBe(28);
    expect(prefixForHosts(15)).toBe(27);
    expect(prefixForHosts(254)).toBe(24);
  });

  it("computes subnet size", () => {
    expect(subnetSizeForPrefix(24)).toBe(256);
    expect(subnetSizeForPrefix(32)).toBe(1);
    expect(subnetSizeForPrefix(0)).toBe(4294967296);
  });
});