import { Body, Controller, Header, Injectable, Post } from '@nestjs/common';
import { parse, Public } from '../../common/security';
import { Database } from '../database/database';
import {
  launchInterestInput,
  recordLaunchInterest,
} from './launch-interest-contract';

@Injectable()
export class LaunchInterest {
  constructor(private readonly db: Database) {}

  record(contacts: ReturnType<typeof launchInterestInput.parse>) {
    return recordLaunchInterest(
      (statement, values) => this.db.rows(statement, values),
      contacts,
    );
  }
}

@Controller('v1/launch-interest')
export class LaunchInterestController {
  constructor(private readonly interest: LaunchInterest) {}

  @Public()
  @Post()
  @Header('Cache-Control', 'private, no-store')
  submit(@Body() body: unknown) {
    const contacts = parse(launchInterestInput, body);
    return this.interest.record(contacts);
  }
}
