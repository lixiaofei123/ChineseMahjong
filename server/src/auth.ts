import jwt from 'jsonwebtoken';
import { Request, Response, NextFunction } from 'express';
import { queryOne } from './db';

const JWT_SECRET = process.env.JWT_SECRET || 'guobiao-kaiji-mahjong-secret-key-2026';

export interface JwtPayload {
  userId: string;
  username: string;
  role: 'player' | 'admin';
}

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '35d' });
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    return jwt.verify(token, JWT_SECRET) as JwtPayload;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  auth?: JwtPayload;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) {
    res.status(401).json({ error: '请先登录' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: '登录已过期，请重新登录' });
    return;
  }
  const user = queryOne<{ banned: number; role: string }>('SELECT banned, role FROM users WHERE id = ?', [payload.userId]);
  if (!user) {
    res.status(401).json({ error: '账号不存在' });
    return;
  }
  if (user.banned === 1) {
    res.status(403).json({ error: '该账号已被封禁，请联系管理员' });
    return;
  }
  req.auth = { ...payload, role: user.role as 'player' | 'admin' };
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  requireAuth(req, res, () => {
    if (req.auth?.role !== 'admin') {
      res.status(403).json({ error: '需要管理员权限' });
      return;
    }
    next();
  });
}
