import { describe, expect, it } from 'vitest';
import { apartmentPortalUrl, deriveStayAccessToken, formatStayAccessCode, normalizeApartmentUnit } from '../lib/apartmentAccess';
import { hashToken } from '../lib/crypto';

describe('Permanent apartment QR links', () => {
  it('keeps the printed URL stable and free of stay information', () => {
    expect(apartmentPortalUrl('1a', 'https://guest-erp.vercel.app/')).toBe('https://guest-erp.vercel.app/portal?unit=1A');
    expect(apartmentPortalUrl('8B', 'https://guest-erp.vercel.app')).toBe('https://guest-erp.vercel.app/portal?unit=8B');
    expect(normalizeApartmentUnit('1A&token=secret')).toBeNull();
  });
  it('derives the same server token with formatted or lowercase input', async () => {
    const code = 'ABCD2345JKLM';
    expect(formatStayAccessCode(code)).toBe('ABCD-2345-JKLM');
    const expected = await hashToken('guestcare:permanent-qr:v1:1A:ABCD2345JKLM');
    expect(await deriveStayAccessToken('1a', 'abcd-2345-jklm')).toBe(expected);
    expect(await deriveStayAccessToken('1B', code)).not.toBe(expected);
    expect(expected).toMatch(/^[0-9a-f]{64}$/);
  });
  it('rejects invalid or guessed short codes', async () => {
    await expect(deriveStayAccessToken('1A', '123456')).rejects.toThrow(/12-character/);
    await expect(deriveStayAccessToken('1A', 'OOOO-OOOO-OOOO')).rejects.toThrow(/12-character/);
  });
});
