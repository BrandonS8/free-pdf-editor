/**
 * Link URL validation. Only http, https and mailto links are ever stored or written to a PDF:
 * `javascript:`, `data:`, `file:` and friends are refused.
 */

export const SAFE_PROTOCOLS: readonly string[] = ['http:', 'https:', 'mailto:'];

// eslint-disable-next-line no-control-regex -- stripping control characters is the point
const CONTROL = /[\u0000-\u001f\u007f\s]/g;

/**
 * Normalise user input to a safe absolute URL, or null when it is not acceptable.
 * Input without a scheme that looks like a host (`example.com/x`) gets `https://`; an address
 * (`a@b.co`) gets `mailto:`.
 */
export function safeUrl(input: string | null | undefined): string | null {
  if (typeof input !== 'string') return null;
  let text = input.replace(CONTROL, '');
  if (!text || text.length > 2048) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) {
    if (/^[^/@]+@[^/@]+\.[^/@]+$/.test(text)) text = `mailto:${text}`;
    else if (/^[^/?#:]+\.[^/?#:]+([/?#:].*)?$/.test(text)) text = `https://${text}`;
    else return null;
  }
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (!SAFE_PROTOCOLS.includes(u.protocol)) return null;
  if (u.protocol !== 'mailto:' && !u.hostname) return null;
  if (u.protocol === 'mailto:' && !u.pathname) return null;
  return u.protocol === 'mailto:' ? text : u.href;
}

export const isSafeUrl = (input: string | null | undefined): boolean => safeUrl(input) !== null;
