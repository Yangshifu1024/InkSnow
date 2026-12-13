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

/**
 * 基于已验证的 blade.glb (Tripo/Mixamo 78 骨) 实测的兵器/披风标准骨骼挂点。
 * 当外部兵器或披风 GLB 制作完成并在 OPTIONAL_ASSET_MANIFEST 注册后，客户端即插即用。
 */
export const HUMANOID_MOUNT_CALIBRATION: Record<'blade', SectMountCalibration> = {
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
