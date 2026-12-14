/* eslint-disable no-process-env */

/******************************************************************************
                       Runtime configuration (from env)
  Every environment variable the server reads is listed here and in
  config/.env.example. Read config through this module, not process.env.
******************************************************************************/

function list(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((v) => v.trim().replace(/\/$/, ''))
    .filter(Boolean);
}

function bool(value: string | undefined): boolean {
  return ['1', 'true', 'yes', 'on'].includes((value ?? '').toLowerCase());
}

const Config = {
  get nodeEnv(): string {
    return process.env.NODE_ENV ?? 'development';
  },
  get isProduction(): boolean {
    return this.nodeEnv === 'production';
  },
  get isTest(): boolean {
    return this.nodeEnv === 'test';
  },
  get mongoUri(): string {
    return process.env.MONGODB_URI ?? '';
  },
  get jwtSecret(): string {
    return process.env.JWT_SECRET ?? '';
  },
  /** Allowed browser origins. The first one is used to build email links. */
  get frontendUrls(): string[] {
    const urls = list(process.env.FRONTEND_URL);
    return urls.length ? urls : ['http://localhost:3000'];
  },
  get frontendUrl(): string {
    return this.frontendUrls[0];
  },
  get emailUser(): string {
    return process.env.EMAIL_USER ?? '';
  },
  get emailPass(): string {
    return process.env.EMAIL_PASS ?? '';
  },
  get emailNotificationsEnabled(): boolean {
    return bool(process.env.EMAIL_NOTIFICATIONS_ENABLED);
  },
  get supabaseUrl(): string {
    return (process.env.SUPABASE_URL ?? '').replace(/\/$/, '');
  },
  get supabaseServiceKey(): string {
    return process.env.SUPABASE_SERVICE_KEY ?? '';
  },
  get supabaseBucket(): string {
    return process.env.SUPABASE_BUCKET ?? 'learning-resources';
  },
  get uploadMaxBytes(): number {
    const mb = Number(process.env.UPLOAD_MAX_MB ?? '20');
    return (Number.isFinite(mb) && mb > 0 ? mb : 20) * 1024 * 1024;
  },
};

export default Config;
