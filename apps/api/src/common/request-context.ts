import { AsyncLocalStorage } from 'node:async_hooks';

/** Loại người thao tác: nhân viên (mặc định) hoặc trợ lý AI qua MCP (header X-Actor-Type: AI_AGENT). */
export type ActorType = 'HUMAN' | 'AI_AGENT';
export const requestContext = new AsyncLocalStorage<{ actorType: ActorType }>();
export const currentActorType = (): ActorType => requestContext.getStore()?.actorType ?? 'HUMAN';
