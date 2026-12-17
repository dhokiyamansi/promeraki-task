import express, { Express } from 'express';
import { errorHandler } from './errors';
import { PrismaClient } from './generated/prisma/client';
import { PartController } from './part/part.controller';
import { PrismaPartRepository } from './part/part.repository';
import { PartService } from './part/part.service';

/** Creates the classes, injects their dependencies through constructors, and builds the app. */
export function createApp(prisma: PrismaClient): Express {
  const controller = new PartController(new PartService(new PrismaPartRepository(prisma)));

  const app = express();
  // The API only speaks JSON, so every body is parsed as JSON whatever its Content-Type.
  app.use(express.json({ type: '*/*' }));
  app.use('/api/part', controller.routes());
  app.use((req, res) => {
    res
      .status(404)
      .json({ status: 'FAILED', message: `Route not found - ${req.method} ${req.path}` });
  });
  app.use(errorHandler);
  return app;
}
