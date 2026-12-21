#if DEBUG
using Godot;
using InkSnow.Client.World;
using InkSnow.Shared.Data;
using InkSnow.Shared.Domain;
using InkSnow.Shared.Protocol;

namespace InkSnow.Client;

// 显式启用的本机联调，用真实建角、寻路、挂机与交付覆盖完整新手路线。
public sealed partial class MainNode
{
    private async Task RunStarterRouteAsync(string dir)
    {
        try
        {
            if (!new Uri(_session.ApiBaseUrl).IsLoopback || _session.UdpHost != "127.0.0.1")
                throw new InvalidOperationException("青墨镇联调仅支持本机开发服");
            Directory.CreateDirectory(dir);
            var tag = Guid.NewGuid().ToString("N")[..6];
            var user = $"qingmo_{tag}";
            var password = OS.GetEnvironment("INKSNOW_STARTER_TEST_PASSWORD");
            if (string.IsNullOrEmpty(password)) throw new Exception("请设置本地测试账号密码");
            var auth = await _session.RegisterOrLoginAsync(true, user, password);
            if (!auth.Ok) throw new Exception(auth.Error);
            var created = await _session.CreateCharacterAsync($"晴川{tag[..3]}", "blade", "male");
            if (created.Character is null) throw new Exception(created.Error);
            GD.Print($"[ROUTE] {user} {created.Character.Name}");
            await _session.FetchCharactersAsync();
            _authScreen!.RefreshAfterAuthForTest();
            await CaptureScreenshotAsync(dir, "01_roster.png");
            EnterWorld(created.Character);
            var world = _worldScene!;
            var hud = _gameHud!;
            var cat = GameDataCatalog.Shared;
            PlayerSelfSnapshot Self() => _session.Self.Value ?? throw new Exception("连接断开");
            QuestProgressDto? Quest(string id) => Self().Quests.Find(q => q.QuestId == id);
            async Task Until(Func<bool> condition, string step, int seconds = 60)
            {
                var start = Time.GetTicksMsec();
                while (!condition())
                {
                    if (Time.GetTicksMsec() - start > (ulong)seconds * 1000)
                        throw new TimeoutException($"{step} 坐标={world.GetSelfPosition()} 剩余节点={world.Waypoints.Count} 待挂机={world.HuntOnArrival}");
                    await Task.Delay(100);
                }
                await WaitFramesAsync();
            }
            await Until(() => _session.Self.Value != null && world.MapRenderer.NavGrid != null, "入场");
            await Task.Delay(600);
            await CaptureScreenshotAsync(dir, "02_start.png");
            hud.OpenWorldMapForTest();
            await Task.Delay(300);
            await CaptureScreenshotAsync(dir, "02_map.png");
            hud.CloseActiveModalForTest();
            foreach (var skill in cat.Skills.Keys)
                if (IsoAssetRegistry.Shared.GetSkillIcon(skill) is null) throw new Exception($"缺少图标 {skill}");
            void Close() => hud.CloseActiveModalForTest();
            async Task Talk(string id)
            {
                Close();
                _session.NpcDialogue.Value = null;
                world.NavigateToNpc(id);
                await Until(() => _session.NpcDialogue.Value?.NpcId == id, id, 100);
                await Task.Delay(200);
            }
            async Task TaskButton(string id, bool accept)
            {
                var def = cat.Quests[id];
                await Talk(accept ? def.GiverNpcId : def.TurnInFor(Quest(id), Self().Faction));
                var action = accept ? "接取任务" : "交付领奖";
                var button = hud.FindChildren("*", "Button", true, false).OfType<Button>().FirstOrDefault(b =>
                    b.Text == action && b.GetParent().GetChildren().OfType<Label>().Any(l => l.Text.StartsWith($"[{id}]")));
                if (button == null) throw new Exception($"{id} 缺少 {action}");
                button.EmitSignal(BaseButton.SignalName.Pressed);
                await Until(() => accept ? Quest(id)?.Status is QuestStatus.Active or QuestStatus.Ready :
                    Quest(id)?.Status == QuestStatus.Completed, id + action, 6);
                await Task.Delay(250);
                GD.Print($"[ROUTE] {id} {action} Lv.{Self().Level} exp={Self().Exp} gold={Self().Gold}");
                Close();
            }
            async Task Equip(string item)
            {
                var it = Self().Inventory.First(i => i.ItemId == item);
                _session.Send(PacketType.EquipItem, new StringIdPacket { Id = it.Uid });
                await Until(() => Self().Equipped.Values.Any(i => i.Uid == it.Uid), item, 5);
            }
            async Task Enhance(int level)
            {
                for (int attempt = 0; attempt < 6 && Self().Equipped["weapon"].EnhanceLevel < level; attempt++)
                {
                    _session.Send(PacketType.EnhanceItem, new EnhanceItemPacket { ItemUid = Self().Equipped["weapon"].Uid });
                    await Task.Delay(500);
                }
                if (Self().Equipped["weapon"].EnhanceLevel < level) throw new Exception("淬锋失败");
            }
            async Task Hunt(string id, int index)
            {
                Close();
                var def = cat.Quests[id];
                var obj = def.Objectives[index];
                GD.Print($"[ROUTE] 寻路 {obj.TargetId}");
                hud.NavigateQuestObjective(Self().MapId, obj, def);
                world.ToggleHunt();
                await Until(() => Self().AutoSettings.Enabled, "抵达后挂机 " + id, 120);
                GD.Print($"[ROUTE] 抵达 {obj.TargetId} {world.GetSelfPosition()}");
                await CaptureScreenshotAsync(dir, $"{id}_{obj.TargetId}.png");
                await Until(() => Self().Hp == 0 || Quest(id)!.Progress.GetValueOrDefault(index.ToString()) >= obj.Required, obj.Label, 540);
                if (Self().Hp == 0) throw new Exception("重伤倒地 " + obj.Label);
                world.PickupNearestLoot();
                world.ToggleHunt();
                await Until(() => !Self().AutoSettings.Enabled, "停挂", 5);
                GD.Print($"[ROUTE] {obj.TargetId} 达标 HP={Self().Hp}/{Self().MaxHp}");
            }

            await TaskButton("Q1", true);
            await TaskButton("Q1", false);
            await TaskButton("Q2", true);
            await Hunt("Q2", 0);
            await TaskButton("Q2", false);
            await Equip("leather_gloves");
            await TaskButton("Q4", true);
            await Enhance(1);
            await TaskButton("Q4", false);
            await Equip("blue_armor");
            await TaskButton("Q3", true);
            await Hunt("Q3", 0);
            await TaskButton("Q3", false);
            await Equip("straw_boots");
            await TaskButton("Q3b", true);
            await Talk("qian_manguan");
            await CaptureScreenshotAsync(dir, "03_shop.png");
            await Hunt("Q3b", 1);
            await TaskButton("Q3b", false);
            await TaskButton("Q5", true);
            await Hunt("Q5", 0);
            await Hunt("Q5", 1);
            await TaskButton("Q5", false);
            await Equip("jade_pendant");
            await TaskButton("Q5b", true);
            await Enhance(2);
            await Talk("qian_manguan");
            _session.Send(PacketType.BuyNpcItem, new BuyNpcItemPacket { NpcId = "qian_manguan", ItemId = "hp_potion_small", Quantity = 30 });
            await Task.Delay(300);
            await TaskButton("Q5b", false);
            const string power = "bl_liba_qianjun";
            foreach (var amount in new[] { 5, 1, 1 })
            {
                var expected = Self().Qigong.GetValueOrDefault(power) + amount;
                _session.Send(PacketType.AllocateQigong, new AllocateStatPacket { Key = power, Amount = amount });
                await Until(() => Self().Qigong.GetValueOrDefault(power) == expected, "力拔千钧", 5);
            }
            await TaskButton("B0", true);
            await TaskButton("Q6", true);
            await Hunt("Q6", 0);
            await Hunt("Q6", 1);
            await CaptureScreenshotAsync(dir, "04_bounty.png");
            await TaskButton("B0", false);
            await TaskButton("Q6", false);
            if (Self().Level != 10) throw new Exception("未升至 10 级");
            await Equip("iron_armor");
            await TaskButton("T1", true);
            await Talk("shen_qingya");
            await CaptureScreenshotAsync(dir, "05_choice.png");
            var choice = hud.FindChildren("*", "Button", true, false).OfType<Button>().First(b => b.Text.StartsWith("青云正盟"));
            choice.EmitSignal(BaseButton.SignalName.Pressed);
            await Until(() => Quest("T1")!.Progress.GetValueOrDefault("0") == 1, "阵营意向", 5);
            if (Self().JobTier != 0 || Self().Faction != "none") throw new Exception("提前分宗");
            await Hunt("T1", 1);
            await TaskButton("T1", false);
            if (Self().JobTier != 1 || Self().Faction != "righteous" || Self().Hotbar.Slots[1] == null)
                throw new Exception("分宗状态异常");
            await Equip("blade_wp_lv10");
            await Equip("cloak_lv10");
            await CaptureScreenshotAsync(dir, "06_finish.png");
            GD.Print("[ROUTE] PASS");
        }
        catch (Exception ex)
        {
            if (_session.Self.Value?.AutoSettings.Enabled == true)
                _session.Send(PacketType.ToggleAutoHunt, new BoolTogglePacket { Enabled = false });
            GD.PrintErr($"[ROUTE] FAIL {ex}");
            await CaptureScreenshotAsync(dir, "failed.png");
        }
    }
}
#endif
