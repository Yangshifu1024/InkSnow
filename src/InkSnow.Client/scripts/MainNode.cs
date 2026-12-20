using Godot;

namespace InkSnow.Client;

public partial class MainNode : Node
{
    public override void _Ready()
    {
        GD.Print("[InkSnow] Godot 4.8 .NET client initialized.");
    }
}
