import { AppError } from '../src/errors';
import { PartType } from '../src/part/part.model';
import { PartService } from '../src/part/part.service';
import { InMemoryPartRepository } from './in-memory-part.repository';

let repository: InMemoryPartRepository;
let service: PartService;

/** Catalogue from the spec: gearbox-1 = 2 x shaft-1 + 4 x bolt-1, all with zero stock. */
beforeEach(async () => {
  repository = new InMemoryPartRepository();
  service = new PartService(repository);
  await service.create({ name: 'Bolt', type: PartType.RAW });
  await service.create({ name: 'Shaft', type: PartType.RAW });
  await service.create({
    name: 'Gearbox',
    type: PartType.ASSEMBLED,
    // Listed "out of order" on purpose: the ID-order tests below rely on it.
    parts: [
      { id: 'shaft-1', quantity: 2 },
      { id: 'bolt-1', quantity: 4 },
    ],
  });
});

describe('PartService.create', () => {
  const createKit = (parts: { id: string; quantity: number }[]) =>
    service.create({ name: 'Kit', type: PartType.ASSEMBLED, parts });

  it('creates an assembled part with zero stock from existing constituents', async () => {
    const kit = await createKit([{ id: 'bolt-1', quantity: 4 }]);

    expect(kit.id).toBe('kit-1');
    await expect(repository.findById('kit-1')).resolves.toMatchObject({
      quantity: 0,
      components: [{ id: 'bolt-1', quantity: 4 }],
    });
  });

  it('rejects unknown constituents and does not use up an ID', async () => {
    await expect(
      createKit([
        { id: 'bolt-1', quantity: 4 },
        { id: 'shaft-9', quantity: 2 },
      ]),
    ).rejects.toThrow(new AppError(400, 'Unknown constituent part - shaft-9'));

    await expect(createKit([{ id: 'bolt-1', quantity: 4 }])).resolves.toMatchObject({
      id: 'kit-1',
    });
  });

  it('rejects parts on a raw part', async () => {
    await expect(
      service.create({ name: 'Nut', type: PartType.RAW, parts: [{ id: 'bolt-1', quantity: 1 }] }),
    ).rejects.toThrow('parts is only allowed for ASSEMBLED parts');
  });
});

describe('PartService.addStock', () => {
  const stock = () => ({
    bolt: repository.stockOf('bolt-1'),
    shaft: repository.stockOf('shaft-1'),
    gearbox: repository.stockOf('gearbox-1'),
  });

  it('adds a raw part to its own stock', async () => {
    await service.addStock('bolt-1', 1000);

    expect(stock()).toEqual({ bolt: 1000, shaft: 0, gearbox: 0 });
  });

  it('adds an assembled part and deducts its constituents', async () => {
    repository.setStock('bolt-1', 100);
    repository.setStock('shaft-1', 10);

    await service.addStock('gearbox-1', 3);

    expect(stock()).toEqual({ bolt: 88, shaft: 4, gearbox: 3 });
  });

  it('fails without changing anything when one constituent is short', async () => {
    repository.setStock('bolt-1', 100);
    repository.setStock('shaft-1', 1);

    await expect(service.addStock('gearbox-1', 1)).rejects.toThrow(
      'Insufficient quantity - shaft-1',
    );
    expect(stock()).toEqual({ bolt: 100, shaft: 1, gearbox: 0 });
  });

  it('names the first short constituent in ID order', async () => {
    // Both are short; bolt-1 comes first in ID order although the recipe lists shaft-1 first.
    await expect(service.addStock('gearbox-1', 1)).rejects.toThrow(
      'Insufficient quantity - bolt-1',
    );
  });

  it('does not build a missing sub-assembly from its raw parts', async () => {
    await service.create({
      name: 'Gear',
      type: PartType.ASSEMBLED,
      parts: [{ id: 'bolt-1', quantity: 3 }],
    });
    await service.create({
      name: 'Big gearbox',
      type: PartType.ASSEMBLED,
      parts: [
        { id: 'bolt-1', quantity: 4 },
        { id: 'gear-1', quantity: 2 },
      ],
    });
    repository.setStock('bolt-1', 100);

    await expect(service.addStock('big-gearbox-1', 1)).rejects.toThrow(
      'Insufficient quantity - gear-1',
    );
    expect(repository.stockOf('bolt-1')).toBe(100);

    // Build each level explicitly: 2 gears (6 bolts), then the gearbox (4 bolts + 2 gears).
    await service.addStock('gear-1', 2);
    await service.addStock('big-gearbox-1', 1);
    expect(repository.stockOf('bolt-1')).toBe(90);
    expect(repository.stockOf('gear-1')).toBe(0);
    expect(repository.stockOf('big-gearbox-1')).toBe(1);
  });

  it('rejects an unknown part', async () => {
    await expect(service.addStock('nope-1', 1)).rejects.toThrow(
      new AppError(404, 'Part not found - nope-1'),
    );
  });
});

describe('PartService.list', () => {
  it('returns parts in ID order with their stock and the total', async () => {
    repository.setStock('bolt-1', 7);

    const { parts, total } = await service.list(50, 0);

    expect(total).toBe(3);
    expect(parts.map((part) => part.id)).toEqual(['bolt-1', 'gearbox-1', 'shaft-1']);
    expect(parts[0].quantity).toBe(7);
  });

  it('returns one page at a time', async () => {
    const { parts, total } = await service.list(2, 1);

    expect(total).toBe(3);
    expect(parts.map((part) => part.id)).toEqual(['gearbox-1', 'shaft-1']);
  });

  it('returns an empty page past the end', async () => {
    await expect(service.list(50, 10)).resolves.toEqual({ parts: [], total: 3 });
  });
});
