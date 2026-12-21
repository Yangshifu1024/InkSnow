using InkSnow.Server.Systems;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Math;
using InkSnow.Shared.Formulas;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed partial class ZoneInstance
{
    private bool TryHandleInventoryPacket(PlayerRuntime p, PacketEnvelope env, long nowMs)
    {
        switch (env.Type)
        {
            case PacketType.EquipItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == uid && i.EquippedSlot is null);
                if (it is null || !GameDataCatalog.Shared.Items.TryGetValue(it.ItemId, out var tpl) || !tpl.Category.IsEquipment()) return true;
                var reason = GameFormulas.GetUnusableReason(tpl, p.Record.Row.Sect, p.Record.Row.Level);
                if (reason is not null)
                {
                    p.SendNotice("error", reason);
                    return true;
                }
                var cur = p.Record.Items.FirstOrDefault(i => i.EquippedSlot == tpl.Category);
                if (cur is not null) cur.EquippedSlot = null;
                it.EquippedSlot = tpl.Category;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                return true;
            }
            case PacketType.UnequipItem:
            {
                var slot = GameEnumExtensions.TryParseWire<ItemCategory>(env.DecodePayload<StringIdPacket>()?.Id, out var cat) ? cat : (ItemCategory?)null;
                if (slot is null) return true;
                var cur = p.Record.Items.FirstOrDefault(i => i.EquippedSlot == slot);
                if (cur is null) return true;
                if (InventoryHelper.UsedBagSlots(p.Record.Items) >= GameConstants.MaxInventorySlots) { p.SendNotice("error", "背包已满"); return true; }
                cur.EquippedSlot = null;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                return true;
            }
            case PacketType.UseItem:
            {
                var req = env.DecodePayload<UseItemPacket>();
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == req?.ItemUid && i.EquippedSlot is null);
                if (it is null) return true;
                if (it.Locked || !CombatAndAiSystem.UseConsumable(p, it.ItemId, nowMs))
                    p.SendNotice("error", "该物品无法直接使用");
                return true;
            }
            case PacketType.SellItem:
            {
                var req = env.DecodePayload<SellItemPacket>();
                if (req is null) return true;
                var (ok, msg) = ShopAndDyeSystem.SellItem(p, _repo, req.ItemUid, req.Quantity);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.BatchSellJunk:
            {
                var (ok, msg) = ShopAndDyeSystem.BatchSellJunk(p, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.ToggleLockItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                var it = p.Record.Items.FirstOrDefault(i => i.Uid == uid);
                if (it is not null) { it.Locked = !it.Locked; p.SelfDirty = true; _repo.EnqueueSaveCharacter(p.Record); }
                return true;
            }
            case PacketType.SetCloakDye:
            {
                var dye = env.DecodePayload<StringIdPacket>()?.Id ?? "default";
                var (ok, msg) = ShopAndDyeSystem.SetCloakDye(p, _repo, dye);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.SetHideCloak:
            {
                var hide = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? false;
                ShopAndDyeSystem.SetHideCloak(p, _repo, hide);
                return true;
            }
            case PacketType.SetCosmeticOverride:
            {
                var co = env.DecodePayload<CosmeticOverridePacket>();
                if (co is null) return true;
                if (co.Slot == CosmeticKeys.SlotWeapon) p.Record.CosmeticOverrides.WeaponVisualId = co.VisualId;
                else if (co.Slot == CosmeticKeys.SlotCloak) p.Record.CosmeticOverrides.CloakVisualId = co.VisualId;
                else if (co.Slot == CosmeticKeys.SlotCharacter) p.Record.CosmeticOverrides.CharacterModelKey = co.VisualId;
                p.SelfDirty = true;
                _repo.EnqueueSaveCharacter(p.Record);
                return true;
            }
            case PacketType.EnhanceItem:
            {
                var req = env.DecodePayload<EnhanceItemPacket>();
                if (req is null) return true;
                var res = ForgeSystem.EnhanceItem(p, _repo, req.ItemUid, req.ProtectCharmUid, req.LuckCharmUid, nowMs);
                p.Send(PacketType.EnhanceResult, res);
                return true;
            }
            case PacketType.InheritEnhance:
            {
                var req = env.DecodePayload<InheritEnhancePacket>();
                if (req is null) return true;
                var (ok, msg) = ForgeSystem.InheritEnhance(p, _repo, req.SourceItemUid, req.TargetItemUid, nowMs);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.SalvageItem:
            {
                var uid = env.DecodePayload<StringIdPacket>()?.Id;
                if (uid is null) return true;
                var (ok, msg) = ForgeSystem.SalvageItem(p, _repo, uid);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.BatchSalvage:
            {
                var req = env.DecodePayload<BatchSalvagePacket>();
                if (req is null) return true;
                var (ok, msg) = ForgeSystem.BatchSalvage(p, _repo, req.MaxRarity, req.OtherSectOnly);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.RerollAffix:
            {
                var req = env.DecodePayload<RerollAffixPacket>();
                if (req is null) return true;
                var (ok, msg) = ForgeSystem.RerollAffix(p, _repo, req.ItemUid, req.LockIndex, nowMs);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.CraftEnhanceStone:
            {
                var (ok, msg) = ForgeSystem.CraftEnhanceStone(p, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                return true;
            }
            case PacketType.AllocateQigong:
            {
                var req = env.DecodePayload<AllocateStatPacket>();
                if (req is null || p.Record.Row.QigongPoints <= 0 || !GameDataCatalog.Shared.Qigongs.TryGetValue(req.Key, out var qDef)) return true;
                if (!string.Equals(qDef.Sect, p.Record.Row.Sect, StringComparison.Ordinal))
                {
                    p.SendNotice("error", "非本门派气功，无法研习");
                    return true;
                }
                if (p.Record.Row.Level < qDef.UnlockLevel || p.Record.Row.JobTier < qDef.RequiredJobTier)
                {
                    p.SendNotice("error", $"需 Lv.{qDef.UnlockLevel} 且 {qDef.RequiredJobTier} 转方可研习「{qDef.Name}」");
                    return true;
                }
                var amt = System.Math.Clamp(req.Amount, 1, p.Record.Row.QigongPoints);
                var cur = p.Record.Qigong.GetValueOrDefault(req.Key);
                var add = System.Math.Min(amt, qDef.MaxLevel - cur);
                if (add <= 0 || p.Record.Row.QigongPoints < add) return true;
                p.Record.Qigong[req.Key] = cur + add;
                p.Record.Row.QigongPoints -= add;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                return true;
            }
            case PacketType.ResetQigong:
            {
                int refunded = p.Record.Qigong.Values.Sum();
                foreach (var k in p.Record.Qigong.Keys.ToList()) p.Record.Qigong[k] = 0;
                p.Record.Row.QigongPoints += refunded;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.SendNotice("info", $"气功已重置，返还 {refunded} 点");
                return true;
            }
            case PacketType.AllocateParagon:
            {
                var req = env.DecodePayload<AllocateStatPacket>();
                if (req is null || p.Record.Row.ParagonPoints <= 0) return true;
                var amt = System.Math.Clamp(req.Amount, 1, p.Record.Row.ParagonPoints);
                if (amt <= 0 || p.Record.Row.ParagonPoints < amt) return true;
                if (req.Key == ParagonStatKeys.Vitality) p.Record.Paragon.Vitality += amt;
                else if (req.Key == ParagonStatKeys.Might) p.Record.Paragon.Might += amt;
                else if (req.Key == ParagonStatKeys.Fortune) p.Record.Paragon.Fortune += amt;
                else return true;
                p.Record.Row.ParagonPoints -= amt;
                p.RecomputeStats(nowMs);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                return true;
            }
            case PacketType.UpdateHotbar:
            {
                var hb = env.DecodePayload<HotbarConfig>();
                if (hb is null) return true;
                p.Record.Hotbar = hb;
                p.SelfDirty = true;
                _repo.EnqueueSaveCharacter(p.Record);
                return true;
            }
            case PacketType.UpdateAutoSettings:
            {
                var ac = env.DecodePayload<AutoSettings>();
                if (ac is null) return true;
                p.Record.AutoSettings = ac;
                p.SelfDirty = true;
                _repo.EnqueueSaveCharacter(p.Record);
                return true;
            }
            case PacketType.ToggleAutoHunt:
            {
                var en = env.DecodePayload<BoolTogglePacket>()?.Enabled ?? !p.Record.AutoSettings.Enabled;
                p.WaitingForRecall = false;
                p.AutoTargetMonsterId = null;
                p.Record.AutoSettings.Enabled = en;
                p.SelfDirty = true;
                if (en && MapCollision.IsInsideSafeZone(p.MapId, p.X, p.Z))
                    p.SendNotice("info", "已开启自动挂机（当前处于安全区，走出城门进入刷怪区后自动寻怪）");
                else
                    p.SendNotice("info", en ? "已开启自动挂机" : "已停止自动挂机");
                return true;
            }
            default:
                return false;
        }
    }
}
