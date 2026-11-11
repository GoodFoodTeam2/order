import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { AuthService } from './auth.service';

// PROVISOIRE : vérification d'un JWT en attendant la méthode retenue par le microservice Auth.
@Module({
  imports: [JwtModule.register({})],
  providers: [AuthService],
  exports: [AuthService],
})
export class AuthModule {}
