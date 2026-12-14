import type { SectId } from '../types.js';

export interface BoneMountTransform {
  boneName: string;
  position: [number, number, number];
  rotation: [number, number, number];
  scale: number;
}

export interface SectMountCalibration {
  weapon: BoneMountTransform;
  cloak: BoneMountTransform;
}

export interface EntityAssetManifest {
  characters: Partial<Record<SectId, string>>;
  npcs: Record<string, string>;
  monsters: Record<string, string>;
}

/**
 * 基于已验证的 blade.glb (Tripo/Mixamo 78 骨) 实测与全六门派骨骼挂点基准。
 * 当外部兵器或披风 GLB 制作完成并在 OPTIONAL_ASSET_MANIFEST 注册后，客户端即插即用。
 */
export const HUMANOID_MOUNT_CALIBRATION: Record<SectId, SectMountCalibration> = {
  blade: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 1.0,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  sword: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 0.95,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  spear: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.05, 0.03],
      rotation: [Math.PI / 2, 0, 0],
      scale: 1.05,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  medic: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 0.92,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  bow: {
    weapon: {
      boneName: 'L_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 0.96,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
  blade2: {
    weapon: {
      boneName: 'R_Hand',
      position: [0, 0.04, 0.02],
      rotation: [Math.PI / 2, 0, 0],
      scale: 0.95,
    },
    cloak: {
      boneName: 'Spine02',
      position: [0, 0.06, -0.14],
      rotation: [0, 0, 0],
      scale: 1.0,
    },
  },
};

/**
 * 外部兵器/披风可选 GLB 运行时注册表：仅登记实际存在于 public/assets/ 下的成品，
 * 未登记条目自动保留脚下流光光环，杜绝多余的 404 网络请求与穿模方块。
 */
export const OPTIONAL_ASSET_MANIFEST: {
  weapons: Record<string, string>;
  cloaks: Record<string, string>;
} = {
  weapons: {},
  cloaks: {},
};

/**
 * 外部多门派角色、NPC 与怪物可选 GLB 运行时注册表：
 * 未登记条目自动降级使用程序化 3D 轮廓或已加载的 blade.glb 骨架，杜绝多余 404 请求。
 */
export const ENTITY_ASSET_MANIFEST: EntityAssetManifest = {
  characters: {},
  npcs: {},
  monsters: {},
};
