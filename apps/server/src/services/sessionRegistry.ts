export interface ActiveSession {
  accountId: string;
  characterId: string;
  sessionId: string;
  disconnect: (code?: number, reason?: string) => void | Promise<void>;
  flushSave: () => void;
}

export const KICK_DUPLICATE_LOGIN_CODE = 4001;

export class SessionRegistry {
  private readonly byAccountId = new Map<string, ActiveSession>();
  private readonly byCharacterId = new Map<string, ActiveSession>();

  get onlineCount(): number {
    return this.byCharacterId.size;
  }

  isActive(sessionId: string): boolean {
    for (const session of this.byCharacterId.values()) {
      if (session.sessionId === sessionId) return true;
    }
    return false;
  }

  async register(session: ActiveSession): Promise<void> {
    const prevByAccount = this.byAccountId.get(session.accountId);
    const prevByChar = this.byCharacterId.get(session.characterId);

    this.byAccountId.set(session.accountId, session);
    this.byCharacterId.set(session.characterId, session);

    if (prevByAccount && prevByAccount.sessionId !== session.sessionId) {
      prevByAccount.flushSave();
      await prevByAccount.disconnect(
        KICK_DUPLICATE_LOGIN_CODE,
        '您的账号已在其他位置登录',
      );
      this.unregister(prevByAccount.sessionId);
    }

    if (
      prevByChar &&
      prevByChar.sessionId !== session.sessionId &&
      prevByChar.sessionId !== prevByAccount?.sessionId
    ) {
      prevByChar.flushSave();
      await prevByChar.disconnect(
        KICK_DUPLICATE_LOGIN_CODE,
        '角色已在其他位置登录',
      );
      this.unregister(prevByChar.sessionId);
    }
  }

  async kickCharacter(characterId: string, reason: string): Promise<void> {
    const existing = this.byCharacterId.get(characterId);
    if (!existing) return;
    existing.flushSave();
    await existing.disconnect(KICK_DUPLICATE_LOGIN_CODE, reason);
    this.unregister(existing.sessionId);
  }

  unregister(sessionId: string): void {
    for (const [accountId, session] of this.byAccountId.entries()) {
      if (session.sessionId === sessionId) {
        this.byAccountId.delete(accountId);
      }
    }
    for (const [charId, session] of this.byCharacterId.entries()) {
      if (session.sessionId === sessionId) {
        this.byCharacterId.delete(charId);
      }
    }
  }
}
