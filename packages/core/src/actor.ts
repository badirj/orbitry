import { forbidden } from './errors';

export const SCOPES = [
  'apps:read',
  'apps:write',
  'metrics:read',
  'campaigns:read',
  'campaigns:write',
  'reviews:read',
  'reviews:write',
  'content:read',
  'content:write',
  'intel:read',
  'intel:write',
  'connections:read',
  'connections:write',
  'sync:run',
  'audit:read',
] as const;
export type Scope = (typeof SCOPES)[number];

export const READ_SCOPES: Scope[] = ['apps:read', 'metrics:read', 'campaigns:read', 'reviews:read', 'content:read', 'intel:read', 'connections:read', 'audit:read'];

export type Role = 'owner' | 'admin' | 'member';

export type Actor =
  | { type: 'user'; userId: string; workspaceId: string; role: Role }
  | { type: 'api_key'; keyId: string; workspaceId: string; scopes: Scope[]; appIds: string[] | null }
  | { type: 'system'; workspaceId: string };

export function actorScopes(actor: Actor): readonly Scope[] {
  switch (actor.type) {
    case 'system':
      return SCOPES;
    case 'user':
      return actor.role === 'member' ? READ_SCOPES : SCOPES;
    case 'api_key':
      return actor.scopes;
  }
}

export function hasScope(actor: Actor, scope: Scope): boolean {
  return actorScopes(actor).includes(scope);
}

export function requireScope(actor: Actor, scope: Scope): void {
  if (!hasScope(actor, scope)) throw forbidden(`Missing scope: ${scope}`);
}

/** API keys can be restricted to a subset of apps. */
export function canAccessApp(actor: Actor, appId: string): boolean {
  return actor.type !== 'api_key' || actor.appIds === null || actor.appIds.includes(appId);
}

export function requireUser(actor: Actor): Extract<Actor, { type: 'user' }> {
  if (actor.type !== 'user') throw forbidden('Only signed-in users can do this');
  return actor;
}

export function actorRef(actor: Actor): { actorType: Actor['type']; actorId: string | null } {
  switch (actor.type) {
    case 'user':
      return { actorType: 'user', actorId: actor.userId };
    case 'api_key':
      return { actorType: 'api_key', actorId: actor.keyId };
    case 'system':
      return { actorType: 'system', actorId: null };
  }
}
