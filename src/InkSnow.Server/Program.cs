using InkSnow.Shared;

var builder = WebApplication.CreateBuilder(args);
var app = builder.Build();

app.MapGet("/health", () => Results.Ok(new { status = "ok", game = InkSnowInfo.GameTitle }));
app.Run();

public partial class Program { }
