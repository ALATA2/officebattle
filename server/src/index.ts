import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import {
  APP_NAME,
  APP_VERSION,
  type CreateRoomPayload,
  type JoinRoomPayload,
  type PlayerTurnInput,
  type TeamId,
} from '@office-mayhem/shared';
import { RoomManager } from './roomManager.js';

const PORT = Number(process.env.PORT) || 3001;
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

const app = express();
app.use(cors({ origin: CORS_ORIGIN === '*' ? true : CORS_ORIGIN.split(',') }));
app.use(express.json());

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, game: APP_NAME, version: APP_VERSION, time: Date.now() });
});

// Serve static built client if present (enables single-service deployment)
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const clientDistPath = path.resolve(__dirname, '../../client/dist');
if (fs.existsSync(clientDistPath)) {
  app.use(express.static(clientDistPath));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/socket.io') || req.path.startsWith('/api')) {
      return next();
    }
    res.sendFile(path.join(clientDistPath, 'index.html'));
  });
}

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: CORS_ORIGIN === '*' ? true : CORS_ORIGIN.split(','),
    methods: ['GET', 'POST'],
  },
  pingInterval: 10000,
  pingTimeout: 20000,
});

const rooms = new RoomManager(io);

io.on('connection', (socket) => {
  socket.on('room:create', (payload: CreateRoomPayload, cb?: (res: unknown) => void) => {
    const res = rooms.createRoom(socket, payload?.name ?? 'Collega', payload?.maxTurns, payload?.playerToken, payload?.avatar);
    cb?.(res);
  });

  socket.on('room:join', (payload: JoinRoomPayload, cb?: (res: unknown) => void) => {
    const res = rooms.joinRoom(socket, payload?.code ?? '', payload?.name ?? 'Collega', payload?.playerToken, payload?.avatar);
    cb?.(res);
  });

  socket.on('room:switch_team', (team: TeamId) => {
    rooms.switchTeam(socket, team);
  });

  socket.on('room:add_bot', () => {
    rooms.addBot(socket);
  });

  socket.on('room:remove_bot', () => {
    rooms.removeBot(socket);
  });

  socket.on('room:start', (cb?: (res: unknown) => void) => {
    const res = rooms.startGame(socket);
    cb?.(res);
  });

  socket.on('turn:submit', (input: PlayerTurnInput, cb?: (res: unknown) => void) => {
    const res = rooms.submitAction(socket, input);
    cb?.(res);
  });

  socket.on('toilet:send', (payload: { toPlayerId: string; text: string }, cb?: (res: unknown) => void) => {
    const res = rooms.sendToiletMessage(socket, payload?.toPlayerId ?? '', payload?.text ?? '');
    cb?.(res);
  });

  socket.on('toilet:mute', () => {
    rooms.toggleToiletMute(socket);
  });

  socket.on('coffee:propose', (targetPlayerId: string, cb?: (res: unknown) => void) => {
    const res = rooms.proposeCoffeePact(socket, targetPlayerId);
    cb?.(res);
  });

  socket.on('coffee:accept', (proposalId: string, cb?: (res: unknown) => void) => {
    const res = rooms.acceptCoffeePact(socket, proposalId);
    cb?.(res);
  });

  socket.on('disconnect', () => {
    rooms.handleDisconnect(socket);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`[${APP_NAME} v${APP_VERSION}] Authoritative server listening on http://0.0.0.0:${PORT}`);
});
