import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '../users/entities/user.entity';
import { DemoService } from './demo.service';

@Module({
  imports: [TypeOrmModule.forFeature([User])],
  providers: [DemoService],
  exports: [DemoService],
})
export class DemoModule {}
