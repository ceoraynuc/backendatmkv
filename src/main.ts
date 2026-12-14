import logger from 'jet-logger';

import EnvVars from './common/constants/env';
import { connectDB, disconnectDB } from './common/db';
import server from './server';

/******************************************************************************
                                  Run
******************************************************************************/

async function start(): Promise<void> {
  try {
    await connectDB();
  } catch (err) {
    logger.err(err, true);
    process.exit(1);
  }

  const httpServer = server.listen(EnvVars.Port, (err?: Error) => {
    if (err) {
      logger.err(err.message);
    } else {
      logger.info('Express server started on port: ' + EnvVars.Port.toString());
    }
  });

  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down`);
    httpServer.close(() => {
      void disconnectDB().finally(() => process.exit(0));
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

void start();
