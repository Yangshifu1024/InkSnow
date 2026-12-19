import { useEffect } from 'react';
import { useHudStore } from '../../state/hudStore.js';
import { CharacterPanel } from './CharacterPanel.js';
import { InventoryPanel } from './InventoryPanel.js';

export function BagWorkspaceOverlay() {
  const characterPanelOpen = useHudStore((s) => s.characterPanelOpen);
  const inventoryPanelOpen = useHudStore((s) => s.inventoryPanelOpen);
  const closeBagPanels = useHudStore((s) => s.closeBagPanels);

  const anyOpen = characterPanelOpen || inventoryPanelOpen;

  useEffect(() => {
    if (!anyOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeBagPanels();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [anyOpen, closeBagPanels]);

  if (!anyOpen) return null;

  return (
    <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-end gap-3 px-3 pb-4 pt-12 sm:px-5">
      {characterPanelOpen && <CharacterPanel />}
      {inventoryPanelOpen && <InventoryPanel />}
    </div>
  );
}
