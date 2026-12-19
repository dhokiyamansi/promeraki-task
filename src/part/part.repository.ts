import { AppError } from '../errors';
import { Prisma, PrismaClient } from '../generated/prisma/client';
import { Component, Part, PartType, StockChange } from './part.model';
import { createPart } from './part.registry';

/** Storage for parts. PartService depends on this interface, not on Prisma. */
export interface PartRepository {
  findById(id: string): Promise<Part | null>;
  /** One page of parts in ID order, and the total number of parts. */
  list(limit: number, offset: number): Promise<PartPage>;
  /** The subset of `ids` that exist. */
  findExistingIds(ids: string[]): Promise<string[]>;
  /** Saves a new part with zero stock and a generated ID. */
  create(name: string, type: PartType, components: Component[]): Promise<Part>;
  /** Applies every change or none. Throws a 409 if any stock would go below zero. */
  applyStockChanges(changes: StockChange[]): Promise<void>;
}

export interface PartPage {
  parts: Part[];
  total: number;
}

type PartRow = Prisma.PartGetPayload<{ include: { components: true } }>;

export class PrismaPartRepository implements PartRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async findById(id: string): Promise<Part | null> {
    const row = await this.prisma.part.findUnique({ where: { id }, include: { components: true } });
    return row ? toPart(row) : null;
  }

  /** The page and the count are read in one transaction, so they agree with each other. */
  async list(limit: number, offset: number): Promise<PartPage> {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.part.findMany({
        include: { components: true },
        orderBy: { id: 'asc' },
        take: limit,
        skip: offset,
      }),
      this.prisma.part.count(),
    ]);
    return { parts: rows.map(toPart), total };
  }

  async findExistingIds(ids: string[]): Promise<string[]> {
    const rows = await this.prisma.part.findMany({
      where: { id: { in: ids } },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  /** The part and its recipe lines are inserted in one statement. */
  async create(name: string, type: PartType, components: Component[]): Promise<Part> {
    const row = await this.prisma.part.create({
      data: {
        id: await this.nextId(name),
        name,
        type,
        components: {
          create: components.map((c) => ({ componentId: c.id, quantity: c.quantity })),
        },
      },
      include: { components: true },
    });
    return toPart(row);
  }

  /**
   * One transaction with one conditional UPDATE per part:
   *   UPDATE parts SET quantity = quantity + amount WHERE id = ? AND quantity >= -amount
   * The stock check and the change happen in the same statement under the row lock, so two
   * parallel requests can never use the same stock. If an update matches no row, the thrown
   * error rolls back every change made so far.
   *
   * Rows are updated in part ID order, so transactions always lock rows in the same order
   * and cannot deadlock. It also means the error names the first short part in ID order.
   */
  async applyStockChanges(changes: StockChange[]): Promise<void> {
    const inIdOrder = [...changes].sort((a, b) => (a.partId < b.partId ? -1 : 1));

    await this.prisma.$transaction(async (tx) => {
      for (const { partId, amount } of inIdOrder) {
        const { count } = await tx.part.updateMany({
          where: { id: partId, quantity: { gte: -amount } },
          data: { quantity: { increment: amount } },
        });
        if (count === 0) throw new AppError(409, `Insufficient quantity - ${partId}`);
      }
    });
  }

  /**
   * `<slug>-<number>`: "Bolt" -> "bolt-1", then "bolt-2". The counter is one atomic upsert
   * (INSERT ... ON CONFLICT DO UPDATE), so parallel creates never get the same number.
   */
  private async nextId(name: string): Promise<string> {
    const prefix = slugify(name);
    const sequence = await this.prisma.partIdSequence.upsert({
      where: { prefix },
      create: { prefix, lastValue: 1 },
      update: { lastValue: { increment: 1 } },
    });
    return `${prefix}-${sequence.lastValue}`;
  }
}

/** "M8 Bolt (Steel)" -> "m8-bolt-steel"; "Écrou" -> "ecrou"; "part" if nothing is left. */
export function slugify(name: string): string {
  const slug = name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // drop accent marks
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'part';
}

function toPart(row: PartRow): Part {
  const components = row.components.map((c) => ({ id: c.componentId, quantity: c.quantity }));
  return createPart(row.id, row.name, PartType[row.type], row.quantity, components);
}
