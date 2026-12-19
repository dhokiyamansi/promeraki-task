import { NextFunction, Request, RequestHandler, Response } from 'express';
import { AppError } from '../src/errors';
import { AddStockDto, CreateRawPartDto, ListPartsQueryDto } from '../src/part/part.dto';
import { toCreatePartDto } from '../src/part/part.registry';
import { parseBody, toDto, validateBody } from '../src/validate';

/** Runs the middleware on a body; resolves with the validated body or rejects with the error. */
async function validated(middleware: RequestHandler, body: unknown): Promise<unknown> {
  const req = { body } as Request;
  const next: NextFunction = jest.fn();
  await middleware(req, {} as Response, next);
  expect(next).toHaveBeenCalled();
  return req.body;
}

const bolt = { id: 'bolt-1', quantity: 4 };

describe('create part body', () => {
  const createPartBody = parseBody(toCreatePartDto);

  it('accepts a raw part and trims its name', async () => {
    const dto = await validated(createPartBody, { name: '  Bolt ', type: 'RAW' });

    expect(dto).toBeInstanceOf(CreateRawPartDto);
    expect(dto).toEqual({ name: 'Bolt', type: 'RAW' });
  });

  it('accepts an assembled part with its constituents', async () => {
    const body = {
      name: 'Gearbox',
      type: 'ASSEMBLED',
      parts: [bolt, { id: 'shaft-1', quantity: 2 }],
    };

    await expect(validated(createPartBody, body)).resolves.toEqual(body);
  });

  it.each([
    ['ASSEMBLED without parts', { name: 'Gearbox', type: 'ASSEMBLED' }, 'parts must be an array'],
    [
      'ASSEMBLED with empty parts',
      { name: 'Gearbox', type: 'ASSEMBLED', parts: [] },
      'parts should not be empty',
    ],
    [
      'duplicate constituent',
      { name: 'G', type: 'ASSEMBLED', parts: [bolt, bolt] },
      'parts must not list the same id twice',
    ],
    ['empty name', { name: '   ', type: 'RAW' }, 'name should not be empty'],
    [
      'lower-case type',
      { name: 'Bolt', type: 'raw' },
      'type must be one of the following values: RAW, ASSEMBLED',
    ],
    [
      'bad constituent quantity',
      { name: 'G', type: 'ASSEMBLED', parts: [{ id: 'bolt-1', quantity: 0 }] },
      'parts.0: quantity must not be less than 1',
    ],
    [
      'RAW with parts',
      { name: 'Bolt', type: 'RAW', parts: [bolt] },
      'property parts should not exist',
    ],
    [
      'unknown field',
      { name: 'Bolt', type: 'RAW', quantity: 5 },
      'property quantity should not exist',
    ],
  ])('rejects %s', async (_case, body, message) => {
    const result = validated(createPartBody, body);

    await expect(result).rejects.toBeInstanceOf(AppError);
    await expect(result).rejects.toThrow(message);
  });
});

describe('AddStockDto', () => {
  it('accepts a positive integer', async () => {
    await expect(validated(validateBody(AddStockDto), { quantity: 4 })).resolves.toEqual({
      quantity: 4,
    });
  });

  it.each([0, -5, 2.5, '4', 1_000_001, undefined])('rejects quantity %p', async (quantity) => {
    await expect(validated(validateBody(AddStockDto), { quantity })).rejects.toBeInstanceOf(
      AppError,
    );
  });

  it('rejects a body that is not a JSON object', async () => {
    await expect(validated(validateBody(AddStockDto), [4])).rejects.toThrow(
      'Request body must be a JSON object',
    );
  });
});

describe('ListPartsQueryDto', () => {
  it('defaults to the first page of 50', async () => {
    await expect(toDto(ListPartsQueryDto, {})).resolves.toEqual({ limit: 50, offset: 0 });
  });

  it('converts query strings to numbers', async () => {
    await expect(toDto(ListPartsQueryDto, { limit: '10', offset: '20' })).resolves.toEqual({
      limit: 10,
      offset: 20,
    });
  });

  it.each([
    ['limit 0', { limit: '0' }, 'limit must not be less than 1'],
    ['limit over 100', { limit: '101' }, 'limit must not be greater than 100'],
    ['negative offset', { offset: '-1' }, 'offset must not be less than 0'],
    ['non-numeric limit', { limit: 'ten' }, 'limit must be an integer number'],
    ['unknown parameter', { page: '2' }, 'property page should not exist'],
  ])('rejects %s', async (_case, query, message) => {
    const result = toDto(ListPartsQueryDto, query);

    await expect(result).rejects.toBeInstanceOf(AppError);
    await expect(result).rejects.toThrow(message);
  });
});
