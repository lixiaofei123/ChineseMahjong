import express from 'express';
import cors from 'cors';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { initDatabase } from './db';
import { authRouter } from './routes/authRoutes';
import { playerRouter } from './routes/playerRoutes';
import { pachinkoRouter } from './routes/pachinkoRoutes';
import { diceRouter } from './routes/diceRoutes';
import { createAdminRouter } from './routes/adminRoutes';
import { GameWsServer } from './wsServer';

const PORT = Number(process.env.PORT || 3000);

async function main() {
  await initDatabase();

  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '6mb' }));

  const server = http.createServer(app);
  const wsServer = new GameWsServer(server);

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'guobiao-mahjong-server',
      onlinePlayers: wsServer.getOnlineCount(),
      activeTables: wsServer.roomManager.getStats().activeTables,
      timestamp: new Date().toISOString(),
    });
  });

  app.use('/api', authRouter);
  app.use('/api/player', playerRouter);
  app.use('/api/pachinko', pachinkoRouter);
  app.use('/api/dice', diceRouter);
  app.use(
    '/api/admin',
    createAdminRouter({
      roomManager: wsServer.roomManager,
      getOnlineCount: () => wsServer.getOnlineCount(),
      disconnectUser: (uid, reason) => wsServer.disconnectUser(uid, reason),
      broadcastAnnouncement: (ann) => wsServer.broadcastAll('system:announcement', ann),
    })
  );

  // Serve uploaded assets (e.g. LLM AI bot avatars & portraits)
  const dataDir = process.env.DATA_DIR || path.resolve(__dirname, '../../data');
  const uploadsDir = path.join(dataDir, 'uploads');
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
  app.use('/uploads', express.static(uploadsDir));

  // Serve built Admin SPA at /admin
  const adminDist = path.resolve(__dirname, '../../admin/dist');
  if (fs.existsSync(adminDist)) {
    app.use('/admin', express.static(adminDist));
    app.get('/admin/*', (_req, res) => {
      res.sendFile(path.join(adminDist, 'index.html'));
    });
  }

  // Serve built Mobile H5 Client SPA at /
  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(
      express.static(clientDist, {
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('index.html') || filePath.endsWith('version.json')) {
            res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
            res.setHeader('Pragma', 'no-cache');
            res.setHeader('Expires', '0');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws') || req.path.startsWith('/admin')) {
        next();
        return;
      }
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`[Guobiao Mahjong] Server listening on http://0.0.0.0:${PORT}`);
    console.log(`[Guobiao Mahjong] Mobile H5 Client: http://localhost:${PORT}/`);
    console.log(`[Guobiao Mahjong] Admin Dashboard:  http://localhost:${PORT}/admin/`);
  });
}

main().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
