import type { AuthoredVolumeIR } from '../../packages/core/src';

export interface BenchmarkAssetSpec {
  id: string;
  family: string;
  split?: 'dev-micro' | 'dev-core' | 'holdout-v1';
  description?: string;
  expectedCavities?: readonly string[];
  maxAxis?: number;
  build: () => AuthoredVolumeIR;
}
