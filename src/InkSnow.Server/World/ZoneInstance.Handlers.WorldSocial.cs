using InkSnow.Server.Systems;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Server.World;

public sealed partial class ZoneInstance
{
    private void TryHandleWorldSocialPacket(PlayerRuntime p, PacketEnvelope env, long nowMs)
    {
        switch (env.Type)
        {
            case PacketType.InteractNpc:
            {
                var npcId = env.DecodePayload<StringIdPacket>()?.Id;
                if (npcId is null || !GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)) return;
                if (!p.CanReachNpc(npcId)) { p.SendNotice("error", "请靠近再交谈"); return; }
                p.DialogueNpcId = npcId;
                QuestSystem.SyncNonKillObjectives(p);
                QuestSystem.OnTalkNpc(p, npcId);
                p.Send(PacketType.NpcDialogue, new NpcDialogueDto
                {
                    NpcId = npc.Id,
                    Name = npc.Name,
                    Title = npc.Title,
                    Greeting = npc.Greeting,
                    Services = npc.Services,
                    ShopItemIds = GameDataCatalog.Shared.GetNpcShopItems(npc.Id),
                    Quests = QuestSystem.GetAvailableAndActiveForNpc(p, npc.Id),
                    CanTransfer = npc.Id == GameDataCatalog.Shared.Quests["T1"].GiverNpcId && ProgressionSystem.CanChooseFaction(p),
                    TransferTargetTier = p.Record.Row.JobTier + 1,
                });
                break;
            }
            case PacketType.AcceptQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is null) return;
                if (!GameDataCatalog.Shared.Quests.TryGetValue(qid, out var quest) || !p.TalkingTo(quest.GiverNpcId))
                {
                    p.SendNotice("error", "请与指定的任务人物交谈");
                    return;
                }
                var (ok, err) = QuestSystem.AcceptQuest(p, qid);
                if (!ok) p.SendNotice("error", err ?? "接取失败");
                else _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.CompleteQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is null) return;
                if (!GameDataCatalog.Shared.Quests.TryGetValue(qid, out var quest) || !p.TalkingTo(quest.TurnInFor(p.Record.Quests.Find(q => q.QuestId == qid), p.Record.Row.Faction)))
                {
                    p.SendNotice("error", "请与指定的任务人物交谈");
                    return;
                }
                var (ok, err) = QuestSystem.CompleteQuest(p, qid, nowMs, out var qEvs);
                if (!ok) p.SendNotice("error", err ?? "交付失败");
                else { _repo.SaveCharacterFull(p.Record); BroadcastCombatEvents(qEvs); }
                break;
            }
            case PacketType.AbandonQuest:
            {
                var qid = env.DecodePayload<StringIdPacket>()?.Id;
                if (qid is not null && QuestSystem.AbandonQuest(p, qid)) _repo.SaveCharacterFull(p.Record);
                break;
            }
            case PacketType.BuyNpcItem:
            {
                var req = env.DecodePayload<BuyNpcItemPacket>();
                if (req is null) return;
                var (ok, msg) = ShopAndDyeSystem.BuyFromNpc(p, _repo, req.NpcId, req.ItemId, req.Quantity);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.RequestTransferFaction:
            {
                var req = env.DecodePayload<TransferFactionPacket>();
                if (!p.TalkingTo(GameDataCatalog.Shared.Quests["T1"].GiverNpcId)) return;
                var (ok, err) = ProgressionSystem.ChooseFaction(p, req?.Faction);
                if (!ok) { p.SendNotice("error", err ?? "转职失败"); return; }
                _repo.SaveCharacterFull(p.Record);
                p.SendNotice("info", "已记下分宗意向，请完成试炼并交付后再正式分宗。");
                break;
            }
            case PacketType.RequestMapTransfer:
            {
                var req = env.DecodePayload<MapTransferPacket>();
                if (req is null || !GameDataCatalog.Shared.Maps.TryGetValue(req.TargetMapId, out var dest)) return;
                if (p.Record.Row.Level < dest.MinLevelReq) { p.SendNotice("error", $"进入{dest.Name}需要 Lv.{dest.MinLevelReq}"); return; }
                if (dest.RequiresTransfer1 && p.Record.Row.JobTier < 1) { p.SendNotice("error", $"进入{dest.Name}需先完成一转分宗"); return; }
                var tx = req.X == 0 && req.Z == 0 ? (float)dest.SpawnPoint.X : req.X;
                var tz = req.X == 0 && req.Z == 0 ? (float)dest.SpawnPoint.Z : req.Z;
                _manager.TransferPlayer(p, dest.Id, tx, tz, req.ParagonTier);
                break;
            }
            case PacketType.HealAtNpc:
            {
                var npcId = env.DecodePayload<StringIdPacket>()?.Id;
                if (p.IsDead || npcId is null || !GameDataCatalog.Shared.NpcsById.TryGetValue(npcId, out var npc)) return;
                if (!p.TalkingTo(npcId) || !npc.Services.Contains("heal")) return;
                p.Record.Row.Hp = p.Stats.MaxHp;
                p.Record.Row.Mp = p.Stats.MaxMp;
                p.SelfDirty = true;
                p.SendNotice("info", "饮罢清茶，气血与内力已尽数恢复！");
                break;
            }
            case PacketType.OpenStall:
            {
                var req = env.DecodePayload<StallOpenPacket>();
                var (ok, msg) = StallSystem.OpenStall(p, req?.Title ?? "");
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.CloseStall:
                StallSystem.CloseStall(p);
                p.SendNotice("info", "已收摊");
                break;
            case PacketType.StallAddSlot:
            {
                var req = env.DecodePayload<StallAddSlotPacket>();
                if (req is null) return;
                var (ok, msg) = StallSystem.AddSlot(p, req.ItemUid, req.Price);
                p.SendNotice(ok ? "info" : "error", msg);
                break;
            }
            case PacketType.StallRemoveSlot:
            {
                var req = env.DecodePayload<StringIdPacket>();
                if (req is not null && int.TryParse(req.Id, out var idx))
                {
                    var (ok, msg) = StallSystem.RemoveSlot(p, idx);
                    p.SendNotice(ok ? "info" : "error", msg);
                }
                break;
            }
            case PacketType.RequestStallList:
            {
                var list = _players.Values.Where(x => x.Stall is not null).Select(x => new StallSummaryDto
                {
                    OwnerCharacterId = x.CharId, OwnerName = x.Name, OwnerLevel = x.Record.Row.Level,
                    Title = x.Stall!.Title, ItemCount = x.Stall.Slots.Count, X = (float)x.X, Z = (float)x.Z,
                }).ToList();
                p.Send(PacketType.StallListData, new StallListPacket { Stalls = list });
                break;
            }
            case PacketType.InspectStall:
            {
                var sellerId = env.DecodePayload<StringIdPacket>()?.Id;
                var seller = sellerId is not null ? _players.GetValueOrDefault(sellerId) : null;
                p.Send(PacketType.StallData, new StallDataPacket { Stall = seller?.Stall });
                break;
            }
            case PacketType.BuyStallSlot:
            {
                var req = env.DecodePayload<StallBuySlotPacket>();
                if (req is null || !_players.TryGetValue(req.SellerCharId, out var seller)) return;
                var (ok, msg) = StallSystem.BuySlot(p, seller, req.SlotIndex, _repo);
                p.SendNotice(ok ? "info" : "error", msg);
                p.Send(PacketType.StallData, new StallDataPacket { Stall = seller.Stall });
                break;
            }
            case PacketType.PartyCreate:
                _parties.CreateOrGetParty(p);
                break;
            case PacketType.PartyInvite:
            {
                var targetName = env.DecodePayload<StringIdPacket>()?.Id;
                if (string.IsNullOrWhiteSpace(targetName)) return;
                var target = _manager.FindOnlinePlayerByName(targetName);
                if (target is null) { p.SendNotice("error", "对方不在线或不存在"); return; }
                var (ok, err, party) = _parties.CreateInvite(p, target.CharId);
                if (!ok) { p.SendNotice("error", err ?? "邀请失败"); return; }
                target.Send(PacketType.PartyInviteReceived, new PartyInvitePacket { PartyId = party!.Id, InviterName = p.Name });
                p.SendNotice("info", $"已向 {target.Name} 发送组队邀请");
                break;
            }
            case PacketType.PartyAcceptInvite:
            {
                var partyId = env.DecodePayload<StringIdPacket>()?.Id;
                if (partyId is null) return;
                var (ok, err, party) = _parties.AcceptInvite(p, partyId);
                if (!ok) p.SendNotice("error", err ?? "入队失败");
                else BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.PartyDeclineInvite:
                _parties.DeclineInvite(p.CharId);
                break;
            case PacketType.PartyLeave:
            {
                var rem = _parties.LeaveParty(p);
                if (rem is not null) BroadcastPartyUpdate(rem);
                break;
            }
            case PacketType.PartyKick:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                if (targetId is null) return;
                var (ok, err, party) = _parties.KickMember(p, targetId);
                if (!ok) { p.SendNotice("error", err ?? "操作失败"); return; }
                var kicked = _manager.FindOnlinePlayerById(targetId);
                if (kicked is not null) { kicked.PartyId = null; kicked.SelfDirty = true; kicked.SendNotice("info", "你已被移出队伍"); }
                BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.PartyTransferLeader:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                if (targetId is null) return;
                var (ok, err, party) = _parties.TransferLeader(p, targetId);
                if (!ok) p.SendNotice("error", err ?? "操作失败");
                else BroadcastPartyUpdate(party!);
                break;
            }
            case PacketType.InspectPlayer:
            {
                var targetId = env.DecodePayload<StringIdPacket>()?.Id;
                var target = targetId is not null ? _manager.FindOnlinePlayerById(targetId) : null;
                if (target is null) { p.SendNotice("error", "对方已离去"); return; }
                var eq = target.Record.Items.Where(i => i.EquippedSlot is not null).ToDictionary(i => i.EquippedSlot!.Value.ToWireName(), i => i);
                p.Send(PacketType.PlayerInspectData, new PlayerInspectDto
                {
                    CharacterId = target.CharId, Name = target.Name, Sect = target.Record.Row.Sect,
                    Gender = target.Record.Row.Gender, Faction = target.Record.Row.Faction,
                    JobTier = target.Record.Row.JobTier, Level = target.Record.Row.Level,
                    ParagonLevel = target.Record.Row.ParagonLevel, ActiveTitle = target.Record.Row.ActiveTitle,
                    GuildName = target.GuildName, Hp = target.Record.Row.Hp, MaxHp = target.Stats.MaxHp,
                    Mp = target.Record.Row.Mp, MaxMp = target.Stats.MaxMp, PkMode = target.Record.Row.PkMode == 1,
                    HideCloak = target.Record.Row.HideCloak == 1, CloakDye = target.Record.Row.CloakDye,
                    PartyId = target.PartyId, StallTitle = target.Stall?.Title, Equipped = eq, Stats = target.Stats,
                });
                break;
            }
            case PacketType.FriendAdd:
            {
                var name = env.DecodePayload<StringIdPacket>()?.Id;
                var target = string.IsNullOrWhiteSpace(name) ? null : _repo.FindCharacterByName(name.Trim());
                if (target is null || target.Id == p.CharId) { p.SendNotice("error", "未找到该侠客"); return; }
                _repo.AddFriend(p.CharId, target.Id);
                SendSocialState(p);
                p.SendNotice("info", $"已添加 {target.Name} 为好友");
                break;
            }
            case PacketType.FriendRemove:
            {
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (id is not null) _repo.RemoveFriend(p.CharId, id);
                SendSocialState(p);
                break;
            }
            case PacketType.BlacklistAdd:
            {
                var name = env.DecodePayload<StringIdPacket>()?.Id;
                var target = string.IsNullOrWhiteSpace(name) ? null : _repo.FindCharacterByName(name.Trim());
                if (target is null || target.Id == p.CharId) return;
                _repo.AddBlacklist(p.CharId, target.Id);
                SendSocialState(p);
                break;
            }
            case PacketType.BlacklistRemove:
            {
                var id = env.DecodePayload<StringIdPacket>()?.Id;
                if (id is not null) _repo.RemoveBlacklist(p.CharId, id);
                SendSocialState(p);
                break;
            }
            case PacketType.RequestSocialState:
                SendSocialState(p);
                break;
            case PacketType.GuildCreate:
            {
                var name = env.DecodePayload<GuildCreatePacket>()?.Name?.Trim() ?? "";
                if (name.Length < 2 || name.Length > 10) { p.SendNotice("error", "帮派名须为 2–10 字"); return; }
                if (p.Record.Row.Gold < GameConstants.GuildCreateGoldCost) { p.SendNotice("error", $"创建帮派需碎银 {GameConstants.GuildCreateGoldCost}"); return; }
                if (_repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline) is not null) { p.SendNotice("error", "你已加入帮派"); return; }
                p.Record.Row.Gold -= GameConstants.GuildCreateGoldCost;
                var g = _repo.CreateGuild(p.CharId, name, p.Record.Row.Faction, _sessions.IsOnline);
                p.GuildName = g.Name;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.GuildJoin:
            {
                var gid = env.DecodePayload<StringIdPacket>()?.Id;
                if (gid is null || _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline) is not null) return;
                if (!_repo.JoinGuild(p.CharId, gid)) { p.SendNotice("error", "加入失败或帮派已满"); return; }
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                p.GuildName = g?.Name;
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.GuildLeave:
                _repo.LeaveGuild(p.CharId);
                p.GuildName = null;
                p.Send(PacketType.GuildListData, new GuildListPacket { Guilds = _repo.ListGuilds() });
                break;
            case PacketType.GuildCheckin:
            {
                if (!_repo.GuildCheckin(p.CharId)) { p.SendNotice("error", "今日已签到"); return; }
                p.Record.Row.Gold += GameConstants.GuildCheckinGoldReward;
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                p.SendNotice("info", $"帮派签到成功，碎银 +{GameConstants.GuildCheckinGoldReward}");
                break;
            }
            case PacketType.GuildUpdateNotice:
            {
                var notice = env.DecodePayload<StringIdPacket>()?.Id ?? "";
                if (_repo.UpdateGuildNotice(p.CharId, notice))
                {
                    var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                    if (g is not null) p.Send(PacketType.GuildInfoData, g);
                }
                break;
            }
            case PacketType.RequestGuildList:
            {
                p.Send(PacketType.GuildListData, new GuildListPacket { Guilds = _repo.ListGuilds() });
                var g = _repo.GetGuildInfoForCharacter(p.CharId, _sessions.IsOnline);
                if (g is not null) p.Send(PacketType.GuildInfoData, g);
                break;
            }
            case PacketType.ChatSend:
            {
                var req = env.DecodePayload<ChatSendPacket>();
                if (req is null || string.IsNullOrWhiteSpace(req.Content)) return;
                var msg = new ChatMessageDto
                {
                    Id = Guid.NewGuid().ToString("N")[..10],
                    Channel = req.Channel,
                    SenderId = p.CharId,
                    SenderName = p.Name,
                    RecipientName = req.RecipientName,
                    Faction = p.Record.Row.Faction,
                    Content = req.Content.Trim().Length > 200 ? req.Content.Trim()[..200] : req.Content.Trim(),
                    Timestamp = nowMs,
                };
                _manager.BroadcastChat(msg, p);
                break;
            }
            case PacketType.RequestLeaderboard:
            {
                var cat = GameEnumExtensions.ParseWireOrDefault(env.DecodePayload<StringIdPacket>()?.Id, LeaderboardCategory.Level);
                p.Send(PacketType.LeaderboardData, _repo.GetLeaderboard(cat));
                break;
            }
            case PacketType.RequestTitles:
                p.Send(PacketType.TitlesData, new TitlesDataPacket { UnlockedIds = ProgressionSystem.ComputeUnlockedTitles(p), ActiveTitle = p.Record.Row.ActiveTitle });
                break;
            case PacketType.EquipTitle:
            {
                var tid = env.DecodePayload<StringIdPacket>()?.Id ?? "";
                var unlocked = ProgressionSystem.ComputeUnlockedTitles(p);
                if (tid == "" || unlocked.Contains(tid))
                {
                    p.Record.Row.ActiveTitle = tid;
                    p.SelfDirty = true;
                    _repo.SaveCharacterFull(p.Record);
                    p.Send(PacketType.TitlesData, new TitlesDataPacket { UnlockedIds = unlocked, ActiveTitle = tid });
                }
                break;
            }
            case PacketType.RequestMailList:
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                break;
            case PacketType.ClaimMail:
            {
                var mid = env.DecodePayload<StringIdPacket>()?.Id;
                if (mid is null) return;
                var m = _repo.ClaimMail(p.CharId, mid);
                if (m is null) { p.SendNotice("error", "邮件已领取或不存在"); return; }
                p.Record.Row.Gold += m.Gold;
                foreach (var att in m.Items) InventoryHelper.AddItem(p.Record.Items, att.ItemId, att.Quantity, att.Rarity);
                p.SelfDirty = true;
                _repo.SaveCharacterFull(p.Record);
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                p.SendNotice("info", $"领取邮件「{m.Title}」附件成功");
                break;
            }
            case PacketType.DeleteMail:
            {
                var mid = env.DecodePayload<StringIdPacket>()?.Id;
                if (mid is not null) _repo.DeleteMail(p.CharId, mid);
                p.Send(PacketType.MailListData, new MailListPacket { Mails = _repo.ListMails(p.CharId) });
                break;
            }
            case PacketType.GmCommand:
            {
                var cmd = env.DecodePayload<GmCommandPacket>()?.Command ?? "";
                var res = CombatAndAiSystem.ExecuteGmCommand(p, cmd, nowMs, (mapId, x, z) => _manager.TransferPlayer(p, mapId, x, z, 0));
                p.SendNotice("info", $"[GM] {res}");
                _repo.SaveCharacterFull(p.Record);
                break;
            }
        }
    }
}
