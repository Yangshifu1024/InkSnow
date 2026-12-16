import * as THREE from 'three';
import type { ActiveRendererBackend } from './types.js';

export interface AdaptiveRendererOptions {
  alpha?: boolean;
  stencil?: boolean;
  shadows?: boolean;
  onBackendResolved?: (backend: ActiveRendererBackend) => void;
}

export function isWebGPURendererInstance(renderer: unknown): boolean {
  return Boolean(
    renderer &&
      typeof renderer === 'object' &&
      'isWebGPURenderer' in renderer &&
      (renderer as { isWebGPURenderer?: boolean }).isWebGPURenderer,
  );
}

/**
 * WebGPURenderer 优先、自动降级 WebGLRenderer 的自适应渲染器工厂。
 */
export async function createAdaptiveRenderer(
  canvas: unknown,
  options?: AdaptiveRendererOptions,
): Promise<THREE.WebGLRenderer> {
  const alpha = options?.alpha ?? false;
  const stencil = options?.stencil ?? false;
  const shadows = options?.shadows ?? true;

  const nav =
    typeof navigator !== 'undefined'
      ? (navigator as Navigator & { gpu?: { requestAdapter?: () => Promise<unknown> } })
      : null;

  if (nav?.gpu && typeof nav.gpu.requestAdapter === 'function') {
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        const { WebGPURenderer } = await import('three/webgpu');
        const webgpuRenderer = new WebGPURenderer({
          canvas: canvas as HTMLCanvasElement,
          antialias: true,
          alpha,
          stencil,
          powerPreference: 'high-performance',
        });
        webgpuRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        webgpuRenderer.toneMappingExposure = 1.12;
        webgpuRenderer.outputColorSpace = THREE.SRGBColorSpace;
        webgpuRenderer.shadowMap.enabled = shadows;
        webgpuRenderer.shadowMap.type = THREE.PCFShadowMap;
        await webgpuRenderer.init();
        options?.onBackendResolved?.('webgpu');
        return webgpuRenderer as unknown as THREE.WebGLRenderer;
      }
    } catch (err) {
      console.warn('[RendererFactory] WebGPU unavailable, falling back to WebGL2:', err);
    }
  }

  const webglRenderer = new THREE.WebGLRenderer({
    canvas: canvas as HTMLCanvasElement,
    antialias: true,
    alpha,
    stencil,
    powerPreference: 'high-performance',
  });
  webglRenderer.toneMapping = THREE.ACESFilmicToneMapping;
  webglRenderer.toneMappingExposure = 1.12;
  webglRenderer.outputColorSpace = THREE.SRGBColorSpace;
  webglRenderer.shadowMap.enabled = shadows;
  webglRenderer.shadowMap.type = THREE.PCFShadowMap;
  options?.onBackendResolved?.('webgl');
  return webglRenderer;
}

const disposedRenderers = new WeakSet<object>();

export function disposeRendererSafe(renderer: unknown): void {
  if (!renderer || typeof renderer !== 'object') return;
  if (disposedRenderers.has(renderer)) return;
  disposedRenderers.add(renderer);
  try {
    const candidate = renderer as {
      hasInitialized?: () => boolean;
      dispose?: () => unknown;
    };
    if (typeof candidate.hasInitialized === 'function' && !candidate.hasInitialized()) {
      return;
    }
    const res = candidate.dispose?.();
    if (res && typeof (res as Promise<unknown>).catch === 'function') {
      void (res as Promise<unknown>).catch(() => {});
    }
  } catch {
    // ignore React StrictMode double-teardown errors
  }
}
