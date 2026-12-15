import mongoose from 'mongoose';
import { config } from './config.js';

mongoose.set('strictQuery', true);

export async function connectDatabase(): Promise<void> {
  // Retry instead of crashing: on a fresh boot the Mongo container may still be starting.
  for (let attempt = 1; ; attempt++) {
    try {
      await mongoose.connect(config.mongoUri, { serverSelectionTimeoutMS: 8000 });
      console.log(`[cms] MongoDB connected (${mongoose.connection.name})`);
      return;
    } catch (err) {
      const wait = Math.min(30, attempt * 3);
      console.error(`[cms] MongoDB connection failed (attempt ${attempt}): ${(err as Error).message} — retrying in ${wait}s`);
      await new Promise((r) => setTimeout(r, wait * 1000));
    }
  }
}

export const dbIsUp = (): boolean => mongoose.connection.readyState === 1;
