import { describe, expect, it } from 'vitest';
import { isLimitedSku, isLowStock, isWarbondSku, mapListing, markListed, matchShip, paintKey, priceLabel, shipKey, usd, type CatalogShip } from '@/lib/store';

const ship = (id: number, name: string): CatalogShip => ({ id, name, manufacturer: '', focus: '', msrp: 1000, flyable: '', link: '', thumb: null, standalone: [], ccu: [] });

describe('store helpers', () => {
  it('shipKey drops edition words and punctuation, same result when memoized', () => {
    expect(shipKey('Cutlass Black - Warbond Edition LTI')).toBe('cutlass black');
    expect(shipKey('F7C-M Super Hornet Mk II')).toBe('f7c m super hornet mk ii');
    expect(shipKey('Cutlass Black - Warbond Edition LTI')).toBe('cutlass black');
  });

  it('SKU kinds', () => {
    expect(isWarbondSku({ title: 'Warbond Edition' })).toBe(true);
    expect(isWarbondSku({ title: 'Standard Edition' })).toBe(false);
    expect(isLimitedSku({ title: 'Limited Edition' })).toBe(true);
    expect(isLimitedSku({ title: 'Standard Edition' })).toBe(false);
  });

  it('usd and priceLabel', () => {
    expect(usd(4500)).toBe('$45');
    expect(usd(4550)).toBe('$45.50');
    expect(usd(123456700)).toBe('$1,234,567');
    expect(priceLabel(4000, 5000)).toBe('$40 (was $50)');
    expect(priceLabel(5000, 5000)).toBe('$50');
  });

  it('mapListing keeps the Limited Time ribbon as `limited`, absent otherwise', () => {
    const raw = { id: '7', name: 'Cutlass - Dusk Paint', url: '/x', price: { amount: 500, discounted: null }, stock: { available: true } };
    expect(mapListing({ ...raw, tags: [{ name: 'Limited Time' }] }).limited).toBe(true);
    expect('limited' in mapListing({ ...raw, tags: [{ name: 'New' }] })).toBe(false);
    expect('limited' in mapListing(raw)).toBe(false);
  });
  it('isLowStock', () => {
    expect(isLowStock({ available: true, stockLevel: 'low' })).toBe(true);
    expect(isLowStock({ available: true, stockLevel: 'high' })).toBe(false);
    expect(isLowStock({ available: true })).toBe(false);
    expect(isLowStock({ available: false, stockLevel: 'low' })).toBe(false);
  });

  it('paintKey: same key for hangar / store spellings, memo returns the same value', () => {
    const titles = ['Drake Dragonfly - Coalfire Paint', 'Dragonfly - Coalfire Paint', "Cutlass: Mercy's Livery", 'Cutlass — Mercys Skin'];
    const first = titles.map(paintKey);
    expect(first[0]).toBe('dragonfly coalfire');
    expect(first[1]).toBe(first[0]);
    expect(first[2]).toBe('cutlass mercys');
    expect(first[3]).toBe(first[2]);
    expect(titles.map(paintKey)).toEqual(first);
    // past the memo bound it still answers correctly
    for (let i = 0; i < 5100; i++) paintKey(`Hull ${i} - Paint`);
    expect(paintKey('Dragonfly - Coalfire Paint')).toBe('dragonfly coalfire');
    // RSI writes the Hornet's model in front on the store, not in the hangar
    expect(paintKey('F7 Hornet Mk II - Tigerveil Paint')).toBe(paintKey('Hornet Mk II - Tigerveil Paint'));
    expect(paintKey('F7A Hornet Mk II - Simoom Paint')).toBe('hornet mk ii simoom');
    expect(paintKey('F7C-M Super Hornet Mk II - Ironscale Paint')).toBe('f7c m super hornet mk ii ironscale');
  });

  it('matchShip vocab fallback (memoized per catalog) drops words no catalog name uses', () => {
    const cat = [ship(1, 'C2 Hercules'), ship(2, 'M2 Hercules'), ship(3, 'L-21 Wolf'), ship(4, 'L-22 Alpha Wolf')];
    expect(matchShip('Hercules Starlifter C2', cat)?.id).toBe(1);
    expect(matchShip('Hercules Starlifter M2', cat)?.id).toBe(2);
    expect(matchShip('Wolf', cat)?.id).toBe(3);
    // a new catalog array gets its own vocabulary
    const other = [ship(9, 'Starlifter C2')];
    expect(matchShip('Hercules Starlifter C2', other)?.id).toBe(9);
    expect(matchShip('Zeus', cat)).toBeNull();
  });
});

describe('markListed', () => {
  const sk = (id: number, price: number, title = 'Standard Edition') => ({ id, title, price, available: true, stock: null });
  const hull = (id: number, name: string, ...skus: ReturnType<typeof sk>[]): CatalogShip => ({ id, name, manufacturer: '', focus: '', msrp: 0, flyable: '', link: '', thumb: null, standalone: skus, ccu: [] });
  const li = (name: string, price: number, available = true) => ({ name, price, discounted: price, available });
  it('a hull the store does not list: its standalone SKUs are off sale (RSI calls them available anyway)', () => {
    const [razor, gladius] = markListed([hull(1, 'Razor', sk(11, 14500), sk(12, 13500, 'Warbond Edition')), hull(2, 'Gladius', sk(21, 9000))], [li('Gladius', 9000)]);
    expect(razor!.standalone.map((k) => k.available)).toEqual([false, false]);
    expect(gladius!.standalone[0]!.available).toBe(true);
  });
  it('listed hull: only SKUs at a listed price; a sold-out listing does not count', () => {
    const [a] = markListed([hull(1, 'Gladius', sk(11, 9000), sk(12, 8000, 'Warbond Edition'))], [li('Gladius', 9000), li('Gladius - Warbond', 8000, false)]);
    expect(a!.standalone.map((k) => k.available)).toEqual([true, false]);
  });
  it('listed hull whose prices all differ (price moved): trust the catalog', () => {
    const [a] = markListed([hull(1, 'Gladius', sk(11, 9000))], [li('Gladius', 9500)]);
    expect(a!.standalone[0]!.available).toBe(true);
  });
});
