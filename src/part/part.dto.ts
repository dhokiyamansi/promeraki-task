import 'reflect-metadata'; // class-transformer's @Type reads decorator metadata
import { Transform, Type } from 'class-transformer';
import {
  ArrayNotEmpty,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Component, PartType } from './part.model';

// Upper bounds keep the largest single stock change (1,000,000 x 1,000) inside a 32-bit integer.
const MAX_ADD_QUANTITY = 1_000_000;
const MAX_COMPONENT_QUANTITY = 1_000;

/** One entry of `parts`: `{ "id": "bolt-1", "quantity": 4 }`. */
export class ComponentDto {
  @IsString()
  @IsNotEmpty()
  id!: string;

  @IsInt()
  @Min(1)
  @Max(MAX_COMPONENT_QUANTITY)
  quantity!: number;
}

/**
 * Fields every `POST /api/part` body has. Each part type has its own subclass, which declares
 * exactly the fields that type needs; any other field is rejected as unknown.
 */
export abstract class CreatePartDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  name!: string;

  @IsEnum(PartType)
  type!: PartType;

  /** The recipe of the new part; empty if it is not built from other parts. */
  abstract toComponents(): Component[];
}

/** Body that creates a RAW part. It has no `parts`. */
export class CreateRawPartDto extends CreatePartDto {
  toComponents(): Component[] {
    return [];
  }
}

/** Body that creates an ASSEMBLED part. `parts` is required. */
export class CreateAssembledPartDto extends CreatePartDto {
  @IsArray()
  @ArrayNotEmpty()
  @ArrayUnique((component: ComponentDto) => component?.id, {
    message: 'parts must not list the same id twice',
  })
  @ValidateNested({ each: true })
  @Type(() => ComponentDto)
  parts!: ComponentDto[];

  toComponents(): Component[] {
    return this.parts;
  }
}

/** Body of `POST /api/part/:partId`. */
export class AddStockDto {
  @IsInt()
  @Min(1)
  @Max(MAX_ADD_QUANTITY)
  quantity!: number;
}

export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 100;

/** Query of `GET /api/part`: `?limit=50&offset=0`. Query values arrive as strings. */
export class ListPartsQueryDto {
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_SIZE)
  limit: number = DEFAULT_PAGE_SIZE;

  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset: number = 0;
}
