export interface Shard {
  index: number
  total: number
}

export interface DurationProfile {
  defaultMs: number
  byName: Readonly<Record<string, number>>
}

export function parseShard(value: string, label: string): Shard
export function selectDurationShard(names: readonly string[], profile: DurationProfile, shard: Shard): string[]
