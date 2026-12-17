export enum PartType {
  RAW = 'RAW',
  ASSEMBLED = 'ASSEMBLED',
}

/** One recipe line: `quantity` units of part `id` are needed to build one unit of the assembly. */
export interface Component {
  id: string;
  quantity: number;
}

/** A change to one part's stock: a positive amount adds stock, a negative one consumes it. */
export interface StockChange {
  partId: string;
  amount: number;
}

/**
 * Base class of every part. Each subclass decides what adding stock changes (polymorphism),
 * so the service never checks the part type.
 */
export abstract class Part {
  abstract readonly type: PartType;
  abstract readonly components: readonly Component[];

  constructor(
    readonly id: string,
    readonly name: string,
    readonly quantity: number,
  ) {}

  /** The stock changes needed to add `units` of this part to inventory. */
  abstract stockChanges(units: number): StockChange[];

  /** Builds the subclass that matches `type`. */
  static create(
    id: string,
    name: string,
    type: PartType,
    quantity: number,
    components: Component[],
  ): Part {
    return type === PartType.RAW
      ? new RawPart(id, name, quantity)
      : new AssembledPart(id, name, quantity, components);
  }

  /** The JSON shape of a part, as in the spec. `parts` only appears for assembled parts. */
  toJSON() {
    const parts = this.type === PartType.ASSEMBLED ? { parts: this.components } : {};
    return { id: this.id, name: this.name, type: this.type, ...parts };
  }
}

/** Bought from a supplier. Adding it only increases its own stock. */
export class RawPart extends Part {
  readonly type = PartType.RAW;
  readonly components: Component[] = [];

  stockChanges(units: number): StockChange[] {
    return [{ partId: this.id, amount: units }];
  }
}

/**
 * Built from other parts (raw or assembled). Adding it consumes its direct components and
 * increases its own stock. Missing sub-assemblies are never built automatically.
 */
export class AssembledPart extends Part {
  readonly type = PartType.ASSEMBLED;

  constructor(
    id: string,
    name: string,
    quantity: number,
    readonly components: Component[],
  ) {
    super(id, name, quantity);
  }

  stockChanges(units: number): StockChange[] {
    const consumed = this.components.map((component) => ({
      partId: component.id,
      amount: -component.quantity * units,
    }));
    return [...consumed, { partId: this.id, amount: units }];
  }
}
