import { ClassConstructor } from 'class-transformer';
import { AppError } from '../errors';
import { toDto } from '../validate';
import { CreateAssembledPartDto, CreatePartDto, CreateRawPartDto } from './part.dto';
import { PartType } from './part.model';

/** Everything that differs per part type: the body that creates it. */
interface PartDefinition {
  createDto: ClassConstructor<CreatePartDto>;
}

/**
 * Maps each part type to its create DTO. `Record<PartType, ...>` makes a missing entry a
 * compile error, so a new type cannot be forgotten here.
 */
const partRegistry: Record<PartType, PartDefinition> = {
  [PartType.RAW]: { createDto: CreateRawPartDto },
  [PartType.ASSEMBLED]: { createDto: CreateAssembledPartDto },
};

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
