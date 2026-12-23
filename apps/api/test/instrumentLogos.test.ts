import { describe, expect, it, vi } from 'vitest';
import { fetchLogo, isSafeSvg } from '../src/services/instrumentLogos.js';

const svg = (body: string, attributes = '') => `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"${attributes}>${body}</svg>`;
const plain = svg('<defs><clipPath id="a"><path d="M0 0h40v40H0z"/></clipPath></defs><g clip-path="url(#a)" fill="#fff"><circle cx="20" cy="20" r="9" /></g>');
const answer = (body: string, type = 'image/svg+xml', status = 200) => vi.fn(async () => new Response(body, { status, headers: { 'content-type': type } })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;

describe('security logos', () => {
  it('accepts a drawing made only of shapes', () => {
    expect(isSafeSvg(plain)).toBe(true);
    expect(isSafeSvg(svg('<mask id="m" style="mask-type:alpha"><path d="M0 0"/></mask>'))).toBe(true);
  });

  it('refuses anything that can run, load or link', () => {
    for (const bad of [
      svg('<script>alert(1)</script>'), svg('<path d="M0 0"/>', ' onload="alert(1)"'), svg('<path d="M0 0" onclick="alert(1)"/>'),
      svg('<foreignObject><p>x</p></foreignObject>'), svg('<image href="https://example.com/x.png"/>'), svg('<use xlink:href="#a"/>'),
      svg('<a href="javascript:alert(1)"><path d="M0 0"/></a>'), svg('<style>@import "https://example.com"</style>'),
      svg('<path style="background:url(https://example.com)"/>'), svg('<path fill="url(https://example.com/x)"/>'), svg('<path fill="url( #a) url(//example.com)"/>'),
      svg('<path d=\'M0 0\'/>'), svg('<!-- x -->'), svg('&lt;script&gt;'), `<!DOCTYPE svg>${plain}`, `<?xml version="1.0"?>${plain}`,
      svg('<path d="M0 0"/>').replace('2000/svg', '1999/xhtml'), svg(`<path d="${'M0 0'.repeat(20_000)}"/>`), '<html></html>', '',
    ]) expect(isSafeSvg(bad), bad.slice(0, 120)).toBe(false);
  });

  it('sends only the ISIN and tells a missing logo from a source that is down', async () => {
    const found = answer(plain);
    expect(await fetchLogo('GB0005405286', 'light', found)).toBe(plain);
    expect(found).toHaveBeenCalledTimes(1);
    expect(found.mock.calls[0]![0]).toBe('https://assets.traderepublic.com/img/logos/GB0005405286/v2/light.min.svg');
    expect(await fetchLogo('GB0005405286', 'light', answer('no', 'application/xml', 403))).toBeNull();
    expect(await fetchLogo('GB0005405286', 'light', answer(plain, 'text/html'))).toBeNull();
    expect(await fetchLogo('GB0005405286', 'light', answer(svg('<script/>')))).toBeNull();
    await expect(fetchLogo('GB0005405286', 'light', answer('no', 'text/plain', 503))).rejects.toThrow('LOGO_SOURCE_503');
  });
});
