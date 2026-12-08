import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));

const env = process.env;
const nodeEnv = env.NODE_ENV || 'development';
const isProduction = nodeEnv === 'production';
const isTest = nodeEnv === 'test';

function bool(value, fallback = false) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function int(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isFinite(n) ? n : fallback;
}

const defaultJwtSecret = 'absensi-trinitas-development-secret-jangan-dipakai-di-produksi';
const jwtSecret = env.JWT_SECRET || defaultJwtSecret;

if (isProduction && (jwtSecret === defaultJwtSecret || jwtSecret.length < 32)) {
  throw new Error('JWT_SECRET wajib diisi dengan string acak minimal 32 karakter saat NODE_ENV=production.');
}

if (isProduction && !env.ADMIN_PASSWORD) {
  throw new Error('ADMIN_PASSWORD wajib diisi saat NODE_ENV=production.');
}

const databasePath = path.resolve(rootDir, env.DATABASE_PATH || './data/absensi.db');

export const config = {
  rootDir,
  publicDir: path.join(rootDir, 'public'),
  version: pkg.version,
  nodeEnv,
  isProduction,
  isTest,
  port: int(env.PORT, 3000),
  trustProxy: bool(env.TRUST_PROXY, false),
  jwtSecret,
  jwtExpiresIn: env.JWT_EXPIRES || '7d',
  cookieName: 'trinitas_session',
  cookieSecure: bool(env.COOKIE_SECURE, isProduction),
  staffCode: env.STAFF_CODE || 'TRINITAS-STAF-2026',
  admin: {
    name: env.ADMIN_NAME || 'Administrator Sekolah',
    email: (env.ADMIN_EMAIL || 'admin@trinitas.sch.id').toLowerCase(),
    password: env.ADMIN_PASSWORD || 'Admin#12345'
  },
  databasePath,
  seedDemo: bool(env.SEED_DEMO, !isProduction) && !isTest,
  showDemoAccounts: bool(env.SHOW_DEMO_ACCOUNTS, !isProduction),
  logRequests: bool(env.LOG_REQUESTS, false),
  timezone: 'Asia/Jakarta',
  schoolDefaults: {
    name: env.SCHOOL_NAME || 'SMA Trinitas Bandung',
    address: 'Jl. Kebon Jati, Ciroyom, Andir, Kota Bandung, Jawa Barat 40181',
    latitude: -6.9171146,
    longitude: 107.5916152,
    radiusM: 150,
    startTime: '06:45',
    maxAccuracyM: 120
  }
};

fs.mkdirSync(path.dirname(config.databasePath), { recursive: true });
