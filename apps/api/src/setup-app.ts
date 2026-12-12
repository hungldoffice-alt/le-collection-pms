import './bigint';
import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ErrorsFilter } from './common/errors.filter';
import { requestContext } from './common/request-context';

export function setupApp<T extends INestApplication>(app: T): T {
  app.setGlobalPrefix('api');
  // Ngữ cảnh mỗi request: trợ lý AI (MCP) gửi X-Actor-Type: AI_AGENT, nhật ký ghi actor_type tương ứng
  app.use((req: { headers: Record<string, unknown> }, _res: unknown, next: () => void) =>
    requestContext.run({ actorType: String(req.headers['x-actor-type'] ?? '').toUpperCase() === 'AI_AGENT' ? 'AI_AGENT' : 'HUMAN' }, next));
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  app.useGlobalFilters(new ErrorsFilter());
  return app;
}
