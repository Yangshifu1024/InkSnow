import { MapSchema, Schema, type, view } from '@colyseus/schema';

export class PlayerSchema extends Schema {
  @type('string') id = '';
  @type('string') name = '';
  @type('string') sect = 'blade';
  @type('string') gender = 'male';
  @type('string') faction = 'none';
  @type('number') jobTier = 0;
  @type('number') level = 1;
  @type('number') paragonLevel = 0;
  @type('number') x = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') hp = 130;
  @type('number') maxHp = 130;
  @type('number') mp = 60;
  @type('number') maxMp = 60;
  @type('boolean') pkMode = false;
  @type('string') cloakId = '';
  @type('string') cloakDye = 'default';
  @type('boolean') hideCloak = false;
  @type('string') weaponItemId = 'wood_blade';
  @type('number') weaponEnhance = 0;
  @type('number') armorEnhance = 0;
  @type('boolean') isQinggong = false;
  @type('boolean') isRage = false;
  @type('boolean') isMeditating = false;
  @type('boolean') isDancing = false;
  @type('string') partyId = '';
  @type('string') activeTitle = '初入青墨';
  @type('string') stallTitle = '';
}

export class MonsterSchema extends Schema {
  @type('string') id = '';
  @type('string') templateId = '';
  @type('string') name = '';
  @type('number') level = 1;
  @type('number') x = 0;
  @type('number') z = 0;
  @type('number') yaw = 0;
  @type('number') hp = 100;
  @type('number') maxHp = 100;
  @type('boolean') isBoss = false;
  @type('boolean') isAggressive = false;
  @type('string') state = 'idle';
  @type('string') targetId = '';
}

export class LootSchema extends Schema {
  @type('string') id = '';
  @type('string') itemId = '';
  @type('number') quantity = 1;
  @type('number') gold = 0;
  @type('string') rarity = 'common';
  @type('number') x = 0;
  @type('number') z = 0;
  @type('boolean') isPublic = false;
  @type('string') ownerIdsJson = '[]';
}

export class ZoneState extends Schema {
  @type('string') mapId = 'starter_village';
  @type('number') paragonTier = 0;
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
