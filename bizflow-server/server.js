import 'dotenv/config';
import path from 'node:path';
import express from 'express';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import connectDB, { disconnectDB } from './config/db.js';
import authRoutes from './routes/authRoutes.js';
import businessRoutes from './routes/businessRoutes.js';
import applicationRoutes from './routes/applicationRoutes.js';
import documentRoutes from './routes/documentRoutes.js';
import approvalRoutes from './routes/approvalRoutes.js';
import officerRoutes from './routes/officerRoutes.js';
import adminRoutes from './routes/adminRoutes.js';
import notificationRoutes from './routes/notificationRoutes.js';
import complianceRoutes from './routes/complianceRoutes.js';
import categoryRoutes from './routes/categoryRoutes.js';
import { notFound, errorHandler } from './middleware/errorMiddleware.js';
import { validateEnv, getAllowedOrigins, parseTrustProxy } from './config/env.js';

const isTest = process.env.NODE_ENV === 'test';

const app = express();
app.disable('x-powered-by');
app.set('query parser', 'simple');
app.set('trust proxy', parseTrustProxy(process.env.TRUST_PROXY, process.env.NODE_ENV === 'production'));

const allowedOrigins = getAllowedOrigins();

app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(compression());
app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) return callback(null, true);
    const error = new Error('Request origin is not allowed.');
    error.statusCode = 403;
    return callback(error);
  },
  credentials: true,
}));
app.use(cookieParser());
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.API_RATE_LIMIT_MAX) || 1000,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => isTest,
});
const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: Number(process.env.AUTH_RATE_LIMIT_MAX) || 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: 'Too many authentication attempts. Please try again later.' },
  skip: () => isTest,
});

app.use('/api', apiLimiter);

// Basic CSRF protection: reject cross-origin state-changing requests from unknown origins.
app.use((req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const origin = req.headers.origin;
  if (!origin) return next();
  if (!allowedOrigins.includes(origin)) {
    res.status(403);
    return next(new Error('Request origin is not allowed.'));
  }
  return next();
});

app.get('/api/health', (req, res) => {
  const databaseConnected = mongoose.connection.readyState === 1;
  res.status(databaseConnected ? 200 : 503).json({
    status: databaseConnected ? 'ok' : 'degraded',
    service: 'bizflow-server',
    database: databaseConnected ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth/login', authLimiter);
app.use('/api/auth/register', authLimiter);
app.use('/api/auth', authRoutes);
app.use('/api/businesses', businessRoutes);
app.use('/api/approvals', approvalRoutes);
app.use('/api/applications', applicationRoutes);
app.use('/api/documents', documentRoutes);
app.use('/api/officer', officerRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/compliance', complianceRoutes);
app.use('/api/categories', categoryRoutes);

app.use(notFound);
app.use(errorHandler);

export { app };

const PORT = process.env.PORT || 5000;

export async function startServer(port = PORT) {
  validateEnv();
  if (process.env.NODE_ENV === 'production') {
    const rawUploadDir = String(process.env.UPLOAD_DIR || '').trim();
    if (!rawUploadDir || !path.isAbsolute(rawUploadDir)) {
      console.warn(
        'Warning: UPLOAD_DIR is not set to an absolute path in production. Ensure uploaded documents are stored on durable, private, backed-up storage.',
      );
    }
  }
  await connectDB();
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => {
      console.log(`Server running on port ${port}`);
      resolve(server);
    });
    server.once('error', reject);
  });
}

export function attachGracefulShutdown(server, { timeoutMs = 10000 } = {}) {
  let shuttingDown = false;

  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`Received ${signal}. Shutting down gracefully.`);

    const forceExit = setTimeout(() => {
      console.error('Graceful shutdown timed out; forcing process exit.');
      process.exit(1);
    }, timeoutMs);
    forceExit.unref?.();

    try {
      await new Promise((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeIdleConnections?.();
      });
      await disconnectDB();
      clearTimeout(forceExit);
      process.exit(0);
    } catch (error) {
      clearTimeout(forceExit);
      console.error('Graceful shutdown failed:', error.message);
      process.exit(1);
    }
  }

  const handleSignal = (signal) => {
    shutdown(signal);
  };
  process.once('SIGINT', () => handleSignal('SIGINT'));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
  return { shutdown, handleSignal };
}

const isDirectRun = process.argv[1]
  && (process.argv[1].endsWith('server.js') || process.argv[1].endsWith('server'));

if (isDirectRun) {
  startServer()
    .then((server) => {
      attachGracefulShutdown(server);
    })
    .catch(async (error) => {
      console.error('Failed to start server:', error.message);
      try {
        await disconnectDB();
      } catch (disconnectError) {
        console.error('Failed to disconnect database:', disconnectError.message);
      }
      process.exit(1);
    });
}

export default app;
