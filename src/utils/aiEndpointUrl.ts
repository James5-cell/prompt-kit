const MAX_AI_ENDPOINT_URL_LENGTH = 2_048;

export class AIEndpointUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AIEndpointUrlError';
  }
}

function parseIPv4(hostname: string): number[] | null {
  const parts = hostname.split('.');
  if (parts.length !== 4) return null;
  const octets = parts.map(part => Number(part));
  if (octets.some(octet => !Number.isInteger(octet) || octet < 0 || octet > 255)) return null;
  return octets;
}

function isBlockedIPv4(octets: number[]): boolean {
  const [a, b] = octets;
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isBlockedIPv6(hostname: string): boolean {
  const address = hostname.toLowerCase();
  return (
    address === '::' ||
    address === '::1' ||
    address.startsWith('::ffff:') ||
    address.startsWith('fc') ||
    address.startsWith('fd') ||
    /^fe[89ab]/.test(address) ||
    address.startsWith('ff')
  );
}

function isBlockedLiteralHost(hostname: string): boolean {
  const ipv4 = parseIPv4(hostname);
  if (ipv4) return isBlockedIPv4(ipv4);
  return hostname.includes(':') && isBlockedIPv6(hostname);
}

function hasControlCharacter(value: string): boolean {
  for (const character of value) {
    const code = character.charCodeAt(0);
    if (code < 32 || code === 127) return true;
  }
  return false;
}

export function normalizeAIEndpointUrl(value: string): string {
  const input = value.trim();
  if (!input) throw new AIEndpointUrlError('请输入 API URL。');
  if (input.length > MAX_AI_ENDPOINT_URL_LENGTH) {
    throw new AIEndpointUrlError('API URL 过长。');
  }
  if (hasControlCharacter(input)) {
    throw new AIEndpointUrlError('API URL 包含无效字符。');
  }

  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new AIEndpointUrlError('请输入完整的 HTTPS API URL。');
  }

  if (url.protocol !== 'https:') {
    throw new AIEndpointUrlError('API URL 必须使用 HTTPS。');
  }
  if (url.username || url.password || url.hash) {
    throw new AIEndpointUrlError('API URL 不能包含账号、密码或片段。');
  }

  const hostname = url.hostname.toLowerCase().replace(/\.$/, '');
  if (
    !hostname ||
    hostname === 'localhost' ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    isBlockedLiteralHost(hostname.replace(/^\[|\]$/g, ''))
  ) {
    throw new AIEndpointUrlError('API URL 必须是公网 HTTPS 地址。');
  }

  url.hostname = hostname;
  url.pathname = url.pathname.replace(/\/+$/, '') || '/';
  const normalized = url.toString();
  return url.pathname === '/' && !url.search && !url.port
    ? url.origin
    : normalized;
}
