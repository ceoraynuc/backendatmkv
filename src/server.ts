import cookieParser from 'cookie-parser';
import express, { Request, Response } from 'express';
import helmet from 'helmet';
import morgan from 'morgan';
import path from 'path';

import Config from '@src/common/config';
import Paths from '@src/common/constants/Paths';
import { ADMIN_COOKIE, requireAdminPage } from '@src/common/middleware/authMiddleware';
import { errorHandler, notFoundHandler } from '@src/common/middleware/errorHandler';
import { cors, httpsOnly, sanitizeBody } from '@src/common/middleware/security';
import BaseRouter from '@src/routes/apiRouter';

/******************************************************************************
                                  Setup
  The database connection is opened in main.ts, so tests can import the app
  without a database.
******************************************************************************/

const app = express();

// Behind Hostinger's / PM2's reverse proxy: trust the first hop so req.ip and
// req.secure are correct.
app.set('trust proxy', 1);
app.disable('x-powered-by');

// **** Security (always on) **** //

app.use(
  helmet({
    // The legacy admin pages use inline scripts and styles.
    contentSecurityPolicy: {
      directives: {
        'script-src': ["'self'", "'unsafe-inline'"],
        'script-src-attr': ["'unsafe-inline'"],
      },
    },
    crossOriginResourcePolicy: { policy: 'same-site' },
  }),
);
app.use(httpsOnly);
app.use(cors);

// **** Parsing **** //

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(sanitizeBody);

if (Config.nodeEnv === 'development') {
  app.use(morgan('dev'));
} else if (Config.isProduction) {
  app.use(morgan('combined'));
}

// **** API **** //

app.use(Paths._, BaseRouter);
app.use(Paths._, notFoundHandler);

// **** Legacy admin pages (server-rendered HTML) **** //

const viewsDir = path.join(__dirname, 'views');
app.set('views', viewsDir);
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (_: Request, res: Response) => res.redirect('/admin'));

app.get('/admin/logout', (_: Request, res: Response) => {
  res.clearCookie(ADMIN_COOKIE, { path: '/' });
  return res.redirect('/admin/login');
});

app.get('/admin/login', (_: Request, res: Response) =>
  res.sendFile('admin-login.html', { root: viewsDir }),
);
app.get('/admin/forgot-password', (_: Request, res: Response) =>
  res.sendFile('admin-forgot-password.html', { root: viewsDir }),
);
app.get('/admin/reset-password', (_: Request, res: Response) =>
  res.sendFile('admin-reset-password.html', { root: viewsDir }),
);
app.get(['/admin', '/admin/dashboard'], requireAdminPage, (_: Request, res: Response) =>
  res.sendFile('admin.html', { root: viewsDir }),
);

// **** Errors (must be last) **** //

app.use(errorHandler);

export default app;
