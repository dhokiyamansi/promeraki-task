import { createApp } from './app';
import { createPrismaClient } from './db';

const port = Number(process.env.PORT ?? 3000);
const prisma = createPrismaClient();

const server = createApp(prisma).listen(port, () => {
  console.log(`Server listening on http://localhost:${port}`);
});

/** Stop taking requests, let running ones finish, then close the database pool. */
function shutdown(): void {
  server.close(() => void prisma.$disconnect());
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
