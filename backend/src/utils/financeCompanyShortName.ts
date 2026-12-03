/**
 * Short forms for the leasing partners in the sales export.
 *
 * The export lands in the owner's accounting sheet, where the partner column
 * has to stay narrow: "SARVODAYA DEVELOPMENT FINANCE PLC" does not fit and
 * pushes the rest of the sheet sideways. These are the codes the owner uses.
 *
 * A bill stores the partner as free text (the proforma form is an AutoComplete,
 * so "SARVODAYA DEVELOPMENT FINANCE PLC", "Sarvodaya Finance" and even a typo
 * all reach the database), which is why matching is by a distinctive fragment
 * rather than by the exact name. A name that matches nothing is exported
 * unchanged: guessing an abbreviation for an unknown financier would be worse
 * than a wide column.
 *
 * To add a partner, add one entry. Keep `matches` specific enough that it
 * cannot catch another company ("lb finance", not "lb").
 */
type PartnerCode = {
  code: string;
  matches: string[];
};

const PARTNER_CODES: PartnerCode[] = [
  { code: 'SDF', matches: ['sarvodaya', 'sarwodaya'] },
  { code: 'LB', matches: ['lb finance'] },
  { code: 'HNB', matches: ['hnb'] },
  { code: 'LOLC', matches: ['lolc'] },
  { code: 'PML', matches: ["people's micro", 'peoples micro', 'pml'] },
  { code: 'CCF', matches: ['commercial credit'] },
  { code: 'CEY', matches: ['ceylinco'] },
];

const normalise = (value: string): string => value.toLowerCase().replace(/\s+/g, ' ').trim();

/** "SARVODAYA DEVELOPMENT FINANCE PLC" to "SDF"; unknown names pass through. */
export const shortFinanceCompanyName = (name?: string | null): string => {
  const raw = (name ?? '').trim();
  if (raw === '') return '';
  const needle = normalise(raw);
  const match = PARTNER_CODES.find((entry) =>
    entry.matches.some((fragment) => needle.includes(fragment))
  );
  return match ? match.code : raw;
};
