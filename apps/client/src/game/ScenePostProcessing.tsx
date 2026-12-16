import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import type { ActiveRendererBackend } from './types.js';

interface ScenePostProcessingProps {
  backend: ActiveRendererBackend;
  bloomIntensity?: number;
  bloomThreshold?: number;
}

function WebGpuPostProcessing({
  bloomIntensity,
  bloomThreshold,
}: {
  bloomIntensity: number;
  bloomThreshold: number;
}) {
  const { gl, scene, camera } = useThree();
  const pipelineRef = useRef<{ render: () => void; dispose: () => void } | null>(null);
  const bloomRef = useRef<{
    strength: { value: number };
    threshold: { value: number };
  } | null>(null);
  const failedRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    failedRef.current = false;

    void (async () => {
      try {
        const [{ RenderPipeline }, { pass }, { bloom }] = await Promise.all([
          import('three/webgpu'),
          import('three/tsl'),
          import('three/addons/tsl/display/BloomNode.js'),
        ]);
        if (cancelled) return;

        const pipeline = new RenderPipeline(
          gl as unknown as ConstructorParameters<typeof RenderPipeline>[0],
        );
        const scenePass = pass(scene, camera);
        const scenePassColor = scenePass.getTextureNode('output');
        const bloomNode = bloom(
          scenePassColor,
          bloomIntensity * 0.55,
          0.5,
          bloomThreshold,
        );
        pipeline.outputNode = scenePassColor.add(bloomNode);
        pipelineRef.current = pipeline;
        bloomRef.current = bloomNode;
      } catch (err) {
        console.warn('[WebGPU PostProcessing] Fallback to direct render:', err);
        failedRef.current = true;
      }
    })();

    return () => {
      cancelled = true;
      pipelineRef.current?.dispose();
      pipelineRef.current = null;
      bloomRef.current = null;
    };
  }, [gl, scene, camera]);

  useEffect(() => {
    if (bloomRef.current) {
      bloomRef.current.strength.value = bloomIntensity * 0.55;
      bloomRef.current.threshold.value = bloomThreshold;
    }
  }, [bloomIntensity, bloomThreshold]);

  useFrame(() => {
    const pipeline = pipelineRef.current;
    if (pipeline && !failedRef.current) {
      try {
        pipeline.render();
        return;
      } catch (err) {
        console.warn('[WebGPU PostProcessing] Render failed, falling back:', err);
        failedRef.current = true;
      }
    }
    (gl as unknown as { render: (s: THREE.Scene, c: THREE.Camera) => void }).render(scene, camera);
  }, 1);

  return null;
}

export function ScenePostProcessing({
  backend,
  bloomIntensity = 0.42,
  bloomThreshold = 1.08,
}: ScenePostProcessingProps) {
  if (backend === 'webgpu') {
    return (
      <WebGpuPostProcessing
        bloomIntensity={bloomIntensity}
        bloomThreshold={bloomThreshold}
      />
    );
  }

  return (
    <EffectComposer multisampling={0}>
      <Bloom
        mipmapBlur
        luminanceThreshold={bloomThreshold}
        intensity={bloomIntensity}
        radius={0.62}
      />
      <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
    </EffectComposer>
  );
}
