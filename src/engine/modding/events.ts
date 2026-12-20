import type { DropImpactEvent } from '../controller/pickupDrop';
import type { EnemyAIState, EnemyAISnapshot, EnemyNoiseOptions } from '../ai/types';
import type { ControllerState } from '../types';

export interface ModNoiseEvent {
  x: number;
  z: number;
  options?: EnemyNoiseOptions;
  heard: boolean;
}

export interface ModAiStateEvent {
  prev: EnemyAIState;
  next: EnemyAIState;
  snapshot: EnemyAISnapshot;
}

export interface EngineEventMap {
  'mod:ready': undefined;
  'player:stateChange': ControllerState;
  'player:hardLanding': { x: number; y: number; z: number };
  'item:impact': DropImpactEvent;
  'ai:stateChange': ModAiStateEvent;
  'ai:noise': ModNoiseEvent;
  'ai:attackRange': { inRange: boolean; distance: number };
  [customEvent: string]: unknown;
}

export type ModEventHandler<T = unknown> = (payload: T) => void;

export interface ModEventBus {
  on<K extends keyof EngineEventMap>(event: K, handler: ModEventHandler<EngineEventMap[K]>): () => void;
  once<K extends keyof EngineEventMap>(event: K, handler: ModEventHandler<EngineEventMap[K]>): () => void;
  off<K extends keyof EngineEventMap>(event: K, handler: ModEventHandler<EngineEventMap[K]>): void;
  emit<K extends keyof EngineEventMap>(event: K, payload: EngineEventMap[K]): void;
  hasListeners(event: keyof EngineEventMap): boolean;
  clear(event?: keyof EngineEventMap): void;
}

export function createModEventBus(): ModEventBus {
  const listeners = new Map<PropertyKey, Set<ModEventHandler>>();

  const off = <K extends keyof EngineEventMap>(
    event: K,
    handler: ModEventHandler<EngineEventMap[K]>,
  ): void => {
    const set = listeners.get(event);
    if (!set) return;
    set.delete(handler as ModEventHandler);
    if (set.size === 0) listeners.delete(event);
  };

  const on = <K extends keyof EngineEventMap>(
    event: K,
    handler: ModEventHandler<EngineEventMap[K]>,
  ): (() => void) => {
    let set = listeners.get(event);
    if (!set) {
      set = new Set();
      listeners.set(event, set);
    }
    set.add(handler as ModEventHandler);
    return () => off(event, handler);
  };

  const once = <K extends keyof EngineEventMap>(
    event: K,
    handler: ModEventHandler<EngineEventMap[K]>,
  ): (() => void) => {
    const wrapper: ModEventHandler<EngineEventMap[K]> = (payload) => {
      off(event, wrapper);
      handler(payload);
    };
    return on(event, wrapper);
  };

  const emit = <K extends keyof EngineEventMap>(
    event: K,
    payload: EngineEventMap[K],
  ): void => {
    const set = listeners.get(event);
    if (!set || set.size === 0) return;
    const snapshot = Array.from(set);
    for (let i = 0; i < snapshot.length; i++) {
      snapshot[i](payload);
    }
  };

  return {
    on,
    once,
    off,
    emit,
    hasListeners: (event) => {
      const set = listeners.get(event);
      return set !== undefined && set.size > 0;
    },
    clear: (event) => {
      if (event !== undefined) listeners.delete(event);
      else listeners.clear();
    },
  };
}
