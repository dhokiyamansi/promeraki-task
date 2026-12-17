# Backend Coding Task - Assembly Parts

A REST API for an inventory of **raw parts** (bought from suppliers, e.g. a bolt) and **assembled parts** (built from other parts, e.g. a gearbox). Adding an assembled part to stock consumes its constituents in one transaction: all or nothing.

Built with Node.js, Express, TypeScript (strict), PostgreSQL 16, Prisma, class-validator and Jest.

- [Setup](#setup)
- [API](#api)
- [Design & assumptions](#design--assumptions)
- [Tests](#tests)
- [AI tools used](#ai-tools-used)

## Setup

Requirements: **Node.js 24+** and **Docker**.

```bash
cp .env.example .env          # database URL and port
docker compose up -d --wait   # PostgreSQL 16 on localhost:5432, returns once it is ready
npm i                         # also generates the Prisma client
npx prisma migrate deploy     # creates the tables
npm run seed                  # demo catalogue (resets the database)
npm run dev                   # API on http://localhost:3000
```

The seed creates:

| ID             | Type      | Recipe                     | Stock |
| -------------- | --------- | -------------------------- | ----- |
| `bolt-1`       | RAW       |                            | 100   |
| `shaft-1`      | RAW       |                            | 10    |
| `gear-1`       | ASSEMBLED | 3 x bolt-1                 | 0     |
| `gearbox-1`    | ASSEMBLED | 4 x bolt-1 + 2 x shaft-1   | 0     |
| `drivetrain-1` | ASSEMBLED | 1 x gearbox-1 + 2 x gear-1 | 0     |

[`api.http`](api.http) walks through every case against this data (VS Code REST Client or JetBrains HTTP Client); the curl examples below do the same.

### Scripts

| Script            | What it does                                      |
| ----------------- | ------------------------------------------------- |
| `npm run dev`     | Start the API with reload on change (`tsx watch`) |
| `npm run build`   | Compile to `dist/` (`tsc`)                        |
| `npm start`       | Run the compiled API                              |
| `npm test`        | Unit tests (no database needed)                   |
| `npm run test:db` | Integration tests against the Docker Postgres     |
| `npm run lint`    | Type-check, ESLint and Prettier                   |
| `npm run seed`    | Reset the database to the demo catalogue          |

## API

Request bodies are always read as JSON (the `Content-Type` header is optional). Every failure has the same shape: `{ "status": "FAILED", "message": "..." }`.

| Status | When                                               |
| ------ | -------------------------------------------------- |
| 201    | Part created                                       |
| 200    | Stock added / part returned                        |
| 400    | Invalid body, or a constituent that does not exist |
| 404    | The part in the URL does not exist                 |
| 409    | Not enough stock of a constituent                  |

### `POST /api/part`: create a part

```bash
curl -X POST localhost:3000/api/part -H 'Content-Type: application/json' \
  -d '{ "name": "Bolt", "type": "RAW" }'
# 201 { "id": "bolt-2", "name": "Bolt", "type": "RAW" }

curl -X POST localhost:3000/api/part -H 'Content-Type: application/json' \
  -d '{ "name": "Gearbox", "type": "ASSEMBLED", "parts": [{ "id": "bolt-1", "quantity": 4 }, { "id": "shaft-1", "quantity": 2 }] }'
# 201 { "id": "gearbox-2", "name": "Gearbox", "type": "ASSEMBLED",
#       "parts": [{ "id": "bolt-1", "quantity": 4 }, { "id": "shaft-1", "quantity": 2 }] }

curl -X POST localhost:3000/api/part -H 'Content-Type: application/json' \
  -d '{ "name": "Robot", "type": "ASSEMBLED", "parts": [{ "id": "nope-1", "quantity": 1 }] }'
# 400 { "status": "FAILED", "message": "Unknown constituent part - nope-1" }
```

(With the seed loaded, `bolt-1` and `gearbox-1` already exist, so new parts with these names get `-2`.)

### `POST /api/part/:partId`: add to inventory

```bash
curl -X POST localhost:3000/api/part/gearbox-1 -H 'Content-Type: application/json' \
  -d '{ "quantity": 1 }'
# 200 { "status": "SUCCESS" }        (uses 4 bolts and 2 shafts)

curl -X POST localhost:3000/api/part/gearbox-1 -H 'Content-Type: application/json' \
  -d '{ "quantity": 10 }'
# 409 { "status": "FAILED", "message": "Insufficient quantity - shaft-1" }   (nothing changes)
```

### `GET /api/part/:partId`: read a part (extra, for verification)

Not part of the spec. It lets you check stock levels without opening the database.

```bash
curl localhost:3000/api/part/gearbox-1
# 200 { "id": "gearbox-1", "name": "Gearbox", "type": "ASSEMBLED", "quantity": 1,
#       "parts": [{ "id": "bolt-1", "quantity": 4 }, { "id": "shaft-1", "quantity": 2 }] }
```

## Design & assumptions

### Assumptions

The spec leaves a few points open. Each is settled here.

| #   | Question                                              | Assumption                                                                                                                                                        |
| --- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A1  | The create example returns `"Bolts"` for `"Bolt"`     | Typo. The name is stored and returned exactly as sent (trimmed).                                                                                                  |
| A2  | The error example says `shaft-01`                     | Typo. Messages use the real part ID.                                                                                                                              |
| A3  | How are IDs generated?                                | Slug of the name + a running number per slug: `Bolt` → `bolt-1`, `bolt-2`; `Gear Box` → `gear-box-1`; `###` → `part-1`. Names are not unique.                     |
| A4  | Does adding an assembly build missing sub-assemblies? | No. Each **direct** constituent is deducted from its own stock (see below).                                                                                       |
| A5  | How can a circular dependency form?                   | It cannot (see below).                                                                                                                                            |
| A6  | Status codes                                          | As in the table above.                                                                                                                                            |
| A7  | Initial stock                                         | 0. The create response matches the spec (no quantity).                                                                                                            |
| A8  | Body rules                                            | `name` required; `type` is `RAW` or `ASSEMBLED`; `parts` required and non-empty for ASSEMBLED, not allowed for RAW; no duplicate constituents; no unknown fields. |
| A9  | Valid quantities                                      | Positive integers: at most 1,000,000 per add and 1,000 per recipe line, so a single stock change always fits the 32-bit stock column.                             |
| A10 | Several constituents short                            | The error names the first one in ID order.                                                                                                                        |

### Data model

- `parts`: `id` (PK, e.g. `bolt-1`), `name`, `type` (RAW / ASSEMBLED), `quantity` (default 0, `CHECK (quantity >= 0)`), timestamps.
- `part_components`: one recipe line, "assembly needs `quantity` x component". PK `(assembly_id, component_id)`, `CHECK (quantity > 0)`, `CHECK (assembly_id <> component_id)`, index on `component_id`.
- `part_id_sequences`: `prefix` → `last_value`, for ID numbers.

### Layers (MVC + repository)

```
route ─► validateBody(DTO) ─► PartController ─► PartService ─► PartRepository (interface)
                                    │                │                 └─► PrismaPartRepository
                               part.toJSON()    domain: Part ─► RawPart, AssembledPart
                               (the JSON view)
```

| Layer      | Code                                                           | Job                                                                |
| ---------- | -------------------------------------------------------------- | ------------------------------------------------------------------ |
| Validation | `validateBody`, `CreatePartDto`, `ComponentDto`, `AddStockDto` | Reject invalid bodies before they reach the controller             |
| Controller | `PartController`                                               | HTTP only: routes, read the input, call the service, send the JSON |
| Service    | `PartService`                                                  | The three use cases: create, read, add stock. No Express or Prisma |
| Domain     | `Part` → `RawPart`, `AssembledPart`                            | What a part is, how adding it changes stock, its JSON shape        |
| Storage    | `PartRepository` → `PrismaPartRepository`                      | Postgres access (and ID generation) behind an interface            |
| Errors     | `AppError`, `errorHandler`                                     | Each error carries its HTTP status; one handler formats them all   |
| Wiring     | `createApp`                                                    | Creates every class and injects dependencies through constructors  |

- **Polymorphism instead of type checks:** each part plans its own stock changes with `stockChanges(n)`. A raw part gives `[+n self]`; an assembled part gives `[-need for each direct component, +n self]`. The service never checks the part type, and a new part type is a new subclass plus one line in `Part.create`.
- **Kept deliberately small:** classes are used where they carry behaviour or a dependency: the part hierarchy, the repository, the service and the controller. The only interface is `PartRepository`, because there is a second implementation (the in-memory one used by the service tests). Everything else is a plain function or type: one `AppError` class with a status code instead of one class per error, `toJSON()` instead of a presenter, and the ID counter as a private repository method.

### Project structure

```
src/
  server.ts        start the HTTP server, shut down cleanly
  app.ts           wiring + Express app
  db.ts            Prisma client (reads DATABASE_URL)
  errors.ts        AppError and the error middleware
  validate.ts      validateBody(DTO) middleware
  part/
    part.model.ts       Part, RawPart, AssembledPart
    part.dto.ts         request DTOs
    part.repository.ts  PartRepository, PrismaPartRepository
    part.service.ts     PartService
    part.controller.ts  PartController and its routes
prisma/            schema, migration, seed
test/              unit tests, in-memory repository, Postgres integration test
```

### Add-to-inventory transaction

1. Load the part and its recipe (one query); 404 if it does not exist.
2. `part.stockChanges(n)` returns the stock changes (negative for consumed parts, positive for the part itself).
3. One Prisma interactive transaction applies them **in part ID order**. Each change is a single conditional update:
   ```sql
   UPDATE parts SET quantity = quantity + :amount WHERE id = :id AND quantity >= -:amount
   ```
   If it changes no row, a 409 `AppError` is thrown and the whole transaction rolls back.

**Why it is safe under concurrency:** the stock check and the change happen in one statement under the row lock. In PostgreSQL (Read Committed), a second transaction waiting on the same row re-checks the `WHERE` clause against the committed value, so two requests can never use the same stock. Updating rows in a fixed ID order means transactions always lock in the same order, so they cannot deadlock. `CHECK (quantity >= 0)` is a last safety net. The integration test sends 20 parallel requests for stock that covers 10 and checks that exactly 10 succeed.

### Why circular dependencies cannot happen

A part can only be built from parts that **already exist**, its ID is **generated by the server**, and recipes are **never edited**. So every recipe line points to an older part, and following recipe lines can never return to the start. `PartService.assertPartsExist()` enforces this on every create (unknown constituents → 400), and a database CHECK rejects A → A. If an "edit recipe" endpoint were added, it would need a real cycle check (a graph search); the method's comment says so.

### Why sub-assemblies are not built recursively

Nesting is supported to any depth in the data model, and each level is built by its own request (bolts → gears → drivetrain; see `api.http`). Adding N units of an assembly deducts only its **direct** constituents:

- **Meaning:** "add N gearboxes" records that N gearboxes were assembled from their inputs. Building missing sub-assemblies is a different business action (production planning); hiding it inside "add stock" would make one request unpredictable and hard to audit.
- **Spec:** "deduct the required quantities of constituent parts" refers to the direct constituents.
- **Cost:** see the performance note.

### Performance

- Create: one query to check all constituents (no N+1), one atomic upsert for the ID, one insert statement for the part and its recipe.
- Add stock: one query to read the part and its recipe, then one primary-key `UPDATE` per direct constituent plus one for the part, all in one transaction. That is O(k) for k direct constituents, whatever the depth of nesting (a recursive build would touch and lock the whole sub-tree).
- The index on `part_components.component_id` keeps "where is this part used?" lookups fast.

## Tests

```bash
npm test            # unit tests, no database needed
npm run test:db     # 2 integration tests, needs the database running and migrated
```

- **Domain:** `stockChanges` for raw, assembled and nested parts; `Part.create`; `toJSON`; the A3 ID table through `slugify()`.
- **Validation:** the A8/A9 tables through the real `validateBody` middleware.
- **Service** (with an in-memory repository): raw add; gearbox success; a short constituent leaves every stock unchanged; the error names the first short part in ID order; sub-assemblies are not built automatically; unknown part → 404; unknown constituent → 400 without using up an ID; `parts` on a RAW part → 400.
- **Postgres + HTTP** (Supertest): 20 parallel requests can't use the same stock twice; a failure after an earlier decrement rolls everything back. These tests create their own parts and can be run repeatedly.

## AI tools used

**Claude Code** was used during development, as the task allows.
