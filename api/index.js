// Vercel entry point: runs the compiled Express app (dist/) as one serverless function.
// `npm run build` compiles src/ to dist/ first. Every request is rewritten here by vercel.json.
const path = require('path');
const moduleAlias = require('module-alias');

moduleAlias.addAlias('@src', path.join(__dirname, '..', 'dist'));

// jet-env requires NODE_ENV and PORT; Vercel sets NODE_ENV but not PORT.
process.env.NODE_ENV = process.env.NODE_ENV || 'production';
process.env.PORT = process.env.PORT || '3000';

const { connectDB, isDbConnected } = require('../dist/common/db');
const app = require('../dist/server').default;

// Reuse one MongoDB connection across warm invocations.
let connecting = null;
function ensureDb() {
  if (isDbConnected()) return Promise.resolve();
  if (!connecting) {
    connecting = connectDB().catch((err) => {
      connecting = null;
      throw err;
    });
  }
  return connecting;
}

module.exports = async (req, res) => {
  try {
    await ensureDb();
  } catch (err) {
    // Still serve the request: /api/health reports 503 and other routes return their own errors.
    console.error('MongoDB connection failed:', err && err.message);
  }
  return app(req, res);
};
