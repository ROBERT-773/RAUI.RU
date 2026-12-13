import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Injectable,
  Module,
  Post,
} from '@nestjs/common';
import { Actor, CurrentActor, parse } from '../../common/security';
import { Database } from '../database/database';
import {
  bonusGameActionInput,
  changeGame,
  gameView,
  initialGameProgress,
  type GameProgress,
} from './account-bonus-game-rules';

const moscowDay =
  "to_char(clock_timestamp() AT TIME ZONE 'Europe/Moscow', 'YYYY-MM-DD')";
const progressColumns = `bonus_balance AS bonuses, tokens,
  to_char(check_in_day, 'YYYY-MM-DD') AS "checkInDay",
  check_in_mood AS "checkInMood", completed_scenarios AS "completedScenarios",
  spin_count AS "spinCount", last_spin_segment AS "lastSpinSegment",
  promoted_channels AS "promotedChannels"`;

@Injectable()
export class AccountBonusGame {
  constructor(private readonly db: Database) {}

  async read(userId: string) {
    const [row] = await this.db.rows<{
      today: string;
      progress: GameProgress | null;
    }>(
      `SELECT ${moscowDay} AS today,
         (SELECT row_to_json(progress) FROM (
           SELECT ${progressColumns} FROM bonus_game_profiles WHERE user_id=$1
         ) progress) AS progress`,
      [userId],
    );
    return gameView(row!.progress ?? initialGameProgress(), row!.today);
  }

  async act(userId: string, body: unknown) {
    const action = parse(bonusGameActionInput, body);
    return this.db.transaction(async (sql) => {
      const lockProgress = async () =>
        (
          await this.db.rows<GameProgress>(
            `SELECT ${progressColumns} FROM bonus_game_profiles WHERE user_id=$1 FOR UPDATE`,
            [userId],
            sql,
          )
        )[0];
      let progress = await lockProgress();
      if (!progress) {
        // The unique user row also serializes concurrent first actions.
        const { bonuses, tokens } = initialGameProgress();
        await sql.query(
          `INSERT INTO bonus_game_profiles(user_id,bonus_balance,tokens)
           VALUES($1,$2,$3) ON CONFLICT(user_id) DO NOTHING`,
          [userId, bonuses, tokens],
        );
        progress = (await lockProgress())!;
      }
      // Resolve the day after the lock if a request waited across midnight.
      const [day] = await this.db.rows<{ today: string }>(
        `SELECT ${moscowDay} AS today`,
        [],
        sql,
      );
      const today = day!.today;
      const next = changeGame(progress, action, today);
      if (next !== progress) {
        await sql.query(
          `UPDATE bonus_game_profiles SET bonus_balance=bonus_balance+$2, tokens=$3, check_in_day=$4,
             check_in_mood=$5, completed_scenarios=$6, spin_count=$7,
             last_spin_segment=$8, promoted_channels=$9 WHERE user_id=$1`,
          [
            userId,
            next.bonuses - progress.bonuses,
            next.tokens,
            next.checkInDay,
            next.checkInMood,
            next.completedScenarios,
            next.spinCount,
            next.lastSpinSegment,
            next.promotedChannels,
          ],
        );
      }
      return gameView(next, today);
    });
  }
}

@Controller('v1/account/bonus-game')
export class AccountBonusGameController {
  constructor(private readonly game: AccountBonusGame) {}

  @Get()
  @Header('Cache-Control', 'private, no-store')
  read(@CurrentActor() actor: Actor) {
    return this.game.read(actor.id);
  }

  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'private, no-store')
  act(@CurrentActor() actor: Actor, @Body() body: unknown) {
    return this.game.act(actor.id, body);
  }
}

@Module({
  controllers: [AccountBonusGameController],
  providers: [AccountBonusGame],
})
export class AccountBonusGameModule {}
