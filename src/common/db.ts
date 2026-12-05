import logger from 'jet-logger';
import mongoose from 'mongoose';

import Config from './config';

/**
 * Connect to MongoDB using MONGODB_URI. Throws if the variable is missing or
 * the connection fails, so the caller can decide to exit.
 */
export async function connectDB(): Promise<typeof mongoose> {
  const uri = Config.mongoUri;

  if (!uri) {
    throw new Error('MONGODB_URI is missing. Copy config/.env.example.');
  }

  const conn = await mongoose.connect(uri);
  logger.info('MongoDB connected');
  return conn;
}

const STATES: Record<number, string> = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/** Human-readable DB connection state, used by the health endpoint. */
export function dbState(): string {
  return STATES[mongoose.connection.readyState] ?? 'unknown';
}

export function isDbConnected(): boolean {
  return mongoose.connection.readyState === mongoose.ConnectionStates.connected;
}

export async function disconnectDB(): Promise<void> {
  await mongoose.disconnect();
}
