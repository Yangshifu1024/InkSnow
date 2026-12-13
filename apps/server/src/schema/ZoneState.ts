import { MapSchema, Schema, type, view } from '@colyseus/schema';

export class PlayerSchema extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('string') sect = 'blade';
  @type('string') faction = 'none';
  @type('number') jobTier = 0;
  @type('number') level = 1;
  @type('number') paragonLevel = 0;
  @type('number') x = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') hp = 130;
  @type('number') maxHp = 130;
  @type('boolean') pkMode = false;
  @type('string') cloakDye = 'default';
  @type('number') weaponEnhance = 0;
}

export class MonsterSchema extends Schema {
  @type('string') id = '';
  @type('string') templateId = '';
  @type('number') x = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') hp = 100;
  @type('number') maxHp = 100;
  @type('string') state = 'idle';
}

export class LootSchema extends Schema {
  @type('string') id = '';
  @type('string') itemId = '';
  @type('string') rarity = 'common';
  @type('number') x = 0;
  @type('number') z = 0;
  @type('boolean') isPublic = false;
}

export class ZoneState extends Schema {
  @type('string') mapId = 'starter_village';
  @type('number') serverTime = 0;

  @view()
  @type({ map: PlayerSchema })
  players = new MapSchema<PlayerSchema>();

  @view()
  @type({ map: MonsterSchema })
  monsters = new MapSchema<MonsterSchema>();

  @view()
  @type({ map: LootSchema })
  loots = new MapSchema<LootSchema>();
}
