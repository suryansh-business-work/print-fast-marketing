import mongoose, { Schema } from 'mongoose';

// One-time links (invites, password resets). Only a SHA-256 of the token is stored.
const schema = new Schema(
  {
    type: { type: String, enum: ['invite', 'reset'], required: true },
    user: { type: Schema.Types.ObjectId, ref: 'AdminUser', required: true },
    tokenHash: { type: String, required: true, unique: true },
    expiresAt: { type: Date, required: true },
    usedAt: { type: Date, default: null },
  },
  { timestamps: true },
);
// Mongo drops expired tokens on its own.
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const Token = mongoose.model('Token', schema);
