import { describe, expect, it } from 'vitest';
import { apartmentPortalUrl, exchangeStayAccessCode, formatStayAccessCode, normalizeApartmentUnit } from '../lib/apartmentAccess';

describe('Permanent apartment QR links', () => {
  it('keeps the printed URL stable and free of stay information', () => {
    expect(apartmentPortalUrl('1a', 'https://guest-erp.vercel.app/')).toBe('https://guest-erp.vercel.app/portal?unit=1A');
    expect(apartmentPortalUrl('8B', 'https://guest-erp.vercel.app')).toBe('https://guest-erp.vercel.app/portal?unit=8B');
    expect(normalizeApartmentUnit('1A&token=secret')).toBeNull();
  });
  it('preserves leading zeros and never derives a token from a PIN', async () => {
    expect(formatStayAccessCode(' 0123 ')).toBe('0123');
    await expect(exchangeStayAccessCode('1A', '0123')).rejects.toThrow(/Invalid or expired/);
  });
  it('rejects letters and codes that are not exactly four digits', async () => {
    await expect(exchangeStayAccessCode('1A','123456')).rejects.toThrow(/four-digit/);
    await expect(exchangeStayAccessCode('1A','ABCD')).rejects.toThrow(/four-digit/);
  });
});
