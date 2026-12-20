import { beforeEach, describe, expect, it } from 'vitest';
import { MAX_COMBAT_LOG_ENTRIES } from '../ui/combatLogFormatter.js';
import { useHudStore } from './hudStore.js';

describe('hudStore dual character & inventory panels', () => {
  beforeEach(() => {
    useHudStore.setState({
      activeModal: null,
      characterPanelOpen: false,
      inventoryPanelOpen: false,
      npcDialogue: null,
      combatLogs: [],
      navPath: [],
    });
  });

  it('opens both panels together with toggleModal("inventory") and closes them together', () => {
    useHudStore.getState().toggleModal('inventory');
    expect(useHudStore.getState().characterPanelOpen).toBe(true);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(true);
    expect(useHudStore.getState().activeModal).toBeNull();

    useHudStore.getState().toggleModal('inventory');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);
  });

  it('closes character and inventory panels independently', () => {
    useHudStore.getState().toggleModal('inventory');
    useHudStore.getState().setCharacterPanelOpen(false);
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(true);

    // Pressing B while only one is open closes the remaining one cleanly
    useHudStore.getState().toggleModal('inventory');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);

    // Pressing B again re-opens both together
    useHudStore.getState().toggleModal('inventory');
    useHudStore.getState().setInventoryPanelOpen(false);
    expect(useHudStore.getState().characterPanelOpen).toBe(true);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);
  });

  it('closes both panels when opening another modal, world map, or NPC dialogue', () => {
    useHudStore.getState().toggleModal('inventory');
    useHudStore.getState().setActiveModal('forge');
    expect(useHudStore.getState().activeModal).toBe('forge');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);

    useHudStore.getState().toggleModal('inventory');
    useHudStore.getState().openWorldMap('world');
    expect(useHudStore.getState().activeModal).toBe('map');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);

    useHudStore.getState().toggleModal('inventory');
    useHudStore.getState().setNpcDialogue({
      npcId: 'npc_shop',
      name: '聚宝斋掌柜',
      title: '杂货商',
      greeting: '欢迎光临',
      services: ['shop'],
    });
    expect(useHudStore.getState().activeModal).toBe('npc');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);
  });

  it('maps setActiveModal("inventory") to opening both panels', () => {
    useHudStore.getState().setActiveModal('inventory');
    expect(useHudStore.getState().activeModal).toBeNull();
    expect(useHudStore.getState().characterPanelOpen).toBe(true);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(true);
  });

  it('caps combatLogs at 1000 entries and evicts oldest first, clearing on leaveWorld', () => {
    const batch = Array.from({ length: MAX_COMBAT_LOG_ENTRIES + 5 }, (_, idx) => ({
      id: `log_${idx + 1}`,
      timestamp: 1000 + idx,
      tone: 'dealt' as const,
      text: `事件 ${idx + 1}`,
    }));
    useHudStore.getState().pushCombatLogs(batch);
    const logs = useHudStore.getState().combatLogs;
    expect(logs).toHaveLength(MAX_COMBAT_LOG_ENTRIES);
    expect(logs[0]?.id).toBe('log_6');
    expect(logs[logs.length - 1]?.id).toBe(`log_${MAX_COMBAT_LOG_ENTRIES + 5}`);

    useHudStore.getState().leaveWorld(null);
    expect(useHudStore.getState().combatLogs).toHaveLength(0);
  });

  it('anchors useHudStore as a globalThis singleton across HMR reloads', () => {
    const scope = globalThis as Record<PropertyKey, unknown>;
    const globalStore = scope[Symbol.for('inksnow.hudStore')] as typeof useHudStore;
    expect(globalStore).toBe(useHudStore);

    useHudStore.getState().setSession(
      'tok_singleton_test',
      { id: 'acc_test', username: '测试账号', createdAt: 12345 },
      [],
    );
    expect(globalStore.getState().token).toBe('tok_singleton_test');
    expect(globalStore.getState().account?.username).toBe('测试账号');

    useHudStore.getState().setSession(null, null, []);
    expect(globalStore.getState().token).toBeNull();
  });

  it('updates, preserves when omitted, clears, and resets navPath on leaveWorld', () => {
    const samplePath = [
      { x: 10, z: 5 },
      { x: 24, z: -8 },
    ];
    useHudStore.getState().updateHudTick({ x: 0, z: 0 }, 1, null, [], null, 0, null, samplePath);
    expect(useHudStore.getState().navPath).toEqual(samplePath);

    // Calling updateHudTick without navPath preserves existing path
    useHudStore.getState().updateHudTick({ x: 2, z: 1 }, 1, null, [], null, 0, null);
    expect(useHudStore.getState().navPath).toEqual(samplePath);

    // Explicitly passing empty array clears path (arrival / cancel)
    useHudStore.getState().updateHudTick({ x: 24, z: -8 }, 1, null, [], null, 0, null, []);
    expect(useHudStore.getState().navPath).toEqual([]);

    useHudStore.getState().updateHudTick({ x: 0, z: 0 }, 1, null, [], null, 0, null, samplePath);
    useHudStore.getState().leaveWorld(null);
    expect(useHudStore.getState().navPath).toEqual([]);
  });

  it('updates currentFps when provided, preserves when omitted, and resets on leaveWorld', () => {
    useHudStore.getState().updateHudTick({ x: 0, z: 0 }, 1, null, [], null, 0, null, [], 58);
    expect(useHudStore.getState().currentFps).toBe(58);

    useHudStore.getState().updateHudTick({ x: 1, z: 0 }, 1, null, [], null, 0, null);
    expect(useHudStore.getState().currentFps).toBe(58);

    useHudStore.getState().leaveWorld(null);
    expect(useHudStore.getState().currentFps).toBe(0);
  });

  it('toggles auto_hunt modal and closes dual character/inventory panels', () => {
    useHudStore.getState().toggleModal('inventory');
    expect(useHudStore.getState().characterPanelOpen).toBe(true);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(true);

    useHudStore.getState().toggleModal('auto_hunt');
    expect(useHudStore.getState().activeModal).toBe('auto_hunt');
    expect(useHudStore.getState().characterPanelOpen).toBe(false);
    expect(useHudStore.getState().inventoryPanelOpen).toBe(false);

    useHudStore.getState().toggleModal('auto_hunt');
    expect(useHudStore.getState().activeModal).toBeNull();
  });
});
