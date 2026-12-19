import { AssembledPart, PartType, RawPart } from '../src/part/part.model';
import { createPart } from '../src/part/part.registry';
import { slugify } from '../src/part/part.repository';

describe('Part.stockChanges', () => {
  it('raw part: only adds to its own stock', () => {
    const bolt = new RawPart('bolt-1', 'Bolt', 0);

    expect(bolt.stockChanges(1000)).toEqual([{ partId: 'bolt-1', amount: 1000 }]);
  });

  it('assembled part: consumes each direct component per unit, then adds itself', () => {
    const gearbox = new AssembledPart('gearbox-1', 'Gearbox', 0, [
      { id: 'bolt-1', quantity: 4 },
      { id: 'shaft-1', quantity: 2 },
    ]);

    expect(gearbox.stockChanges(3)).toEqual([
      { partId: 'bolt-1', amount: -12 },
      { partId: 'shaft-1', amount: -6 },
      { partId: 'gearbox-1', amount: 3 },
    ]);
  });

  it('nested assembly: consumes the sub-assembly itself, not its raw parts', () => {
    // gear-1 is itself assembled from bolts.
    const gearbox = new AssembledPart('gearbox-1', 'Gearbox', 0, [{ id: 'gear-1', quantity: 2 }]);

    expect(gearbox.stockChanges(1)).toEqual([
      { partId: 'gear-1', amount: -2 },
      { partId: 'gearbox-1', amount: 1 },
    ]);
  });
});

describe('createPart', () => {
  it('builds the class that matches the type', () => {
    expect(createPart('bolt-1', 'Bolt', PartType.RAW, 5, [])).toBeInstanceOf(RawPart);
    expect(createPart('gear-1', 'Gear', PartType.ASSEMBLED, 0, [])).toBeInstanceOf(AssembledPart);
  });
});

describe('Part.toJSON', () => {
  it('has parts only for assembled parts', () => {
    const bolt = new RawPart('bolt-1', 'Bolt', 5);
    const gear = new AssembledPart('gear-1', 'Gear', 0, [{ id: 'bolt-1', quantity: 3 }]);

    expect(bolt.toJSON()).toEqual({ id: 'bolt-1', name: 'Bolt', type: 'RAW' });
    expect(gear.toJSON()).toEqual({
      id: 'gear-1',
      name: 'Gear',
      type: 'ASSEMBLED',
      parts: [{ id: 'bolt-1', quantity: 3 }],
    });
  });
});

describe('slugify (ID prefix)', () => {
  it.each([
    ['Bolt', 'bolt'],
    ['Gear Box', 'gear-box'],
    ['M8 Bolt (Steel)', 'm8-bolt-steel'],
    ['  Écrou  ', 'ecrou'],
    ['###', 'part'],
  ])('%p -> %p', (name, prefix) => {
    expect(slugify(name)).toBe(prefix);
  });
});
