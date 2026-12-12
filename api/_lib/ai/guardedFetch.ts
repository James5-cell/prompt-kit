import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { normalizeAIEndpointUrl } from '../../../src/utils/aiEndpointUrl.js';

const blockedAddresses = new BlockList();

blockedAddresses.addSubnet('0.0.0.0', 8, 'ipv4');
blockedAddresses.addSubnet('10.0.0.0', 8, 'ipv4');
blockedAddresses.addSubnet('100.64.0.0', 10, 'ipv4');
blockedAddresses.addSubnet('127.0.0.0', 8, 'ipv4');
blockedAddresses.addSubnet('169.254.0.0', 16, 'ipv4');
blockedAddresses.addSubnet('172.16.0.0', 12, 'ipv4');
blockedAddresses.addSubnet('192.0.0.0', 24, 'ipv4');
blockedAddresses.addSubnet('192.0.2.0', 24, 'ipv4');
blockedAddresses.addSubnet('192.88.99.0', 24, 'ipv4');
blockedAddresses.addSubnet('192.168.0.0', 16, 'ipv4');
blockedAddresses.addSubnet('198.18.0.0', 15, 'ipv4');
blockedAddresses.addSubnet('198.51.100.0', 24, 'ipv4');
blockedAddresses.addSubnet('203.0.113.0', 24, 'ipv4');
blockedAddresses.addSubnet('224.0.0.0', 4, 'ipv4');
blockedAddresses.addSubnet('240.0.0.0', 4, 'ipv4');

blockedAddresses.addSubnet('::', 96, 'ipv6');
blockedAddresses.addSubnet('::ffff:0:0', 96, 'ipv6');
blockedAddresses.addSubnet('64:ff9b::', 96, 'ipv6');
blockedAddresses.addSubnet('64:ff9b:1::', 48, 'ipv6');
blockedAddresses.addSubnet('100::', 64, 'ipv6');
blockedAddresses.addSubnet('2001::', 32, 'ipv6');
blockedAddresses.addSubnet('2001:2::', 48, 'ipv6');
blockedAddresses.addSubnet('2001:10::', 28, 'ipv6');
blockedAddresses.addSubnet('2001:20::', 28, 'ipv6');
blockedAddresses.addSubnet('2001:db8::', 32, 'ipv6');
blockedAddresses.addSubnet('2002::', 16, 'ipv6');
blockedAddresses.addSubnet('fc00::', 7, 'ipv6');
blockedAddresses.addSubnet('fe80::', 10, 'ipv6');
blockedAddresses.addSubnet('ff00::', 8, 'ipv6');

export class AIEndpointSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIEndpointSafetyError';
  }
}

function assertPublicAddress(address: string, family: number): void {
  const normalizedAddress = address.split('%', 1)[0];
  if ((family === 4 || family === 6) && blockedAddresses.check(normalizedAddress, family === 4 ? 'ipv4' : 'ipv6')) {
    throw new AIEndpointSafetyError('API URL 必须指向公网地址。');
  }
}

export async function assertPublicAIEndpoint(apiUrl: string): Promise<URL> {
  let normalizedUrl: string;
  try {
    normalizedUrl = normalizeAIEndpointUrl(apiUrl);
  } catch (error) {
    throw new AIEndpointSafetyError(error instanceof Error ? error.message : 'API URL 无效。');
  }

  const url = new URL(normalizedUrl);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const literalFamily = isIP(hostname);
  let addresses: Array<{ address: string; family: number }>;

  if (literalFamily) {
    addresses = [{ address: hostname, family: literalFamily }];
  } else {
    try {
      addresses = await lookup(hostname, { all: true, verbatim: true });
    } catch {
      throw new AIEndpointSafetyError('API URL 的域名无法解析。');
    }
  }

  if (addresses.length === 0) {
    throw new AIEndpointSafetyError('API URL 的域名无法解析。');
  }
  for (const address of addresses) assertPublicAddress(address.address, address.family);
  return url;
}

export function createGuardedAIEndpointFetch(): typeof globalThis.fetch {
  const nativeFetch = globalThis.fetch.bind(globalThis);
  return async (input, init) => {
    const originalRequest = new Request(input, init);
    await assertPublicAIEndpoint(originalRequest.url);
    const request = new Request(originalRequest, { redirect: 'manual' });
    const response = await nativeFetch(request);

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => {});
      throw new AIEndpointSafetyError('API URL 返回了重定向，请填写最终 HTTPS 地址。');
    }
    return response;
  };
}
