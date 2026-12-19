import { invoke } from '@tauri-apps/api/core';
import type {
  EngineBridge,
  EngineInfo,
  EngineOptions,
  LineResult,
  RatesStatus,
} from './types';

/** Calls the engine through the Tauri commands in src-tauri/src/lib.rs. */
export class TauriEngineBridge implements EngineBridge {
  evaluateSheet(text: string, options: EngineOptions): Promise<LineResult[]> {
    return invoke<LineResult[]>('evaluate_sheet', { text, options });
  }
  engineInfo(): Promise<EngineInfo> {
    return invoke<EngineInfo>('engine_info');
  }
  ratesStatus(): Promise<RatesStatus> {
    return invoke<RatesStatus>('rates_status');
  }
  refreshRates(): Promise<RatesStatus> {
    return invoke<RatesStatus>('refresh_rates');
  }
}
