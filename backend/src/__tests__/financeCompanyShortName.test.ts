import { describe, it, expect } from 'vitest';
import { shortFinanceCompanyName } from '../utils/financeCompanyShortName.js';

describe('shortFinanceCompanyName', () => {
  it('shortens the finance companies in the master list', () => {
    expect(shortFinanceCompanyName('SARVODAYA DEVELOPMENT FINANCE PLC')).toBe('SDF');
    expect(shortFinanceCompanyName('LB Finance PLC')).toBe('LB');
    expect(shortFinanceCompanyName('HNB FINANCE PLC')).toBe('HNB');
    expect(shortFinanceCompanyName("People's Micro-commerce LTD (PML)")).toBe('PML');
    expect(shortFinanceCompanyName('COMMERCIAL CREDIT & FINANCE PLC')).toBe('CCF');
    expect(shortFinanceCompanyName('Ceylinco Insurance PLC')).toBe('CEY');
    expect(shortFinanceCompanyName('LOLC Finance')).toBe('LOLC');
  });

  it('handles the free text the proforma field accepts', () => {
    expect(shortFinanceCompanyName('Sarvodaya Finance')).toBe('SDF');
    expect(shortFinanceCompanyName('sarwodaya finance')).toBe('SDF');
    expect(shortFinanceCompanyName('  HNB  ')).toBe('HNB');
    expect(shortFinanceCompanyName('Peoples Micro Credit')).toBe('PML');
  });

  it('leaves an unknown financier untouched instead of guessing', () => {
    expect(shortFinanceCompanyName('Seylan Bank PLC')).toBe('Seylan Bank PLC');
    // Not every name containing "lb" is LB Finance.
    expect(shortFinanceCompanyName('Albion Finance')).toBe('Albion Finance');
  });

  it('returns an empty string for an empty partner', () => {
    expect(shortFinanceCompanyName('')).toBe('');
    expect(shortFinanceCompanyName('   ')).toBe('');
    expect(shortFinanceCompanyName(null)).toBe('');
    expect(shortFinanceCompanyName(undefined)).toBe('');
  });
});
