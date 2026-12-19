import { createPrismaClient } from '../src/db';
import { PartType } from '../src/part/part.model';
import { toCreatePartDto } from '../src/part/part.registry';
import { PrismaPartRepository } from '../src/part/part.repository';
import { PartService } from '../src/part/part.service';

/**
 * Resets the database to a small demo catalogue (`npm run seed`). Parts are created through
 * the same validation and service the API uses, so IDs and rules are exactly those of the real endpoints.
 *
 *   bolt-1        RAW                                   stock 100
 *   shaft-1       RAW                                   stock 10
 *   gear-1        ASSEMBLED  3 x bolt-1                 stock 0
 *   gearbox-1     ASSEMBLED  4 x bolt-1 + 2 x shaft-1   stock 0   (the spec example)
 *   drivetrain-1  ASSEMBLED  1 x gearbox-1 + 2 x gear-1 stock 0   (three levels of nesting)
 */
async function seed(): Promise<void> {
  const prisma = createPrismaClient();
  const service = new PartService(new PrismaPartRepository(prisma));
  const create = async (body: object) => service.create(await toCreatePartDto(body));

  // Recipe lines first: a part that is used in a recipe cannot be deleted.
  await prisma.$transaction([
    prisma.partComponent.deleteMany(),
    prisma.part.deleteMany(),
    prisma.partIdSequence.deleteMany(),
  ]);

  const bolt = await create({ name: 'Bolt', type: PartType.RAW });
  const shaft = await create({ name: 'Shaft', type: PartType.RAW });
  const gear = await create({
    name: 'Gear',
    type: PartType.ASSEMBLED,
    parts: [{ id: bolt.id, quantity: 3 }],
  });
  const gearbox = await create({
    name: 'Gearbox',
    type: PartType.ASSEMBLED,
    parts: [
      { id: bolt.id, quantity: 4 },
      { id: shaft.id, quantity: 2 },
    ],
  });
  await create({
    name: 'Drivetrain',
    type: PartType.ASSEMBLED,
    parts: [
      { id: gearbox.id, quantity: 1 },
      { id: gear.id, quantity: 2 },
    ],
  });

  await service.addStock(bolt.id, 100);
  await service.addStock(shaft.id, 10);

  const parts = await prisma.part.findMany({ orderBy: { createdAt: 'asc' } });
  console.table(parts.map(({ id, type, quantity }) => ({ id, type, quantity })));
  await prisma.$disconnect();
}

seed().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
