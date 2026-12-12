import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { JwtModule } from '@nestjs/jwt';
import { AccessController } from './access.controller';
import { AccessService } from './access.service';
import { AuthController } from './auth.controller';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { SessionService } from './session.service';

function jwtSecret() {
  const s = process.env.JWT_SECRET;
  if (s && s !== 'change-me' && s.length >= 32) return s;
  if (process.env.NODE_ENV === 'production') throw new Error('Cần đặt JWT_SECRET (tối thiểu 32 ký tự) khi chạy production');
  return 'dev-only-secret-do-not-use-in-production-000000';
}

@Global()
@Module({
  imports: [JwtModule.register({ secret: jwtSecret(), signOptions: { expiresIn: (process.env.JWT_EXPIRES_IN ?? '12h') as '12h' } })],
  controllers: [AuthController, AccessController],
  providers: [AuthService, AccessService, SessionService, AuthGuard, { provide: APP_GUARD, useClass: AuthGuard }],
  exports: [AuthGuard, JwtModule],
})
export class AuthModule {}
