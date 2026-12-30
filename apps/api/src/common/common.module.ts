import { Global, Module } from '@nestjs/common';
import { DbService } from './db.service';
import { RealtimeService } from './realtime.service';
import { StorageService } from './storage.service';

@Global()
@Module({
  providers: [DbService, RealtimeService, StorageService],
  exports: [DbService, RealtimeService, StorageService],
})
export class CommonModule {}
