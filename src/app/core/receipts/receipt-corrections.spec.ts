import {
  correctMerchantName,
  readMerchantAliases,
  rememberMerchantName,
} from './receipt-corrections';

describe('receipt corrections', () => {
  const owner = 'test-owner-corrections';
  beforeEach(() => localStorage.removeItem(`madarflow.receipt-merchant-alias.v1.${owner}`));

  it('learns a corrected shop name and applies it to the same misreading', () => {
    rememberMerchantName(owner, 'KAC SENSG', 'KFC');
    const aliases = readMerchantAliases(owner);
    expect(correctMerchantName(aliases, 'KAC SENSG')).toBe('KFC');
    expect(correctMerchantName(aliases, 'kac sensg ')).toBe('KFC');
  });

  it('applies it to a close misreading but not to a different shop', () => {
    rememberMerchantName(owner, 'KAC SENSG', 'KFC');
    const aliases = readMerchantAliases(owner);
    expect(correctMerchantName(aliases, 'KAC SENSC')).toBe('KFC');
    expect(correctMerchantName(aliases, 'EL DEMSHKY')).toBe('EL DEMSHKY');
  });

  it('learns nothing when the name was not changed or is empty', () => {
    rememberMerchantName(owner, 'GHALLAB', 'Ghallab');
    rememberMerchantName(owner, 'GHALLAB', ' ');
    rememberMerchantName(owner, undefined, 'KFC');
    expect(readMerchantAliases(owner)).toEqual({});
  });
});
