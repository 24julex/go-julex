// PM2 process file for Go Julex.
//   cd server && npm run pm2:prepare        (once / after schema changes)
//   npm run build:prod                      (builds dist with API base = /api)
//   pm2 start ecosystem.config.cjs
//   pm2 save
// Secrets (JWT_SECRET etc.) are read from server/.env by the API itself.
module.exports = {
  apps: [
    {
      name: 'julex-api',
      cwd: './server',
      script: 'src/index.js',
      // Local dev deployment — NODE_ENV=production would hard-disable the
      // dev-OTP reveal (ALLOW_DEV_OTP) that merchant signup testing relies on.
      env: { NODE_ENV: 'development', PORT: 5000 },
      max_memory_restart: '600M',
      autorestart: true,
      restart_delay: 2000,
      time: true
    },
    {
      name: 'julex-web',
      cwd: '.',
      script: 'web-server.cjs',
      // WEB_PORT can be overridden at start: WEB_PORT=3001 pm2 start ecosystem.config.cjs
      env: { NODE_ENV: 'production', WEB_PORT: parseInt(process.env.WEB_PORT, 10) || 3000, API_HOST: '127.0.0.1', API_PORT: 5000 },
      max_memory_restart: '300M',
      autorestart: true,
      restart_delay: 2000,
      time: true
    }
  ]
};
