// Inklistring av låsschema i telefonen: rätt tolkning, och rader som kan innehålla koder används aldrig.
import { describe, it, expect } from 'vitest';
import { parseSchema } from '../../web/src/schemaparse.js';

describe('Klistra in låsschema', () => {
  it('läser en tabell med X från Excel', () => {
    const p = parseSchema('Nyckel\tNamn\tE1\tTV\nPlats\t\tEntré\tTvättstuga\nH\tPortnyckel\tX\t\nT\tTvättstuga\t\tx\n');
    expect(p.doors).toEqual([{ designation: 'E1', location: 'Entré' }, { designation: 'TV', location: 'Tvättstuga' }]);
    expect(p.keys).toEqual([{ designation: 'H', name: 'Portnyckel', doors: ['E1'] }, { designation: 'T', name: 'Tvättstuga', doors: ['TV'] }]);
  });
  it('läser listor under rubriker', () => {
    const p = parseSchema('Dörrar\nE1; Entré\nNycklar\nH; Portnyckel; E1');
    expect(p.doors).toEqual([{ designation: 'E1', location: 'Entré' }]);
    expect(p.keys).toEqual([{ designation: 'H', name: 'Portnyckel', doors: ['E1'] }]);
  });
  it('rader med fem siffror i rad eller fler används inte och visas inte igen', () => {
    const p = parseSchema('Nyckel\tNamn\tE1\tTV\nH\tPortnyckel\tX\t\nK\tKod 48291\tX\t\nM\tMed 4-8-2-9-1\tX\t');
    expect(p.keys.map(k => k.designation)).toEqual(['H']);
    expect(p.skipped).toEqual([{ line: 3, why: 'kan innehålla en kod' }, { line: 4, why: 'kan innehålla en kod' }]);
    expect(JSON.stringify(p)).not.toMatch(/4829|4-8-2/);
  });
  it('för långa märkningar hoppas över', () => {
    expect(parseSchema('Dörrar\nVÄLDIGTLÅNG; Entré').skipped[0].why).toMatch(/8 tecken/);
  });
});
