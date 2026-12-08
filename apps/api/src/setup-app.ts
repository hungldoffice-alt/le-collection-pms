import './bigint';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ErrorsFilter } from './common/errors.filter';

export function setupApp<T extends INestApplication>(app: T): T {
  app.setGlobalPrefix('api');
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ErrorsFilter());
  return app;
}
