import { AppError } from '../src/errors';
import { Component, Part, PartType, StockChange } from '../src/part/part.model';
import { createPart } from '../src/part/part.registry';
import { PartPage, PartRepository, slugify } from '../src/part/part.repository';

/**
 * PartRepository kept in memory. Like the real one, applyStockChanges is all-or-nothing and
 * works in part ID order: it changes a copy of the stock and only keeps it if every change fits.
 */
export class InMemoryPartRepository implements PartRepository {
  private readonly parts = new Map<string, Part>();
  private readonly idNumbers = new Map<string, number>();
  private stock = new Map<string, number>();

  async findById(id: string): Promise<Part | null> {
    const part = this.parts.get(id);
    if (!part) return null;
    return createPart(part.id, part.name, part.type, this.stockOf(id), [...part.components]);
  }

  async list(limit: number, offset: number): Promise<PartPage> {
    const ids = [...this.parts.keys()].sort().slice(offset, offset + limit);
    const parts = await Promise.all(ids.map((id) => this.findById(id)));
    return { parts: parts.filter((part) => part !== null), total: this.parts.size };
  }

  async findExistingIds(ids: string[]): Promise<string[]> {
    return ids.filter((id) => this.parts.has(id));
  }

  async create(name: string, type: PartType, components: Component[]): Promise<Part> {
    const prefix = slugify(name);
    const number = (this.idNumbers.get(prefix) ?? 0) + 1;
    this.idNumbers.set(prefix, number);

    const part = createPart(`${prefix}-${number}`, name, type, 0, components);
    this.parts.set(part.id, part);
    return part;
  }

  async applyStockChanges(changes: StockChange[]): Promise<void> {
    const draft = new Map(this.stock);
    const inIdOrder = [...changes].sort((a, b) => (a.partId < b.partId ? -1 : 1));
    for (const { partId, amount } of inIdOrder) {
      const next = (draft.get(partId) ?? 0) + amount;
      if (next < 0) throw new AppError(409, `Insufficient quantity - ${partId}`);
      draft.set(partId, next);
    }
    this.stock = draft;
  }

  // Test helpers
  setStock(id: string, quantity: number): void {
    this.stock.set(id, quantity);
  }

  stockOf(id: string): number {
    return this.stock.get(id) ?? 0;
  }
}
