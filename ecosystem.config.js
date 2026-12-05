// PM2 process file for the Hostinger Node deploy (T16.3).
//   npm ci && npm run build
//   pm2 start ecosystem.config.js --env production
//   pm2 save && pm2 startup
// Secrets live in config/.env.production on the server (never in git).
module.exports = {
  apps: [
    {
      name: 'mkv-api',
      script: './dist/main.js',
      node_args: '-r dotenv/config -r module-alias/register',
      instances: 1, // the in-memory rate limiter assumes a single process
      exec_mode: 'fork',
      max_memory_restart: '400M',
      time: true,
      env_production: {
        NODE_ENV: 'production',
        DOTENV_CONFIG_PATH: './config/.env.production',
      },
    },
  ],
};
