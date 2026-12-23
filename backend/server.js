'use strict';

/* ==========================================================================
   TASKFLOW BACKEND — SINGLE-FILE EXPRESS + MONGODB SERVER
   Organized into clear logical sections:
     1. Environment Loading & Startup Validation
     2. Core Dependencies & App Initialization
     3. Security, Sanitization, CORS & Rate Limiting
     4. Mongoose Schemas, Indexes & Data Serialization
     5. Crypto, JWT, Cookie, CAPTCHA & Email (Nodemailer) Utilities
     6. Response & Validation Helpers
     7. Auth, Role & Database-Readiness Middleware
     8. MongoDB Connection & Admin Seed Bootstrap
     9. Auth Controllers & Routes
    10. User Profile & Admin User List Routes
    11. Task CRUD, RBAC & Aggregation Stats Routes
    12. Notification Routes
    13. Health Check & Frontend Serving
    14. 404 & Centralized Error-Handling Middleware
    15. Server Bootstrap & Graceful Shutdown
   ========================================================================== */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');

/* ==========================================================================
   1. ENVIRONMENT LOADING & STARTUP VALIDATION
   ========================================================================== */

// Load backend/.env first, then workspace root .env if present (never overrides runtime env).
dotenv.config({ path: path.join(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '..', '.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PRODUCTION = NODE_ENV === 'production';
const PORT = Number(process.env.PORT) || 5000;
const ALLOW_UNCONFIGURED_BOOT = process.env.ALLOW_UNCONFIGURED_BOOT === 'true';
const VITE_DEV = process.env.VITE_DEV === 'true';

const CLIENT_ORIGINS = (process.env.CLIENT_URL || 'http://localhost:5173')
  .split(',')
  .map((origin) => origin.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const MONGO_URI = (process.env.MONGO_URI || '').trim();
const EMAIL_USER = (process.env.EMAIL_USER || '').trim();
const EMAIL_PASS = (process.env.EMAIL_PASS || '').trim();
const ADMIN_NAME = (process.env.ADMIN_NAME || 'TaskFlow Admin').trim();
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || '').trim().toLowerCase();
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';

const REQUIRED_ENV_VARS = [
  'MONGO_URI',
  'OTP_SECRET',
  'ACCESS_TOKEN_SECRET',
  'REFRESH_TOKEN_SECRET',
];

const missingEnvVars = REQUIRED_ENV_VARS.filter((name) => {
  const val = process.env[name];
  return !val || !String(val).trim() || String(val).includes('replace_with_');
});

if (missingEnvVars.length > 0 && !ALLOW_UNCONFIGURED_BOOT) {
  console.error('\n[TaskFlow Startup Error] Missing required environment variables:');
  for (const name of missingEnvVars) {
    console.error(`  - ${name}`);
  }
  console.error('\nConfigure them in backend/.env (see backend/.env.example) or your host Secrets settings.\n');
  process.exit(1);
}

// In preview mode (ALLOW_UNCONFIGURED_BOOT=true), fall back to ephemeral CSPRNG secrets
// strictly in memory so the UI can boot and show setup instructions without crashing.
const OTP_SECRET =
  process.env.OTP_SECRET && !process.env.OTP_SECRET.includes('replace_with_')
    ? process.env.OTP_SECRET
    : crypto.randomBytes(32).toString('hex');

const ACCESS_TOKEN_SECRET =
  process.env.ACCESS_TOKEN_SECRET && !process.env.ACCESS_TOKEN_SECRET.includes('replace_with_')
    ? process.env.ACCESS_TOKEN_SECRET
    : crypto.randomBytes(32).toString('hex');

const REFRESH_TOKEN_SECRET =
  process.env.REFRESH_TOKEN_SECRET && !process.env.REFRESH_TOKEN_SECRET.includes('replace_with_')
    ? process.env.REFRESH_TOKEN_SECRET
    : crypto.randomBytes(32).toString('hex');

const ACCESS_TOKEN_EXPIRES_IN = '15m';
const REFRESH_TOKEN_EXPIRES_IN = '7d';
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const REFRESH_COOKIE_NAME = 'taskflow_refresh';
const OTP_TTL_MS = 5 * 60 * 1000; // 5 minutes
const OTP_MAX_ATTEMPTS = 3;
const OTP_RESEND_COOLDOWN_MS = 60 * 1000; // 60 seconds
const CAPTCHA_TTL_MS = 2 * 60 * 1000; // 2 minutes
const MAX_FAILED_LOGINS = 5;
const ACCOUNT_LOCK_MS = 15 * 60 * 1000; // 15 minutes
const BCRYPT_ROUNDS = 12;

const PASSWORD_POLICY_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z0-9]).{8,128}$/;
let DUMMY_PASSWORD_HASH = '';

/* ==========================================================================
   2. CORE DEPENDENCIES & APP INITIALIZATION
   ========================================================================== */

const express = require('express');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');
const svgCaptcha = require('svg-captcha');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const { body, param, query, validationResult } = require('express-validator');

const app = express();
app.set('trust proxy', 1);

let mongoConnected = false;
let mongoLastError = null;
let serverInstance = null;

/* ==========================================================================
   3. SECURITY, SANITIZATION, CORS & RATE LIMITING
   ========================================================================== */

// Security headers (frameguard disabled only when embedded preview is active so iframes render).
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    frameguard: IS_PRODUCTION && !ALLOW_UNCONFIGURED_BOOT ? { action: 'deny' } : false,
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  })
);

// Helper to verify whether an origin is allowed (explicit CLIENT_URL or same host behind proxy).
function isOriginAllowed(origin, req) {
  if (!origin) return true; // Non-browser tools (Postman, curl, server-side health checks)
  const normalized = origin.replace(/\/+$/, '');
  if (CLIENT_ORIGINS.includes(normalized)) return true;

  // Support single-origin proxy previews (e.g., AI Studio / reverse proxy)
  if (req) {
    try {
      const originHost = new URL(normalized).host;
      const forwardedHost = (req.headers['x-forwarded-host'] || '').split(',')[0].trim();
      const host = forwardedHost || req.headers.host || '';
      if (host && originHost === host) {
        return true;
      }
    } catch {
      return false;
    }
  }
  return false;
}

app.use((req, res, next) => {
  cors({
    origin(origin, callback) {
      if (isOriginAllowed(origin, req)) {
        return callback(null, true);
      }
      return callback(new AppError('Origin not allowed by CORS policy.', 403));
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With'],
  })(req, res, next);
});

app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// Recursive NoSQL operator injection sanitizer (strips keys starting with '$' or containing '.').
function sanitizeObject(value) {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value.map(sanitizeObject);
  }
  if (typeof value === 'object' && !(value instanceof Date)) {
    const clean = {};
    for (const [key, val] of Object.entries(value)) {
      if (key.startsWith('$') || key.includes('.')) {
        continue;
      }
      clean[key] = sanitizeObject(val);
    }
    return clean;
  }
  return value;
}

app.use((req, _res, next) => {
  if (req.body && typeof req.body === 'object') {
    req.body = sanitizeObject(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    req.query = sanitizeObject(req.query);
  }
  if (req.params && typeof req.params === 'object') {
    req.params = sanitizeObject(req.params);
  }
  next();
});

// Rate limiters for authentication endpoints
const authStrictLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many authentication requests. Please wait a minute and try again.',
    errors: [],
  },
});

const authUtilityLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests. Please wait briefly and try again.',
    errors: [],
  },
});

const apiGeneralLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 180,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Rate limit exceeded. Please try again shortly.',
    errors: [],
  },
});

app.use('/api', apiGeneralLimiter);

/* ==========================================================================
   4. MONGOOSE SCHEMAS, INDEXES & DATA SERIALIZATION
   ========================================================================== */

const userSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Name is required'],
      trim: true,
      minlength: [2, 'Name must be at least 2 characters'],
      maxlength: [80, 'Name cannot exceed 80 characters'],
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: [160, 'Email cannot exceed 160 characters'],
    },
    password: {
      type: String,
      required: [true, 'Password is required'],
      select: false,
    },
    role: {
      type: String,
      enum: ['admin', 'member'],
      default: 'member',
    },
    isVerified: {
      type: Boolean,
      default: false,
    },
    failedLoginAttempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    accountLockedUntil: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

userSchema.index({ email: 1 }, { unique: true });

const otpSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    hashedOTP: {
      type: String,
      required: true,
    },
    purpose: {
      type: String,
      enum: ['registration', 'login', 'password_reset'],
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    attempts: {
      type: Number,
      default: 0,
      min: 0,
    },
    maxAttempts: {
      type: Number,
      default: OTP_MAX_ATTEMPTS,
    },
    resendAvailableAt: {
      type: Date,
      required: true,
    },
    usedAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

otpSchema.index({ userId: 1, purpose: 1 });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const captchaSchema = new mongoose.Schema(
  {
    captchaId: {
      type: String,
      required: true,
      unique: true,
    },
    answerHash: {
      type: String,
      required: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

captchaSchema.index({ captchaId: 1 }, { unique: true });
captchaSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const refreshTokenSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    jti: {
      type: String,
      required: true,
    },
    tokenHash: {
      type: String,
      required: true,
      unique: true,
    },
    expiresAt: {
      type: Date,
      required: true,
    },
    revokedAt: {
      type: Date,
      default: null,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

refreshTokenSchema.index({ tokenHash: 1 }, { unique: true });
refreshTokenSchema.index({ userId: 1, revokedAt: 1 });
refreshTokenSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const taskSchema = new mongoose.Schema(
  {
    title: {
      type: String,
      required: [true, 'Task title is required'],
      trim: true,
      minlength: [3, 'Title must be at least 3 characters'],
      maxlength: [100, 'Title cannot exceed 100 characters'],
    },
    description: {
      type: String,
      trim: true,
      default: '',
      maxlength: [1000, 'Description cannot exceed 1000 characters'],
    },
    status: {
      type: String,
      enum: ['todo', 'in_progress', 'done'],
      default: 'todo',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    dueDate: {
      type: Date,
      default: null,
    },
    assignee: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Assignee is required'],
    },
    createdBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: [true, 'Creator is required'],
    },
  },
  {
    timestamps: true,
    versionKey: false,
  }
);

taskSchema.index({ assignee: 1, status: 1 });
taskSchema.index({ createdBy: 1, status: 1 });
taskSchema.index({ dueDate: 1, status: 1 });
taskSchema.index({ title: 1 });

const notificationSchema = new mongoose.Schema(
  {
    userId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    taskId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Task',
      default: null,
    },
    message: {
      type: String,
      required: true,
      trim: true,
      maxlength: [400, 'Notification message cannot exceed 400 characters'],
    },
    isRead: {
      type: Boolean,
      default: false,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  { versionKey: false }
);

notificationSchema.index({ userId: 1, isRead: 1, createdAt: -1 });

const User = mongoose.models.User || mongoose.model('User', userSchema);
const OTP = mongoose.models.OTP || mongoose.model('OTP', otpSchema);
const Captcha = mongoose.models.Captcha || mongoose.model('Captcha', captchaSchema);
const RefreshToken = mongoose.models.RefreshToken || mongoose.model('RefreshToken', refreshTokenSchema);
const Task = mongoose.models.Task || mongoose.model('Task', taskSchema);
const Notification = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

// API serialization helpers (always return `id`, never `_id` or secret fields).
function serializeUser(doc) {
  if (!doc) return null;
  const id = doc._id ? String(doc._id) : String(doc.id);
  return {
    id,
    name: doc.name,
    email: doc.email,
    role: doc.role,
    isVerified: Boolean(doc.isVerified),
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

function serializeUserSummary(doc) {
  if (!doc) return null;
  if (typeof doc === 'string' || doc instanceof mongoose.Types.ObjectId) {
    return { id: String(doc), name: '', email: '', role: '' };
  }
  return {
    id: doc._id ? String(doc._id) : String(doc.id),
    name: doc.name || '',
    email: doc.email || '',
    role: doc.role || '',
  };
}

function getStartOfTodayUTC() {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

function serializeTask(doc) {
  if (!doc) return null;
  const dueDate = doc.dueDate ? new Date(doc.dueDate) : null;
  const isOverdue = Boolean(dueDate && doc.status !== 'done' && dueDate < getStartOfTodayUTC());
  return {
    id: doc._id ? String(doc._id) : String(doc.id),
    title: doc.title,
    description: doc.description || '',
    status: doc.status,
    priority: doc.priority,
    dueDate: dueDate ? dueDate.toISOString() : null,
    isOverdue,
    assignee: serializeUserSummary(doc.assignee),
    createdBy: serializeUserSummary(doc.createdBy),
    createdAt: doc.createdAt || null,
    updatedAt: doc.updatedAt || null,
  };
}

function serializeNotification(doc) {
  if (!doc) return null;
  return {
    id: doc._id ? String(doc._id) : String(doc.id),
    userId: String(doc.userId),
    taskId: doc.taskId ? String(doc.taskId) : null,
    message: doc.message,
    isRead: Boolean(doc.isRead),
    createdAt: doc.createdAt || null,
  };
}

/* ==========================================================================
   5. CRYPTO, JWT, COOKIE, CAPTCHA & EMAIL (NODEMAILER) UTILITIES
   ========================================================================== */

class AppError extends Error {
  constructor(message, statusCode = 500, errors = []) {
    super(message);
    this.statusCode = statusCode;
    this.errors = errors;
    this.isOperational = true;
  }
}

function asyncHandler(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

function hashWithSecret(value, secret) {
  return crypto.createHmac('sha256', secret).update(String(value)).digest('hex');
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function safeEqualHex(a, b) {
  const bufA = Buffer.from(String(a || ''), 'hex');
  const bufB = Buffer.from(String(b || ''), 'hex');
  if (bufA.length === 0 || bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generateSixDigitOTP() {
  return crypto.randomInt(100000, 1000000).toString();
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id || user.id),
      role: user.role,
      email: user.email,
      type: 'access',
    },
    ACCESS_TOKEN_SECRET,
    { expiresIn: ACCESS_TOKEN_EXPIRES_IN }
  );
}

function signRefreshToken(user, jti) {
  return jwt.sign(
    {
      sub: String(user._id || user.id),
      jti,
      type: 'refresh',
    },
    REFRESH_TOKEN_SECRET,
    { expiresIn: REFRESH_TOKEN_EXPIRES_IN }
  );
}

function isRequestHttps(req) {
  if (req.secure) return true;
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim();
  return proto === 'https';
}

function getRefreshCookieOptions(req) {
  const https = isRequestHttps(req) || IS_PRODUCTION;
  return {
    httpOnly: true,
    secure: https,
    sameSite: https ? 'none' : 'lax',
    partitioned: https,
    path: '/api',
    maxAge: REFRESH_TOKEN_TTL_MS,
  };
}

function setRefreshCookie(req, res, token) {
  res.cookie(REFRESH_COOKIE_NAME, token, getRefreshCookieOptions(req));
}

function clearRefreshCookie(req, res) {
  const opts = getRefreshCookieOptions(req);
  delete opts.maxAge;
  res.clearCookie(REFRESH_COOKIE_NAME, opts);
}

function escapeRegExp(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeStartOfDayUTC(dateInput) {
  if (!dateInput) return null;
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return null;
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
}

// Nodemailer transporter for Gmail SMTP
const emailConfigured = Boolean(EMAIL_USER && EMAIL_PASS);
const mailTransporter = emailConfigured
  ? nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: EMAIL_USER,
        pass: EMAIL_PASS,
      },
    })
  : null;

async function sendOTPEmail({ to, name, otp, purpose }) {
  const purposeLabels = {
    registration: {
      subject: 'TaskFlow — Verify your email address',
      heading: 'Confirm your TaskFlow account',
      body: 'Use the 6-digit verification code below to activate your account.',
    },
    login: {
      subject: 'TaskFlow — Your sign-in verification code',
      heading: 'Two-step sign-in verification',
      body: 'Use the 6-digit verification code below to complete signing in to TaskFlow.',
    },
    password_reset: {
      subject: 'TaskFlow — Password reset verification code',
      heading: 'Reset your TaskFlow password',
      body: 'Use the 6-digit verification code below to reset your password.',
    },
  };

  const copy = purposeLabels[purpose] || purposeLabels.login;

  if (!mailTransporter) {
    if (!IS_PRODUCTION) {
      console.log('\n[TaskFlow Dev OTP Console Fallback]');
      console.log(`  To:      ${to}`);
      console.log(`  Purpose: ${purpose}`);
      console.log(`  Code:    ${otp}`);
      console.log('  Expires: 5 minutes (Configure EMAIL_USER & EMAIL_PASS for Gmail SMTP delivery)\n');
      return { delivery: 'console' };
    }
    throw new AppError('Email service is not configured. Contact the administrator.', 503);
  }

  const safeName = String(name || 'there')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 520px; margin: 0 auto; padding: 32px 24px; color: #0f172a; background: #ffffff; border: 1px solid #e2e8f0; border-radius: 10px;">
      <div style="font-size: 20px; font-weight: 700; letter-spacing: -0.02em; margin-bottom: 16px; color: #0f172a;">TaskFlow</div>
      <h2 style="font-size: 18px; font-weight: 600; margin: 0 0 12px;">${copy.heading}</h2>
      <p style="font-size: 14px; line-height: 1.6; color: #334155; margin: 0 0 20px;">Hi ${safeName}, ${copy.body}</p>
      <div style="font-family: 'Courier New', monospace; font-size: 32px; font-weight: 700; letter-spacing: 0.25em; padding: 18px 24px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 8px; text-align: center; color: #0f172a; margin-bottom: 20px;">
        ${otp}
      </div>
      <p style="font-size: 13px; color: #64748b; line-height: 1.5; margin: 0;">
        This code expires in <strong>5 minutes</strong> and can only be used once. Do not share it with anyone.
      </p>
    </div>
  `;

  await mailTransporter.sendMail({
    from: `"TaskFlow" <${EMAIL_USER}>`,
    to,
    subject: copy.subject,
    text: `Hi ${name || 'there'}, ${copy.body}\n\nVerification Code: ${otp}\n\nThis code expires in 5 minutes and can only be used once.`,
    html,
  });

  return { delivery: 'email' };
}

async function issueOTPForUser(user, purpose) {
  const otp = generateSixDigitOTP();
  const hashedOTP = hashWithSecret(otp, OTP_SECRET);
  const now = Date.now();

  // Invalidate any previous unused OTP for the same user + purpose
  await OTP.deleteMany({ userId: user._id, purpose });

  const otpDoc = await OTP.create({
    userId: user._id,
    hashedOTP,
    purpose,
    expiresAt: new Date(now + OTP_TTL_MS),
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    resendAvailableAt: new Date(now + OTP_RESEND_COOLDOWN_MS),
  });

  try {
    const result = await sendOTPEmail({
      to: user.email,
      name: user.name,
      otp,
      purpose,
    });
    return {
      delivery: result.delivery,
      expiresInSeconds: Math.floor(OTP_TTL_MS / 1000),
      resendCooldownSeconds: Math.floor(OTP_RESEND_COOLDOWN_MS / 1000),
    };
  } catch (err) {
    await OTP.deleteOne({ _id: otpDoc._id });
    throw err;
  }
}

async function verifyAndConsumeCaptcha(captchaId, captchaAnswer) {
  if (!captchaId || typeof captchaId !== 'string' || !captchaAnswer || typeof captchaAnswer !== 'string') {
    throw new AppError('CAPTCHA verification is required.', 400, [
      { field: 'captchaAnswer', message: 'Please enter the CAPTCHA characters.' },
    ]);
  }

  // Single-use: atomically fetch and delete the CAPTCHA challenge.
  const record = await Captcha.findOneAndDelete({ captchaId: captchaId.trim() });
  if (!record || record.expiresAt < new Date()) {
    throw new AppError('CAPTCHA has expired or was already used. Please refresh and try again.', 400, [
      { field: 'captchaAnswer', message: 'CAPTCHA expired or invalid. Please refresh.' },
    ]);
  }

  const submittedHash = hashWithSecret(captchaAnswer.trim().toLowerCase(), OTP_SECRET);
  if (!safeEqualHex(record.answerHash, submittedHash)) {
    throw new AppError('Incorrect CAPTCHA answer. Please try again.', 400, [
      { field: 'captchaAnswer', message: 'Incorrect CAPTCHA characters.' },
    ]);
  }
}

async function createAndPersistRefreshSession(user, req, res) {
  const jti = crypto.randomBytes(16).toString('hex');
  const refreshToken = signRefreshToken(user, jti);
  const tokenHash = hashToken(refreshToken);

  await RefreshToken.create({
    userId: user._id,
    jti,
    tokenHash,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS),
    revokedAt: null,
  });

  setRefreshCookie(req, res, refreshToken);
  return refreshToken;
}

async function revokeAllUserSessions(userId) {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

/* ==========================================================================
   6. RESPONSE & VALIDATION HELPERS
   ========================================================================== */

function sendSuccess(res, statusCode, message, data = undefined, extra = undefined) {
  const payload = { success: true, message };
  if (data !== undefined) payload.data = data;
  if (extra && typeof extra === 'object') Object.assign(payload, extra);
  return res.status(statusCode).json(payload);
}

function handleValidationErrors(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();

  const formatted = result.array({ onlyFirstError: true }).map((err) => ({
    field: err.path || err.param || 'general',
    message: err.msg,
  }));

  return res.status(422).json({
    success: false,
    message: formatted[0]?.message || 'Validation failed.',
    errors: formatted,
  });
}

// Strict validator for strong password policy
const strongPasswordRule = (field = 'password') =>
  body(field)
    .isString()
    .withMessage('Password must be a string.')
    .matches(PASSWORD_POLICY_REGEX)
    .withMessage(
      'Password must be at least 8 characters and include an uppercase letter, lowercase letter, number, and special character.'
    );

const objectIdParam = (name = 'id') =>
  param(name).custom((val) => mongoose.Types.ObjectId.isValid(String(val))).withMessage('Invalid identifier format.');

/* ==========================================================================
   7. AUTH, ROLE & DATABASE-READINESS MIDDLEWARE
   ========================================================================== */

function requireDatabase(req, res, next) {
  if (!mongoConnected || mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: MONGO_URI
        ? 'Database connection is currently unavailable. Please verify MONGO_URI and Atlas network access.'
        : 'MongoDB is not configured. Set MONGO_URI (and required secrets) in backend/.env or AI Studio Secrets.',
      errors: [],
      missingEnv: missingEnvVars,
    });
  }
  return next();
}

// Lightweight CSRF safeguard for cookie-authenticated state-changing endpoints
function verifyCookieCsrf(req, _res, next) {
  const origin = req.headers.origin;
  const xRequestedWith = req.headers['x-requested-with'];

  if (origin) {
    if (!isOriginAllowed(origin, req)) {
      return next(new AppError('Invalid request origin.', 403));
    }
    return next();
  }

  // If no Origin header, accept custom header (e.g. Axios) or allow non-browser API clients safely
  if (xRequestedWith) return next();
  return next();
}

const requireAuth = asyncHandler(async (req, _res, next) => {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    throw new AppError('Authentication required.', 401);
  }

  const token = header.slice(7).trim();
  if (!token) {
    throw new AppError('Authentication token missing.', 401);
  }

  let payload;
  try {
    payload = jwt.verify(token, ACCESS_TOKEN_SECRET);
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      throw new AppError('Access token expired.', 401);
    }
    throw new AppError('Invalid access token.', 401);
  }

  if (payload.type !== 'access' || !payload.sub || !mongoose.Types.ObjectId.isValid(payload.sub)) {
    throw new AppError('Invalid access token payload.', 401);
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isVerified) {
    throw new AppError('User account not found or inactive.', 401);
  }

  req.user = user;
  req.authUserId = String(user._id);
  next();
});

function requireRole(...allowedRoles) {
  return (req, _res, next) => {
    if (!req.user) {
      return next(new AppError('Authentication required.', 401));
    }
    if (!allowedRoles.includes(req.user.role)) {
      return next(new AppError('You do not have permission to perform this action.', 403));
    }
    return next();
  };
}

/* ==========================================================================
   8. MONGODB CONNECTION & ADMIN SEED BOOTSTRAP
   ========================================================================== */

async function seedAdminAccount() {
  if (!ADMIN_EMAIL || !ADMIN_PASSWORD) {
    return;
  }

  const existing = await User.findOne({ email: ADMIN_EMAIL });
  if (existing) {
    // Ensure role remains admin if configured via ADMIN_EMAIL env var
    if (existing.role !== 'admin' || !existing.isVerified) {
      existing.role = 'admin';
      existing.isVerified = true;
      await existing.save();
    }
    return;
  }

  if (!PASSWORD_POLICY_REGEX.test(ADMIN_PASSWORD)) {
    console.warn('[TaskFlow Seed Warning] ADMIN_PASSWORD does not meet password strength rules; admin seed skipped.');
    return;
  }

  const hashedPassword = await bcrypt.hash(ADMIN_PASSWORD, BCRYPT_ROUNDS);
  await User.create({
    name: ADMIN_NAME,
    email: ADMIN_EMAIL,
    password: hashedPassword,
    role: 'admin',
    isVerified: true,
  });
  console.log(`[TaskFlow] Seeded initial admin account for ${ADMIN_EMAIL}`);
}

async function connectDatabase() {
  if (!MONGO_URI) {
    mongoConnected = false;
    mongoLastError = 'MONGO_URI is not set';
    return false;
  }

  try {
    mongoose.set('strictQuery', true);
    await mongoose.connect(MONGO_URI, {
      serverSelectionTimeoutMS: 10000,
    });
    mongoConnected = true;
    mongoLastError = null;
    console.log('[TaskFlow] Connected to MongoDB successfully.');
    await seedAdminAccount();
    return true;
  } catch (err) {
    mongoConnected = false;
    mongoLastError = err.message;
    console.error('[TaskFlow] MongoDB connection failed:', err.message);
    return false;
  }
}

mongoose.connection.on('disconnected', () => {
  mongoConnected = false;
});
mongoose.connection.on('connected', () => {
  mongoConnected = true;
  mongoLastError = null;
});

/* ==========================================================================
   9. AUTH CONTROLLERS & ROUTES
   ========================================================================== */

// GET /api/auth/captcha
app.get(
  '/api/auth/captcha',
  authUtilityLimiter,
  requireDatabase,
  asyncHandler(async (_req, res) => {
    const captcha = svgCaptcha.create({
      size: 6,
      ignoreChars: '0o1ilIO',
      noise: 2,
      color: true,
      background: '#f1f5f9',
      width: 190,
      height: 54,
      fontSize: 44,
    });

    const captchaId = crypto.randomUUID();
    const answerHash = hashWithSecret(captcha.text.toLowerCase(), OTP_SECRET);

    await Captcha.create({
      captchaId,
      answerHash,
      expiresAt: new Date(Date.now() + CAPTCHA_TTL_MS),
    });

    return sendSuccess(res, 200, 'CAPTCHA generated.', {
      captchaId,
      svg: captcha.data,
      expiresInSeconds: Math.floor(CAPTCHA_TTL_MS / 1000),
    });
  })
);

// POST /api/auth/register
app.post(
  '/api/auth/register',
  authStrictLimiter,
  requireDatabase,
  [
    body('name')
      .trim()
      .isLength({ min: 2, max: 80 })
      .withMessage('Name must be between 2 and 80 characters.'),
    body('email')
      .trim()
      .isEmail()
      .withMessage('Please provide a valid email address.')
      .normalizeEmail({ gmail_remove_dots: false }),
    strongPasswordRule('password'),
    body('confirmPassword').custom((val, { req }) => {
      if (val !== req.body.password) {
        throw new Error('Passwords do not match.');
      }
      return true;
    }),
    body('captchaId').isString().notEmpty().withMessage('CAPTCHA ID is required.'),
    body('captchaAnswer').isString().notEmpty().withMessage('CAPTCHA answer is required.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const { name, email, password, captchaId, captchaAnswer } = req.body;

    // 1. Validate CAPTCHA server-side (single-use)
    await verifyAndConsumeCaptcha(captchaId, captchaAnswer);

    // 2. Check email uniqueness (never trust role from request body)
    const normalizedEmail = String(email).toLowerCase().trim();
    const existing = await User.findOne({ email: normalizedEmail });
    if (existing) {
      if (!existing.isVerified) {
        // Allow re-registering an unverified account by refreshing password + OTP
        throw new AppError(
          'An unverified account already exists with this email. Please verify your email or request a new OTP.',
          409
        );
      }
      throw new AppError('An account with this email already exists.', 409);
    }

    // 3. Hash password and create inactive member user
    const hashedPassword = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const user = await User.create({
      name: name.trim(),
      email: normalizedEmail,
      password: hashedPassword,
      role: 'member', // Always enforced server-side
      isVerified: false,
    });

    // 4. Generate, hash, store and send 6-digit OTP
    const otpMeta = await issueOTPForUser(user, 'registration');

    return sendSuccess(
      res,
      201,
      otpMeta.delivery === 'console'
        ? 'Account created. SMTP is not configured in dev mode — check the server console for your 6-digit OTP.'
        : 'Account created. A 6-digit verification code has been sent to your email.',
      {
        email: user.email,
        purpose: 'registration',
        ...otpMeta,
      }
    );
  })
);

// POST /api/auth/verify-email
app.post(
  '/api/auth/verify-email',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('otp')
      .trim()
      .matches(/^\d{6}$/)
      .withMessage('OTP must be a 6-digit number.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const otpInput = String(req.body.otp).trim();

    const user = await User.findOne({ email });
    if (!user) {
      throw new AppError('Invalid or expired verification code.', 400);
    }

    if (user.isVerified) {
      return sendSuccess(res, 200, 'Email is already verified. You can sign in now.', {
        email: user.email,
      });
    }

    const otpDoc = await OTP.findOne({
      userId: user._id,
      purpose: 'registration',
      usedAt: null,
    }).sort({ createdAt: -1 });

    if (!otpDoc || otpDoc.expiresAt < new Date()) {
      throw new AppError('Verification code has expired. Please request a new OTP.', 400);
    }

    if (otpDoc.attempts >= otpDoc.maxAttempts) {
      await OTP.deleteOne({ _id: otpDoc._id });
      throw new AppError('Maximum attempts reached. Please request a new verification code.', 429);
    }

    const submittedHash = hashWithSecret(otpInput, OTP_SECRET);
    if (!safeEqualHex(otpDoc.hashedOTP, submittedHash)) {
      otpDoc.attempts += 1;
      const remaining = otpDoc.maxAttempts - otpDoc.attempts;
      if (remaining <= 0) {
        await OTP.deleteOne({ _id: otpDoc._id });
        throw new AppError('Incorrect code. Maximum attempts reached — please request a new OTP.', 400);
      }
      await otpDoc.save();
      throw new AppError(`Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`, 400);
    }

    // Single-use invalidation & activate account
    await OTP.deleteMany({ userId: user._id, purpose: 'registration' });
    user.isVerified = true;
    await user.save();

    return sendSuccess(res, 200, 'Email verified successfully. You can now sign in.', {
      email: user.email,
      verified: true,
    });
  })
);

// POST /api/auth/resend-otp
app.post(
  '/api/auth/resend-otp',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('purpose')
      .isIn(['registration', 'login', 'password_reset'])
      .withMessage('Invalid OTP purpose.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const purpose = req.body.purpose;

    const user = await User.findOne({ email });
    // Avoid disclosing account existence for login/reset resend requests
    if (!user) {
      return sendSuccess(
        res,
        200,
        'If an eligible account exists for this email, a new verification code has been sent.',
        { resendCooldownSeconds: 60 }
      );
    }

    if (purpose === 'registration' && user.isVerified) {
      return sendSuccess(res, 200, 'This account is already verified. Please sign in.', {
        alreadyVerified: true,
      });
    }

    if ((purpose === 'login' || purpose === 'password_reset') && !user.isVerified) {
      return sendSuccess(
        res,
        200,
        'If an eligible account exists for this email, a new verification code has been sent.',
        { resendCooldownSeconds: 60 }
      );
    }

    const latest = await OTP.findOne({ userId: user._id, purpose }).sort({ createdAt: -1 });
    if (latest && latest.resendAvailableAt > new Date()) {
      const retryAfter = Math.ceil((latest.resendAvailableAt.getTime() - Date.now()) / 1000);
      return res.status(429).json({
        success: false,
        message: `Please wait ${retryAfter} seconds before requesting another OTP.`,
        errors: [],
        retryAfterSeconds: retryAfter,
      });
    }

    const otpMeta = await issueOTPForUser(user, purpose);
    return sendSuccess(
      res,
      200,
      otpMeta.delivery === 'console'
        ? 'A new OTP was generated. Check the server console (SMTP not configured in dev mode).'
        : 'A new 6-digit verification code has been sent to your email.',
      {
        email: user.email,
        purpose,
        ...otpMeta,
      }
    );
  })
);

// POST /api/auth/login (Step 1: validate email + password + captcha, send OTP)
app.post(
  '/api/auth/login',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('password').isString().notEmpty().withMessage('Password is required.'),
    body('captchaId').isString().notEmpty().withMessage('CAPTCHA ID is required.'),
    body('captchaAnswer').isString().notEmpty().withMessage('CAPTCHA answer is required.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const { password, captchaId, captchaAnswer } = req.body;

    // 1. Verify server-side CAPTCHA first
    await verifyAndConsumeCaptcha(captchaId, captchaAnswer);

    // 2. Load user with password hash (generic error to avoid email enumeration)
    const user = await User.findOne({ email }).select('+password');
    if (!user) {
      // Spend equivalent CPU time to reduce timing side-channel
      await bcrypt.compare(password, DUMMY_PASSWORD_HASH);
      throw new AppError('Invalid email or password.', 401);
    }

    // 3. Check 15-minute account lock
    if (user.accountLockedUntil && user.accountLockedUntil > new Date()) {
      const minutesLeft = Math.ceil((user.accountLockedUntil.getTime() - Date.now()) / 60000);
      throw new AppError(
        `Account temporarily locked due to multiple failed attempts. Try again in ${minutesLeft} minute${minutesLeft === 1 ? '' : 's'}.`,
        423
      );
    }

    // 4. Verify password
    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      user.failedLoginAttempts += 1;
      if (user.failedLoginAttempts >= MAX_FAILED_LOGINS) {
        user.accountLockedUntil = new Date(Date.now() + ACCOUNT_LOCK_MS);
        user.failedLoginAttempts = 0;
        await user.save();
        throw new AppError(
          'Invalid email or password. Account has been locked for 15 minutes after 5 failed attempts.',
          423
        );
      }
      await user.save();
      throw new AppError('Invalid email or password.', 401);
    }

    // 5. Require email verification before login OTP
    if (!user.isVerified) {
      throw new AppError(
        'Please verify your email address before signing in. You can enter or resend your verification OTP.',
        403,
        [{ field: 'email', message: 'EMAIL_NOT_VERIFIED' }]
      );
    }

    // Reset failed login counter upon valid password verification
    user.failedLoginAttempts = 0;
    user.accountLockedUntil = null;
    await user.save();

    // 6. Issue 6-digit login OTP
    const otpMeta = await issueOTPForUser(user, 'login');

    return sendSuccess(
      res,
      200,
      otpMeta.delivery === 'console'
        ? 'Credentials verified. SMTP is not configured in dev mode — check the server console for your login OTP.'
        : 'Credentials verified. A 6-digit login code has been sent to your email.',
      {
        email: user.email,
        purpose: 'login',
        requiresOtp: true,
        ...otpMeta,
      }
    );
  })
);

// POST /api/auth/verify-login (Step 2: verify OTP, issue access token + refresh cookie)
app.post(
  '/api/auth/verify-login',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('otp')
      .trim()
      .matches(/^\d{6}$/)
      .withMessage('OTP must be a 6-digit number.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const otpInput = String(req.body.otp).trim();

    const user = await User.findOne({ email });
    if (!user || !user.isVerified) {
      throw new AppError('Invalid or expired verification code.', 401);
    }

    const otpDoc = await OTP.findOne({
      userId: user._id,
      purpose: 'login',
      usedAt: null,
    }).sort({ createdAt: -1 });

    if (!otpDoc || otpDoc.expiresAt < new Date()) {
      throw new AppError('Verification code has expired. Please sign in again or request a new OTP.', 401);
    }

    if (otpDoc.attempts >= otpDoc.maxAttempts) {
      await OTP.deleteOne({ _id: otpDoc._id });
      throw new AppError('Maximum attempts reached. Please request a new login OTP.', 429);
    }

    const submittedHash = hashWithSecret(otpInput, OTP_SECRET);
    if (!safeEqualHex(otpDoc.hashedOTP, submittedHash)) {
      otpDoc.attempts += 1;
      const remaining = otpDoc.maxAttempts - otpDoc.attempts;
      if (remaining <= 0) {
        await OTP.deleteOne({ _id: otpDoc._id });
        throw new AppError('Incorrect code. Maximum attempts reached — please request a new OTP.', 401);
      }
      await otpDoc.save();
      throw new AppError(`Incorrect verification code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`, 401);
    }

    // Consume OTP & issue tokens
    await OTP.deleteMany({ userId: user._id, purpose: 'login' });

    const accessToken = signAccessToken(user);
    await createAndPersistRefreshSession(user, req, res);

    return sendSuccess(res, 200, 'Signed in successfully.', {
      accessToken,
      user: serializeUser(user),
    });
  })
);

// POST /api/auth/refresh (Rotate refresh token + reuse detection)
app.post(
  '/api/auth/refresh',
  authUtilityLimiter,
  verifyCookieCsrf,
  requireDatabase,
  asyncHandler(async (req, res) => {
    const incomingToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!incomingToken || typeof incomingToken !== 'string') {
      clearRefreshCookie(req, res);
      throw new AppError('Refresh token missing.', 401);
    }

    let payload;
    try {
      payload = jwt.verify(incomingToken, REFRESH_TOKEN_SECRET);
    } catch {
      clearRefreshCookie(req, res);
      throw new AppError('Refresh token is invalid or expired.', 401);
    }

    if (payload.type !== 'refresh' || !payload.sub || !mongoose.Types.ObjectId.isValid(payload.sub)) {
      clearRefreshCookie(req, res);
      throw new AppError('Invalid refresh token payload.', 401);
    }

    const incomingHash = hashToken(incomingToken);
    const storedToken = await RefreshToken.findOne({ tokenHash: incomingHash });

    // Reuse detection: if token was already rotated/revoked or missing despite valid JWT signature,
    // revoke ALL sessions for this user immediately.
    if (!storedToken || storedToken.revokedAt !== null) {
      await revokeAllUserSessions(payload.sub);
      clearRefreshCookie(req, res);
      throw new AppError('Session revoked due to security check. Please sign in again.', 401);
    }

    if (storedToken.expiresAt < new Date()) {
      storedToken.revokedAt = new Date();
      await storedToken.save();
      clearRefreshCookie(req, res);
      throw new AppError('Refresh token expired. Please sign in again.', 401);
    }

    const user = await User.findById(storedToken.userId);
    if (!user || !user.isVerified) {
      await revokeAllUserSessions(storedToken.userId);
      clearRefreshCookie(req, res);
      throw new AppError('User account not found or inactive.', 401);
    }

    // Rotate atomically: mark old token revoked before issuing replacement
    const revoked = await RefreshToken.findOneAndUpdate(
      { _id: storedToken._id, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true }
    );

    if (!revoked) {
      // Concurrent reuse attempt detected
      await revokeAllUserSessions(storedToken.userId);
      clearRefreshCookie(req, res);
      throw new AppError('Session rotated concurrently. Please sign in again.', 401);
    }

    const newAccessToken = signAccessToken(user);
    await createAndPersistRefreshSession(user, req, res);

    return sendSuccess(res, 200, 'Token refreshed.', {
      accessToken: newAccessToken,
      user: serializeUser(user),
    });
  })
);

// POST /api/auth/logout
app.post(
  '/api/auth/logout',
  authUtilityLimiter,
  verifyCookieCsrf,
  asyncHandler(async (req, res) => {
    const incomingToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (incomingToken && mongoConnected) {
      const tokenHash = hashToken(incomingToken);
      await RefreshToken.deleteOne({ tokenHash });
    }
    clearRefreshCookie(req, res);
    return sendSuccess(res, 200, 'Logged out successfully.');
  })
);

// POST /api/auth/logout-all (Bonus: revoke all sessions across devices)
app.post(
  '/api/auth/logout-all',
  authUtilityLimiter,
  verifyCookieCsrf,
  requireDatabase,
  requireAuth,
  asyncHandler(async (req, res) => {
    await revokeAllUserSessions(req.user._id);
    clearRefreshCookie(req, res);
    return sendSuccess(res, 200, 'Logged out from all devices.');
  })
);

// POST /api/auth/forgot-password (Bonus: email OTP password reset)
app.post(
  '/api/auth/forgot-password',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('captchaId').isString().notEmpty().withMessage('CAPTCHA ID is required.'),
    body('captchaAnswer').isString().notEmpty().withMessage('CAPTCHA answer is required.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const { captchaId, captchaAnswer } = req.body;

    await verifyAndConsumeCaptcha(captchaId, captchaAnswer);

    const user = await User.findOne({ email });
    let delivery = 'email';
    if (user && user.isVerified) {
      const meta = await issueOTPForUser(user, 'password_reset');
      delivery = meta.delivery;
    }

    return sendSuccess(
      res,
      200,
      delivery === 'console'
        ? 'If an account matches that email, a reset OTP was logged to the server console.'
        : 'If an account matches that email, a 6-digit password reset code has been sent.',
      { email, purpose: 'password_reset', delivery, resendCooldownSeconds: 60 }
    );
  })
);

// POST /api/auth/reset-password (Bonus: verify reset OTP, set new password, revoke all sessions)
app.post(
  '/api/auth/reset-password',
  authStrictLimiter,
  requireDatabase,
  [
    body('email')
      .trim()
      .isEmail()
      .withMessage('Valid email is required.')
      .normalizeEmail({ gmail_remove_dots: false }),
    body('otp')
      .trim()
      .matches(/^\d{6}$/)
      .withMessage('OTP must be a 6-digit number.'),
    strongPasswordRule('newPassword'),
    body('confirmPassword').custom((val, { req }) => {
      if (val !== req.body.newPassword) {
        throw new Error('Passwords do not match.');
      }
      return true;
    }),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const email = String(req.body.email).toLowerCase().trim();
    const { otp, newPassword } = req.body;

    const user = await User.findOne({ email });
    if (!user || !user.isVerified) {
      throw new AppError('Invalid or expired verification code.', 400);
    }

    const otpDoc = await OTP.findOne({
      userId: user._id,
      purpose: 'password_reset',
      usedAt: null,
    }).sort({ createdAt: -1 });

    if (!otpDoc || otpDoc.expiresAt < new Date()) {
      throw new AppError('Reset code has expired. Please request a new code.', 400);
    }

    if (otpDoc.attempts >= otpDoc.maxAttempts) {
      await OTP.deleteOne({ _id: otpDoc._id });
      throw new AppError('Maximum attempts reached. Please request a new reset code.', 429);
    }

    const submittedHash = hashWithSecret(String(otp).trim(), OTP_SECRET);
    if (!safeEqualHex(otpDoc.hashedOTP, submittedHash)) {
      otpDoc.attempts += 1;
      const remaining = otpDoc.maxAttempts - otpDoc.attempts;
      if (remaining <= 0) {
        await OTP.deleteOne({ _id: otpDoc._id });
        throw new AppError('Incorrect code. Maximum attempts reached — please request a new code.', 400);
      }
      await otpDoc.save();
      throw new AppError(`Incorrect code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`, 400);
    }

    await OTP.deleteMany({ userId: user._id, purpose: 'password_reset' });
    user.password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    user.failedLoginAttempts = 0;
    user.accountLockedUntil = null;
    await user.save();

    // Revoke every existing session for security
    await revokeAllUserSessions(user._id);
    clearRefreshCookie(req, res);

    return sendSuccess(res, 200, 'Password reset successfully. Please sign in with your new password.');
  })
);

/* ==========================================================================
   10. USER PROFILE & ADMIN USER LIST ROUTES
   ========================================================================== */

// GET /api/users/me
app.get(
  '/api/users/me',
  requireDatabase,
  requireAuth,
  asyncHandler(async (req, res) => {
    return sendSuccess(res, 200, 'Profile fetched.', serializeUser(req.user));
  })
);

// PATCH /api/users/me (update name only; never role/email/isVerified)
app.patch(
  '/api/users/me',
  requireDatabase,
  requireAuth,
  [
    body('name')
      .trim()
      .isLength({ min: 2, max: 80 })
      .withMessage('Name must be between 2 and 80 characters.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    req.user.name = req.body.name.trim();
    await req.user.save();
    return sendSuccess(res, 200, 'Profile updated successfully.', serializeUser(req.user));
  })
);

// PATCH /api/users/me/password (require current password, revoke all other sessions)
app.patch(
  '/api/users/me/password',
  requireDatabase,
  requireAuth,
  [
    body('currentPassword').isString().notEmpty().withMessage('Current password is required.'),
    strongPasswordRule('newPassword'),
    body('confirmPassword').custom((val, { req }) => {
      if (val !== req.body.newPassword) {
        throw new Error('New passwords do not match.');
      }
      return true;
    }),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = req.body;
    const userWithPassword = await User.findById(req.user._id).select('+password');

    const matches = await bcrypt.compare(currentPassword, userWithPassword.password);
    if (!matches) {
      throw new AppError('Current password is incorrect.', 400, [
        { field: 'currentPassword', message: 'Current password is incorrect.' },
      ]);
    }

    if (currentPassword === newPassword) {
      throw new AppError('New password must be different from your current password.', 400, [
        { field: 'newPassword', message: 'Choose a password different from the current one.' },
      ]);
    }

    userWithPassword.password = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    await userWithPassword.save();

    // Keep the current browser's refresh token active while revoking every other session.
    const currentCookieToken = req.cookies?.[REFRESH_COOKIE_NAME];
    const currentHash = currentCookieToken ? hashToken(currentCookieToken) : null;

    const filter = currentHash
      ? { userId: req.user._id, revokedAt: null, tokenHash: { $ne: currentHash } }
      : { userId: req.user._id, revokedAt: null };

    const revokeResult = await RefreshToken.updateMany(filter, {
      $set: { revokedAt: new Date() },
    });

    return sendSuccess(res, 200, 'Password changed successfully. Other active sessions have been revoked.', {
      revokedSessions: revokeResult.modifiedCount || 0,
    });
  })
);

// GET /api/users (Admin only — list users for task assignment & user management)
app.get(
  '/api/users',
  requireDatabase,
  requireAuth,
  requireRole('admin'),
  asyncHandler(async (_req, res) => {
    const users = await User.find({})
      .select('name email role isVerified createdAt updatedAt')
      .sort({ createdAt: -1 })
      .lean();

    return sendSuccess(
      res,
      200,
      'Users fetched.',
      users.map((u) => serializeUser(u))
    );
  })
);

/* ==========================================================================
   11. TASK CRUD, RBAC & AGGREGATION STATS ROUTES
   ========================================================================== */

function buildTaskScopeFilter(user) {
  if (user.role === 'admin') return {};
  return {
    $or: [{ assignee: user._id }, { createdBy: user._id }],
  };
}

async function createTaskAssignmentNotification({ assigneeId, actor, taskId, taskTitle, session }) {
  if (String(assigneeId) === String(actor._id)) {
    return null;
  }
  const message = `${actor.name} assigned you the task "${taskTitle}".`;
  const docs = await Notification.create(
    [
      {
        userId: assigneeId,
        taskId,
        message,
        isRead: false,
      },
    ],
    session ? { session } : {}
  );
  return docs[0];
}

// Helper to run optional MongoDB transaction with graceful fallback for non-replica-set MongoDB.
async function runWithOptionalTransaction(work) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await work(session);
    });
    return result;
  } catch (err) {
    // Standalone MongoDB instances return code 20 / message about replica sets
    const msg = String(err.message || '');
    if (
      err.code === 20 ||
      msg.includes('Transaction numbers are only allowed on a replica set') ||
      msg.includes('does not support transactions')
    ) {
      return work(null);
    }
    throw err;
  } finally {
    await session.endSession();
  }
}

// GET /api/tasks/stats (Must be defined BEFORE /api/tasks/:id)
app.get(
  '/api/tasks/stats',
  requireDatabase,
  requireAuth,
  asyncHandler(async (req, res) => {
    const scope = buildTaskScopeFilter(req.user);
    const startOfToday = getStartOfTodayUTC();

    const [stats] = await Task.aggregate([
      { $match: scope },
      {
        $group: {
          _id: null,
          total: { $sum: 1 },
          todo: {
            $sum: { $cond: [{ $eq: ['$status', 'todo'] }, 1, 0] },
          },
          in_progress: {
            $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] },
          },
          done: {
            $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] },
          },
          overdue: {
            $sum: {
              $cond: [
                {
                  $and: [
                    { $ne: ['$status', 'done'] },
                    { $ne: ['$dueDate', null] },
                    { $lt: ['$dueDate', startOfToday] },
                  ],
                },
                1,
                0,
              ],
            },
          },
        },
      },
      {
        $project: {
          _id: 0,
          total: 1,
          todo: 1,
          in_progress: 1,
          done: 1,
          overdue: 1,
        },
      },
    ]);

    return sendSuccess(res, 200, 'Dashboard statistics fetched.', {
      total: stats?.total || 0,
      todo: stats?.todo || 0,
      in_progress: stats?.in_progress || 0,
      done: stats?.done || 0,
      overdue: stats?.overdue || 0,
    });
  })
);

// GET /api/tasks (Server-side pagination, search, status/priority filter, sort)
app.get(
  '/api/tasks',
  requireDatabase,
  requireAuth,
  [
    query('page').optional().isInt({ min: 1 }).withMessage('Page must be a positive integer.'),
    query('limit').optional().isInt({ min: 1, max: 100 }).withMessage('Limit must be between 1 and 100.'),
    query('search').optional().isString().isLength({ max: 100 }),
    query('status').optional().isIn(['', 'todo', 'in_progress', 'done']),
    query('priority').optional().isIn(['', 'low', 'medium', 'high']),
    query('sort').optional().isIn(['dueDate_asc', 'dueDate_desc', 'createdAt_asc', 'createdAt_desc']),
    query('overdueOnly').optional().isIn(['true', 'false', '']),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const page = Number(req.query.page) || 1;
    const limit = Number(req.query.limit) || 10;
    const skip = (page - 1) * limit;
    const search = String(req.query.search || '').trim();
    const status = String(req.query.status || '').trim();
    const priority = String(req.query.priority || '').trim();
    const sortKey = String(req.query.sort || 'createdAt_desc').trim();
    const overdueOnly = req.query.overdueOnly === 'true';

    const andConditions = [];
    const scope = buildTaskScopeFilter(req.user);
    if (Object.keys(scope).length > 0) {
      andConditions.push(scope);
    }

    if (search) {
      andConditions.push({ title: { $regex: escapeRegExp(search), $options: 'i' } });
    }
    if (status) {
      andConditions.push({ status });
    }
    if (priority) {
      andConditions.push({ priority });
    }
    if (overdueOnly) {
      andConditions.push({
        status: { $ne: 'done' },
        dueDate: { $ne: null, $lt: getStartOfTodayUTC() },
      });
    }

    const filter = andConditions.length > 0 ? { $and: andConditions } : {};

    const sortMap = {
      dueDate_asc: { dueDate: 1, createdAt: -1 },
      dueDate_desc: { dueDate: -1, createdAt: -1 },
      createdAt_asc: { createdAt: 1 },
      createdAt_desc: { createdAt: -1 },
    };
    const sort = sortMap[sortKey] || sortMap.createdAt_desc;

    const [tasks, total] = await Promise.all([
      Task.find(filter)
        .populate('assignee', 'name email role')
        .populate('createdBy', 'name email role')
        .sort(sort)
        .skip(skip)
        .limit(limit)
        .lean(),
      Task.countDocuments(filter),
    ]);

    return sendSuccess(
      res,
      200,
      'Tasks fetched.',
      tasks.map((t) => serializeTask(t)),
      {
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / limit)),
        },
      }
    );
  })
);

// POST /api/tasks
app.post(
  '/api/tasks',
  requireDatabase,
  requireAuth,
  [
    body('title')
      .trim()
      .isLength({ min: 3, max: 100 })
      .withMessage('Title must be between 3 and 100 characters.'),
    body('description')
      .optional({ values: 'falsy' })
      .isString()
      .trim()
      .isLength({ max: 1000 })
      .withMessage('Description cannot exceed 1000 characters.'),
    body('status').optional().isIn(['todo', 'in_progress', 'done']).withMessage('Invalid status.'),
    body('priority').optional().isIn(['low', 'medium', 'high']).withMessage('Invalid priority.'),
    body('dueDate')
      .optional({ nullable: true, checkFalsy: true })
      .isISO8601()
      .withMessage('Due date must be a valid date.'),
    body('assignee')
      .optional({ nullable: true, checkFalsy: true })
      .custom((val) => mongoose.Types.ObjectId.isValid(String(val)))
      .withMessage('Invalid assignee ID.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const { title, description = '', status = 'todo', priority = 'medium', dueDate, assignee } = req.body;

    // Validate dueDate is not in the past when created
    let parsedDueDate = null;
    if (dueDate) {
      parsedDueDate = normalizeStartOfDayUTC(dueDate);
      if (!parsedDueDate) {
        throw new AppError('Due date must be a valid date.', 400, [
          { field: 'dueDate', message: 'Invalid due date.' },
        ]);
      }
      if (parsedDueDate < getStartOfTodayUTC()) {
        throw new AppError('Due date cannot be in the past.', 400, [
          { field: 'dueDate', message: 'Due date cannot be in the past.' },
        ]);
      }
    }

    // RBAC: Members can ONLY assign new tasks to themselves; Admins can assign to anyone.
    let targetAssigneeId;
    if (req.user.role === 'admin') {
      targetAssigneeId = assignee ? String(assignee) : String(req.user._id);
    } else {
      if (assignee && String(assignee) !== String(req.user._id)) {
        throw new AppError('Members can only assign tasks to themselves.', 403, [
          { field: 'assignee', message: 'Members can only assign tasks to themselves.' },
        ]);
      }
      targetAssigneeId = String(req.user._id);
    }

    const assigneeUser = await User.findById(targetAssigneeId).select('name email role isVerified');
    if (!assigneeUser || !assigneeUser.isVerified) {
      throw new AppError('Selected assignee does not exist or is not verified.', 404, [
        { field: 'assignee', message: 'Assignee not found.' },
      ]);
    }

    const createdTask = await runWithOptionalTransaction(async (session) => {
      const [task] = await Task.create(
        [
          {
            title: title.trim(),
            description: String(description || '').trim(),
            status,
            priority,
            dueDate: parsedDueDate,
            assignee: assigneeUser._id,
            createdBy: req.user._id, // ALWAYS derived from verified JWT
          },
        ],
        session ? { session } : {}
      );

      await createTaskAssignmentNotification({
        assigneeId: assigneeUser._id,
        actor: req.user,
        taskId: task._id,
        taskTitle: task.title,
        session,
      });

      return task;
    });

    const populated = await Task.findById(createdTask._id)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .lean();

    return sendSuccess(res, 201, 'Task created successfully.', serializeTask(populated));
  })
);

// GET /api/tasks/:id
app.get(
  '/api/tasks/:id',
  requireDatabase,
  requireAuth,
  [objectIdParam('id')],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const task = await Task.findById(req.params.id)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .lean();

    if (!task) {
      throw new AppError('Task not found.', 404);
    }

    const isOwner = String(task.createdBy?._id || task.createdBy) === String(req.user._id);
    const isAssignee = String(task.assignee?._id || task.assignee) === String(req.user._id);

    if (req.user.role !== 'admin' && !isOwner && !isAssignee) {
      throw new AppError('You do not have permission to view this task.', 403);
    }

    return sendSuccess(res, 200, 'Task fetched.', serializeTask(task));
  })
);

// PATCH /api/tasks/:id
app.patch(
  '/api/tasks/:id',
  requireDatabase,
  requireAuth,
  [
    objectIdParam('id'),
    body('title')
      .optional()
      .trim()
      .isLength({ min: 3, max: 100 })
      .withMessage('Title must be between 3 and 100 characters.'),
    body('description')
      .optional({ values: 'null' })
      .isString()
      .trim()
      .isLength({ max: 1000 })
      .withMessage('Description cannot exceed 1000 characters.'),
    body('status').optional().isIn(['todo', 'in_progress', 'done']).withMessage('Invalid status.'),
    body('priority').optional().isIn(['low', 'medium', 'high']).withMessage('Invalid priority.'),
    body('dueDate')
      .optional({ nullable: true })
      .custom((val) => {
        if (val === null || val === '') return true;
        return !Number.isNaN(new Date(val).getTime());
      })
      .withMessage('Due date must be a valid date.'),
    body('assignee')
      .optional()
      .custom((val) => mongoose.Types.ObjectId.isValid(String(val)))
      .withMessage('Invalid assignee ID.'),
  ],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const task = await Task.findById(req.params.id);
    if (!task) {
      throw new AppError('Task not found.', 404);
    }

    const isAdmin = req.user.role === 'admin';
    const isCreator = String(task.createdBy) === String(req.user._id);
    const isAssignee = String(task.assignee) === String(req.user._id);

    if (!isAdmin && !isCreator && !isAssignee) {
      throw new AppError('You do not have permission to update this task.', 403);
    }

    const allowedKeys = ['title', 'description', 'status', 'priority', 'dueDate', 'assignee'];
    const sentKeys = allowedKeys.filter((k) => Object.prototype.hasOwnProperty.call(req.body, k));

    if (sentKeys.length === 0) {
      throw new AppError('No valid fields provided for update.', 400);
    }

    // RBAC Rule: Members who are ONLY assigned (did not create the task) may update `status` ONLY.
    if (!isAdmin && !isCreator && isAssignee) {
      const forbiddenKeys = sentKeys.filter((k) => k !== 'status');
      if (forbiddenKeys.length > 0) {
        throw new AppError(
          'Assigned members can only update task status on tasks created by others.',
          403
        );
      }
    }

    // RBAC Rule: Members who created a task cannot reassign it to another user.
    if (!isAdmin && isCreator && Object.prototype.hasOwnProperty.call(req.body, 'assignee')) {
      if (String(req.body.assignee) !== String(req.user._id)) {
        throw new AppError('Members can only assign tasks to themselves.', 403);
      }
    }

    const previousAssigneeId = String(task.assignee);
    let nextAssigneeUser = null;

    if (Object.prototype.hasOwnProperty.call(req.body, 'assignee')) {
      nextAssigneeUser = await User.findById(req.body.assignee).select('name email role isVerified');
      if (!nextAssigneeUser || !nextAssigneeUser.isVerified) {
        throw new AppError('Selected assignee does not exist or is not verified.', 404);
      }
    }

    await runWithOptionalTransaction(async (session) => {
      if (Object.prototype.hasOwnProperty.call(req.body, 'title')) {
        task.title = req.body.title.trim();
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'description')) {
        task.description = String(req.body.description || '').trim();
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'status')) {
        task.status = req.body.status;
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'priority')) {
        task.priority = req.body.priority;
      }
      if (Object.prototype.hasOwnProperty.call(req.body, 'dueDate')) {
        task.dueDate = req.body.dueDate ? normalizeStartOfDayUTC(req.body.dueDate) : null;
      }
      if (nextAssigneeUser) {
        task.assignee = nextAssigneeUser._id;
      }

      await task.save(session ? { session } : {});

      if (nextAssigneeUser && String(nextAssigneeUser._id) !== previousAssigneeId) {
        await createTaskAssignmentNotification({
          assigneeId: nextAssigneeUser._id,
          actor: req.user,
          taskId: task._id,
          taskTitle: task.title,
          session,
        });
      }
    });

    const populated = await Task.findById(task._id)
      .populate('assignee', 'name email role')
      .populate('createdBy', 'name email role')
      .lean();

    return sendSuccess(res, 200, 'Task updated successfully.', serializeTask(populated));
  })
);

// DELETE /api/tasks/:id
app.delete(
  '/api/tasks/:id',
  requireDatabase,
  requireAuth,
  [objectIdParam('id')],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const task = await Task.findById(req.params.id);
    if (!task) {
      throw new AppError('Task not found.', 404);
    }

    const isAdmin = req.user.role === 'admin';
    const isCreator = String(task.createdBy) === String(req.user._id);

    if (!isAdmin && !isCreator) {
      throw new AppError('You do not have permission to delete this task.', 403);
    }

    await Task.deleteOne({ _id: task._id });
    await Notification.deleteMany({ taskId: task._id });

    return sendSuccess(res, 200, 'Task deleted successfully.', { id: String(task._id) });
  })
);

/* ==========================================================================
   12. NOTIFICATION ROUTES
   ========================================================================== */

// GET /api/notifications
app.get(
  '/api/notifications',
  requireDatabase,
  requireAuth,
  asyncHandler(async (req, res) => {
    const [notifications, unreadCount] = await Promise.all([
      Notification.find({ userId: req.user._id })
        .sort({ createdAt: -1 })
        .limit(40)
        .lean(),
      Notification.countDocuments({ userId: req.user._id, isRead: false }),
    ]);

    return sendSuccess(
      res,
      200,
      'Notifications fetched.',
      notifications.map((n) => serializeNotification(n)),
      { unreadCount }
    );
  })
);

// PATCH /api/notifications/read-all
app.patch(
  '/api/notifications/read-all',
  requireDatabase,
  requireAuth,
  asyncHandler(async (req, res) => {
    await Notification.updateMany(
      { userId: req.user._id, isRead: false },
      { $set: { isRead: true } }
    );
    return sendSuccess(res, 200, 'All notifications marked as read.', { unreadCount: 0 });
  })
);

// PATCH /api/notifications/:id/read
app.patch(
  '/api/notifications/:id/read',
  requireDatabase,
  requireAuth,
  [objectIdParam('id')],
  handleValidationErrors,
  asyncHandler(async (req, res) => {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user._id },
      { $set: { isRead: true } },
      { new: true }
    ).lean();

    if (!notification) {
      throw new AppError('Notification not found.', 404);
    }

    const unreadCount = await Notification.countDocuments({ userId: req.user._id, isRead: false });

    return sendSuccess(res, 200, 'Notification marked as read.', serializeNotification(notification), {
      unreadCount,
    });
  })
);

/* ==========================================================================
   13. HEALTH CHECK & FRONTEND SERVING
   ========================================================================== */

app.get('/api/health', (_req, res) => {
  return sendSuccess(res, 200, 'TaskFlow API health check.', {
    status: mongoConnected ? 'ready' : 'setup_required',
    databaseConnected: mongoConnected,
    databaseError: mongoConnected ? null : mongoLastError,
    emailDelivery: emailConfigured ? 'smtp' : IS_PRODUCTION ? 'unconfigured' : 'console_fallback',
    adminSeedConfigured: Boolean(ADMIN_EMAIL && ADMIN_PASSWORD),
    missingEnv: missingEnvVars,
    nodeVersion: process.version,
  });
});

// Unknown /api/* routes return JSON 404
app.use('/api/*', (_req, res) => {
  return res.status(404).json({
    success: false,
    message: 'API endpoint not found.',
    errors: [],
  });
});

async function setupFrontendServing() {
  const frontendRoot = path.resolve(__dirname, '..', 'frontend');
  const frontendDist = path.join(frontendRoot, 'dist');
  const rootDist = path.resolve(__dirname, '..', 'dist');

  if (VITE_DEV && fs.existsSync(frontendRoot)) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      configFile: path.join(frontendRoot, 'vite.config.js'),
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
    app.use('*', async (req, res, next) => {
      try {
        const indexHtml = fs.readFileSync(path.join(frontendRoot, 'index.html'), 'utf-8');
        const template = await vite.transformIndexHtml(req.originalUrl, indexHtml);
        res.status(200).set({ 'Content-Type': 'text/html' }).end(template);
      } catch (err) {
        vite.ssrFixStacktrace(err);
        next(err);
      }
    });
    console.log('[TaskFlow] Mounted Vite dev middleware for frontend/.');
    return;
  }

  const staticDir = fs.existsSync(frontendDist)
    ? frontendDist
    : fs.existsSync(rootDist)
      ? rootDist
      : null;

  if (staticDir) {
    app.use(express.static(staticDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(staticDir, 'index.html'));
    });
    console.log(`[TaskFlow] Serving static frontend from ${path.basename(staticDir)}/.`);
  }
}

/* ==========================================================================
   14. CENTRALIZED ERROR-HANDLING MIDDLEWARE
   ========================================================================== */

app.use((err, _req, res, _next) => {
  // Operational application errors
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      message: err.message,
      errors: err.errors || [],
    });
  }

  // Mongoose duplicate key error
  if (err && err.code === 11000) {
    const field = Object.keys(err.keyPattern || {})[0] || 'field';
    return res.status(409).json({
      success: false,
      message: `A record with that ${field} already exists.`,
      errors: [{ field, message: `Duplicate value for ${field}.` }],
    });
  }

  // Mongoose validation error
  if (err && err.name === 'ValidationError') {
    const errors = Object.values(err.errors || {}).map((e) => ({
      field: e.path || 'general',
      message: e.message,
    }));
    return res.status(422).json({
      success: false,
      message: errors[0]?.message || 'Validation failed.',
      errors,
    });
  }

  // Mongoose invalid ObjectId cast error
  if (err && err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: 'Invalid identifier format.',
      errors: [],
    });
  }

  // Malformed JSON request body
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({
      success: false,
      message: 'Invalid JSON request payload.',
      errors: [],
    });
  }

  console.error('[TaskFlow Unhandled Error]', err);
  return res.status(500).json({
    success: false,
    message: IS_PRODUCTION ? 'An unexpected server error occurred.' : err.message || 'Internal server error.',
    errors: [],
  });
});

/* ==========================================================================
   15. SERVER BOOTSTRAP & GRACEFUL SHUTDOWN
   ========================================================================== */

async function startServer() {
  DUMMY_PASSWORD_HASH = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), BCRYPT_ROUNDS);
  const connected = await connectDatabase();
  if (!connected && !ALLOW_UNCONFIGURED_BOOT) {
    console.error('[TaskFlow] Exiting because MongoDB connection could not be established.');
    process.exit(1);
  }

  await setupFrontendServing();

  serverInstance = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[TaskFlow] Server listening on http://localhost:${PORT} (${NODE_ENV})`);
    if (missingEnvVars.length > 0) {
      console.warn(
        `[TaskFlow] Notice: Running in setup mode. Configure these env vars in backend/.env or AI Studio Secrets: ${missingEnvVars.join(', ')}`
      );
    }
    if (!emailConfigured && !IS_PRODUCTION) {
      console.log('[TaskFlow] EMAIL_USER/EMAIL_PASS not configured — OTP codes will print to this console.');
    }
  });
}

async function shutdown(signal) {
  console.log(`\n[TaskFlow] Received ${signal}. Shutting down gracefully...`);
  if (serverInstance) {
    await new Promise((resolve) => serverInstance.close(resolve));
  }
  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.close();
  }
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

startServer().catch((err) => {
  console.error('[TaskFlow Fatal Startup Error]', err);
  process.exit(1);
});
