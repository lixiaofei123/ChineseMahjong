import { Router } from 'express';
import { DiceMatchRecordSummary, DiceMatchReplayData } from '@guobiao/shared';
import { AuthedRequest, requireAuth } from '../auth';
import { queryAll, queryOne } from '../db';

export const diceRouter = Router();
diceRouter.use(requireAuth);

diceRouter.get('/records', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const rows = queryAll<{
    id: string;
    room_code: string;
    round_number: number;
    max_bet: number;
    dealer_nickname: string;
    player_count: number;
    replay_json: string;
    created_at: string;
  }>(
    `SELECT id, room_code, round_number, max_bet, dealer_nickname, player_count, replay_json, created_at
     FROM dice_match_records
     WHERE (',' || participant_ids || ',') LIKE ?
     ORDER BY created_at DESC
     LIMIT 24`,
    [`%,${userId},%`]
  );

  const records: DiceMatchRecordSummary[] = [];
  for (const r of rows) {
    try {
      const data = JSON.parse(r.replay_json) as DiceMatchReplayData;
      const myRow = data.settlement?.rows?.find((x) => x.userId === userId);
      records.push({
        id: r.id,
        roomCode: r.room_code,
        roundNumber: r.round_number,
        maxBet: r.max_bet,
        dealerNickname: r.dealer_nickname,
        myDelta: myRow?.delta ?? 0,
        myHandLabel: myRow?.hand?.label ?? '观战',
        playerCount: r.player_count,
        createdAt: r.created_at,
      });
    } catch {
      // skip malformed record
    }
  }

  res.json({ records });
});

diceRouter.get('/records/:id', (req: AuthedRequest, res) => {
  const userId = req.auth!.userId;
  const id = String(req.params.id || '');
  const row = queryOne<{ replay_json: string; participant_ids: string }>(
    'SELECT replay_json, participant_ids FROM dice_match_records WHERE id = ?',
    [id]
  );
  if (!row || !row.participant_ids.split(',').includes(userId)) {
    res.status(404).json({ error: '未找到该局回放记录' });
    return;
  }
  try {
    const replay = JSON.parse(row.replay_json) as DiceMatchReplayData;
    res.json({ replay });
  } catch {
    res.status(500).json({ error: '回放数据解析失败' });
  }
});
