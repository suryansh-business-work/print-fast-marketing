import bcrypt from 'bcryptjs';
import { config } from './config.js';
import { AdminUser } from './models/AdminUser.js';
import { Setting } from './models/Setting.js';
import { encryptSecret } from './lib/crypto.js';

/**
 * First-boot data. Runs on every start but only ever fills gaps: once the owner
 * or the settings exist, the values saved through the admin portal win and the
 * environment is never applied again.
 */
export async function seed() {
  const { adminEmail, adminPassword, adminName, smtp } = config.seed;

  if (!(await AdminUser.exists({ role: 'owner' }))) {
    if (adminEmail && adminPassword) {
      await AdminUser.create({
        email: adminEmail,
        name: adminName,
        passwordHash: await bcrypt.hash(adminPassword, 12),
        role: 'owner',
        permissions: ['blogs', 'forms', 'settings', 'admins'],
        status: 'active',
      });
      console.log(`[cms] seeded owner account ${adminEmail}`);
    } else {
      console.warn('[cms] no owner account and CMS_ADMIN_EMAIL / CMS_ADMIN_PASSWORD not set — nobody can sign in yet');
    }
  }

  if (!(await Setting.exists({ key: 'main' }))) {
    await Setting.create({
      key: 'main',
      general: { siteName: 'PrintFast', adminEmail, notifyOnSubmission: true },
      smtp: {
        host: smtp.host,
        port: smtp.port,
        secure: smtp.port === 465,
        user: smtp.user,
        passEnc: encryptSecret(smtp.pass),
        fromName: smtp.fromName,
        fromEmail: smtp.user,
      },
    });
    console.log('[cms] seeded default settings');
  }
}
