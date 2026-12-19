import { ClassConstructor } from 'class-transformer';
import { AppError } from '../errors';
import { toDto } from '../validate';
import { CreateAssembledPartDto, CreatePartDto, CreateRawPartDto } from './part.dto';
import { AssembledPart, Component, Part, PartType, RawPart } from './part.model';

/** Everything that differs per part type: the body that creates it and the class that models it. */
interface PartDefinition {
  createDto: ClassConstructor<CreatePartDto>;
  partClass: new (id: string, name: string, quantity: number, components: Component[]) => Part;
}

/**
 * The only place that maps a part type to its classes. `Record<PartType, ...>` makes a missing
 * entry a compile error, so a new type cannot be forgotten here.
 */
const partRegistry: Record<PartType, PartDefinition> = {
  [PartType.RAW]: { createDto: CreateRawPartDto, partClass: RawPart },
  [PartType.ASSEMBLED]: { createDto: CreateAssembledPartDto, partClass: AssembledPart },
};

/** Builds the `Part` subclass that matches `type`. */
export function createPart(
  id: string,
  name: string,
  type: PartType,
  quantity: number,
  components: Component[],
): Part {
  return new partRegistry[type].partClass(id, name, quantity, components);
}

/** Validates the body of `POST /api/part` against the DTO of its `type`. */
export async function toCreatePartDto(body: object): Promise<CreatePartDto> {
  const type = 'type' in body ? body.type : undefined;
  if (!isPartType(type)) {
    const allowed = Object.values(PartType).join(', ');
    throw new AppError(400, `type must be one of the following values: ${allowed}`);
  }
  return toDto(partRegistry[type].createDto, body);
}

function isPartType(value: unknown): value is PartType {
  return Object.values<unknown>(PartType).includes(value);
}
