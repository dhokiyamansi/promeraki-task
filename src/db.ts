import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from './generated/prisma/client';

/** Prisma 7 talks to Postgres through a driver adapter (node-postgres here). */
export function createPrismaClient(): PrismaClient {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error('Missing environment variable DATABASE_URL (see .env.example)');
  }
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}
