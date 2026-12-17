# Plan & Decisions

How the task was approached, what was decided where the spec left room, and why. See [README.md](README.md) for setup, the API and examples.

- [The problem](#the-problem)
- [Goals](#goals)
- [Plan](#plan)
- [Data model](#data-model)
- [Request flows](#request-flows)
- [Decisions](#decisions)
- [Alternatives considered](#alternatives-considered)
- [Testing strategy](#testing-strategy)
- [Known limits](#known-limits)
- [Possible next steps](#possible-next-steps)

## The problem

An inventory holds two kinds of parts:

- **Raw parts** are bought from suppliers (a bolt, a shaft). Adding stock simply increases their quantity.
- **Assembled parts** are built from other parts (a gearbox needs 4 bolts and 2 shafts). Adding stock means the parts were used to build them, so the constituents must be deducted at the same time.

The API has two required endpoints:

1. `POST /api/part` creates a part (raw, or assembled with a recipe).
2. `POST /api/part/:partId` adds a quantity to stock. For an assembled part this must be **all or nothing**: if any constituent is short, nothing changes.

Assembled parts can be built from other assembled parts (a drivetrain from a gearbox and gears), so recipes nest.

## Goals

In order of importance:

1. **Correct stock, always.** No partial deductions, no negative stock, and no two parallel requests using the same units.
2. **Clear, predictable API.** One error shape, a status code per kind of failure, and strict input validation.
3. **Readable, layered code.** Each layer has one job, and the domain rules live in one place.
4. **Proven by tests**, including the concurrency and rollback guarantees against a real database.
5. **Small.** No abstraction that does not carry its weight.

## Plan

1. **Model the data** in PostgreSQL: parts, recipe lines and ID counters, with CHECK constraints as a last safety net.
2. **Layer the code:** validation (DTOs) → controller (HTTP only) → service (use cases) → repository (Postgres behind an interface).
3. **Put behaviour in the domain:** `RawPart` and `AssembledPart` each plan their own stock changes, so the service never checks the part type.
4. **Make add-to-inventory atomic:** one transaction of conditional updates, applied in part ID order.
5. **Test each layer:** unit tests for domain, validation and service (with an in-memory repository), then integration tests against Postgres for concurrency and rollback.
6. **Document** the setup, the API, the open points and the reasoning (README, `api.http`, this file).

## Data model

| Table               | Columns                                           | Rules                                                                         |
| ------------------- | ------------------------------------------------- | ----------------------------------------------------------------------------- |
| `parts`             | `id` (PK), `name`, `type`, `quantity`, timestamps | `quantity` defaults to 0, `CHECK (quantity >= 0)`                             |
| `part_components`   | `assembly_id`, `component_id`, `quantity`         | PK on both IDs, `CHECK (quantity > 0)`, `CHECK (assembly_id <> component_id)` |
| `part_id_sequences` | `prefix` (PK), `last_value`                       | One row per slug, the last number handed out                                  |

- A recipe line reads "one unit of the assembly needs `quantity` x component".
- Deleting an assembly would remove its recipe lines (cascade); a part used in a recipe cannot be deleted (restrict). There is no delete endpoint, but the database keeps this safe.
- An index on `component_id` keeps "where is this part used?" lookups fast.

## Request flows

### Create a part

1. `validateBody(CreatePartDto)` checks the body shape and returns 400 on any problem.
2. `PartService.create` rejects `parts` on a RAW part, then checks that **all** constituents exist in one query. Unknown ones return 400 and no ID is used up.
3. The repository takes the next ID with one atomic upsert on `part_id_sequences`, then inserts the part and its recipe lines in one statement.
4. The response is `part.toJSON()`, the shape from the spec.

### Add to inventory

1. `validateBody(AddStockDto)` checks the quantity.
2. `PartService.addStock` loads the part and its recipe (404 if missing).
3. `part.stockChanges(n)` plans the changes: a raw part gives `[+n self]`; an assembled part gives `[-need x n for each direct component, +n self]`.
4. The repository applies them in one transaction, sorted by part ID. Each change is one statement:

   ```sql
   UPDATE parts SET quantity = quantity + :amount WHERE id = :id AND quantity >= -:amount
   ```

   If a statement changes no row, the stock is short: a 409 is thrown and the whole transaction rolls back.

**Why this is safe under concurrency.** The stock check and the change are one statement under the row lock. In PostgreSQL (Read Committed), a second transaction waiting on the same row re-checks the `WHERE` clause against the committed value, so parallel requests cannot both use the same units. Because every transaction locks rows in the same (ID) order, two requests cannot deadlock. `CHECK (quantity >= 0)` catches anything that slips through.

Reading the part before the transaction is safe because recipes never change and parts are never deleted; only stock changes, and stock is checked inside the transaction.

## Decisions

Points the spec left open, and how each was settled.

| Topic                    | Decision                                                                                                                                                                          | Reason                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Body rules               | `name` required (max 100 chars); `type` is `RAW` or `ASSEMBLED`; `parts` required and non-empty for ASSEMBLED, not allowed for RAW; no duplicate constituents; no unknown fields. | Reject bad input early with a clear message.                                     |
| Quantities               | Positive integers: at most 1,000,000 per add and 1,000 per recipe line.                                                                                                           | The largest single change (1,000,000 x 1,000) still fits the 32-bit column.      |
| Status codes             | 201 created, 200 success, 400 invalid body or unknown constituent, 404 unknown part in the URL, 409 not enough stock.                                                             | Each failure kind is distinguishable by the client.                              |
| Several parts short      | The error names the first one in ID order.                                                                                                                                        | Follows from the lock order; deterministic and testable.                         |
| Sub-assemblies           | Not built automatically. Adding an assembly deducts only its **direct** constituents.                                                                                             | See below.                                                                       |
| Circular dependencies    | Impossible by design.                                                                                                                                                             | See below.                                                                       |
| Extra endpoint           | `GET /api/part/:partId`.                                                                                                                                                          | Lets a reviewer check stock without opening the database.                        |

### Why sub-assemblies are not built automatically

- **Meaning:** "add N gearboxes" records that N gearboxes were assembled from their inputs. Building missing sub-assemblies is production planning, a different business action; hiding it inside "add stock" would make one request unpredictable and hard to audit.
- **Spec:** "deduct the required quantities of constituent parts" refers to the direct constituents.
- **Cost:** a direct-only add touches k rows for k constituents, whatever the nesting depth. A recursive build would touch and lock the whole sub-tree.

Nesting still works to any depth: each level is built by its own request (bolts → gears → drivetrain).

### Why circular dependencies cannot happen

A recipe can only point to parts that **already exist**, IDs are **generated by the server**, and recipes are **never edited**. So every recipe line points to an older part, and following recipe lines can never loop back. `assertPartsExist` enforces this on every create, and a database CHECK rejects A → A. An "edit recipe" endpoint would need a real cycle check (a graph search).

## Alternatives considered

| Option                                    | Why not chosen                                                                               |
| ----------------------------------------- | -------------------------------------------------------------------------------------------- |
| Read stock, check in code, then write     | Two parallel requests can both pass the check and oversell. Needs explicit locks to be safe. |
| `SELECT ... FOR UPDATE` then update       | Works, but is two statements per row where one conditional update does the same job.         |
| Serializable isolation with retries       | Correct, but adds retry logic and failed attempts under load, for no gain here.              |
| UUID or auto-increment IDs                | The spec's examples use readable IDs like `bolt-1`.                                          |
| `if (type === ...)` in the service        | Every new part type would touch the service. Subclasses keep each rule with its part.        |
| One error class per failure               | More files for no extra behaviour. One `AppError` carrying its HTTP status is enough.        |
| Recursive build of missing sub-assemblies | See [above](#why-sub-assemblies-are-not-built-automatically).                                |

## Testing strategy

- **Unit tests** (`npm test`, no database):
  - Domain: `stockChanges` for raw, assembled and nested parts; `Part.create`; `toJSON`; ID slugs through `slugify()`.
  - Validation: valid and invalid bodies through the real `validateBody` middleware.
  - Service, with an in-memory repository: success paths, short stock leaves every quantity unchanged, the error names the first short part, sub-assemblies are not built, 404 for an unknown part, 400 for an unknown constituent without using an ID, 400 for `parts` on a RAW part.
- **Integration tests** (`npm run test:db`, real Postgres over HTTP with Supertest):
  - 20 parallel requests for stock that covers 10: exactly 10 succeed.
  - A failure after an earlier decrement rolls everything back.
  - They create their own parts, so they can run repeatedly.

The in-memory repository is the reason `PartRepository` is an interface: the service rules are tested fast, and only the guarantees that depend on Postgres are tested against it.

## Known limits

- No list, update or delete endpoints; only what the spec asks for plus one read.
- No stock removal (selling or scrapping parts).
- Recipes cannot be changed after creation.
- No authentication or rate limiting.
- No audit log of stock changes beyond `updated_at`.


