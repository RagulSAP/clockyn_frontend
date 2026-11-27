import { brand } from '../brand';

describe('brand', () => {
  it('names the product and the company that provides it', () => {
    expect(brand.name).toBe('Clockyn');
    expect(brand.company).toBe('AuroCloud Technologies');
    expect(brand.poweredBy).toBe('Powered by AuroCloud Technologies');
  });
});
